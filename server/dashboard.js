/**
 * Dashboard — a live status screen in the terminal that runs the server.
 *
 * Redraws once a second: server / show / output, one row per connected remote
 * (traffic in and out, messages per second, connected for …), and the last log
 * lines. console.log / warn / error are captured into that log section so they
 * do not scroll the table away.
 *
 * Only when stdout is a terminal. Turn off with DASHBOARD=0 (plain log output).
 */
const LOG_LINES = 10;

class Dashboard {
    constructor() {
        this.cs = null;
        this.port = null;
        this.startedAt = Date.now();
        this.log = [];
        this._prev = new Map();     // ws → last counters (for per second rates)
        this._prevArtnet = 0;
        this._prevFrames = 0;
        this._prevRenders = 0;
        this._prevAt = Date.now();
        this._timer = null;
    }

    static enabled() {
        return process.stdout.isTTY && process.env.DASHBOARD !== '0';
    }

    start({ consoleServer, port }) {
        this.cs = consoleServer;
        this.port = port;
        if (!this._original) this.captureConsole();
        process.stdout.write('\x1b[?1049h\x1b[?25l'); // own screen, no cursor
        const restore = () => {
            clearInterval(this._timer);
            process.stdout.write('\x1b[?25h\x1b[?1049l');
            this._original.log(this.log.map(l => `${l.time} ${l.text}`).join('\n'));
        };
        process.on('exit', restore);
        process.on('SIGINT', () => process.exit(0));
        process.on('SIGTERM', () => process.exit(0));
        process.stdout.on('resize', () => this.render());
        this._timer = setInterval(() => this.render(), 1000);
        this.render();
    }

    // ── log capture ──────────────────────────────────────────────────────

    captureConsole() {
        this._original = { log: console.log, warn: console.warn, error: console.error };
        const push = (level) => (...args) => {
            const text = args.map(a => (typeof a === 'string' ? a : (a instanceof Error ? a.message : JSON.stringify(a)))).join(' ');
            text.split('\n').forEach(line => this.log.push({ time: Dashboard.clock(new Date()), level, text: line }));
            if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
        };
        console.log = push('log');
        console.info = push('log');
        console.warn = push('warn');
        console.error = push('error');
    }

    // ── formatting ───────────────────────────────────────────────────────

    static clock(d) {
        const p = (n) => String(n).padStart(2, '0');
        return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    }

    /** DD:MM:YYYY HH:MM (24 h) */
    static dateTime(ms) {
        if (!ms) return '—';
        const d = new Date(ms);
        const p = (n) => String(n).padStart(2, '0');
        return `${p(d.getDate())}:${p(d.getMonth() + 1)}:${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }

    static duration(ms) {
        const s = Math.floor(ms / 1000);
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
        if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
        if (m) return `${m}m ${String(sec).padStart(2, '0')}s`;
        return `${sec}s`;
    }

    static bytes(n) {
        if (n < 1024) return `${n} B`;
        if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
        if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
        return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
    }

    static browser(ua) {
        if (!ua) return '?';
        const b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
            : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /node|ws/i.test(ua) ? 'script' : 'other';
        const os = /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android'
            : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
        return os ? `${b} · ${os}` : b;
    }

    static address(a) {
        return String(a || '?').replace(/^::ffff:/, '').replace(/^::1$/, 'localhost');
    }

    /** Box table: columns [{ title, align }], rows [[cell]] — cut to `width`. */
    static table(columns, rows, width) {
        const w = columns.map((c, i) => Math.max(c.title.length, ...rows.map(r => String(r[i]).length)));
        const cell = (text, i) => {
            const t = String(text);
            return columns[i].align === 'right' ? t.padStart(w[i]) : t.padEnd(w[i]);
        };
        const line = (l, m, r) => l + w.map(n => '─'.repeat(n + 2)).join(m) + r;
        const out = [
            line('┌', '┬', '┐'),
            '│' + columns.map((c, i) => ` \x1b[1m${cell(c.title, i)}\x1b[0m `).join('│') + '│',
            line('├', '┼', '┤'),
            ...(rows.length ? rows.map(r => '│' + r.map((v, i) => ` ${cell(v, i)} `).join('│') + '│') : []),
            line('└', '┴', '┘')
        ];
        return out.map(l => Dashboard.cut(l, width));
    }

    /** Cut a line to the terminal width (ANSI codes do not count). */
    static cut(line, width) {
        let visible = 0;
        let out = '';
        for (let i = 0; i < line.length; i++) {
            if (line[i] === '\x1b') {
                const end = line.indexOf('m', i);
                out += line.slice(i, end + 1);
                i = end;
                continue;
            }
            if (visible >= width) break;
            out += line[i];
            visible++;
        }
        return out + '\x1b[0m';
    }

    // ── screen ───────────────────────────────────────────────────────────

    render() {
        const cs = this.cs;
        const eng = cs.engine;
        const now = Date.now();
        const dt = Math.max(0.001, (now - this._prevAt) / 1000);
        const width = process.stdout.columns || 120;
        const height = process.stdout.rows || 40;
        const lines = [];

        // header
        const info = cs.store.info();
        lines.push(`\x1b[1;32m VT DMX Console\x1b[0m   http://localhost:${this.port}/   up ${Dashboard.duration(now - this.startedAt)}   ${Dashboard.clock(new Date())}`);
        lines.push('');

        // server / output
        const art = eng.artnet.stats;
        const s = eng.settings;
        const artRate = (art.packets - this._prevArtnet) / dt;
        const fps = (eng.stats.frames - this._prevFrames) / dt;
        const rps = (eng.stats.renders - this._prevRenders) / dt;
        this._prevArtnet = art.packets;
        this._prevFrames = eng.stats.frames;
        this._prevRenders = eng.stats.renders;

        const values = Programmer.snapshotValues().size;
        lines.push(...Dashboard.table(
            [{ title: 'Show' }, { title: 'Value' }, { title: 'Output' }, { title: 'Value' }],
            [
                ['Name', info.name, 'Art-Net', s.enabled ? `\x1b[32mON\x1b[0m → ${s.ip}:${s.port}` : 'off'],
                ['File', `shows/${info.fileName || '—'}`, 'Packets', `${art.packets}  (${artRate.toFixed(1)}/s)${art.errors ? `  \x1b[31m${art.errors} errors\x1b[0m` : ''}`],
                ['Saved', Dashboard.dateTime(info.savedAt), 'Source port', eng.artnet.boundPort === 6454 ? '6454' : `\x1b[33m${eng.artnet.boundPort || '—'} (not 6454)\x1b[0m`],
                ['Fixtures', String(PatchManager._fixtures.size), 'sACN', eng.sacnSettings.enabled ? `\x1b[32mON\x1b[0m → ${eng.sacnSettings.mode === 'unicast' ? eng.sacnSettings.ip : 'multicast'} · ${eng.sacn.stats.packets} pkts${eng.sacn.stats.errors ? `  \x1b[31m${eng.sacn.stats.errors} errors\x1b[0m` : ''}` : 'off'],
                ['', '', 'Universes', String(eng.universes.size)],
                ['Programmer', `${values} values · ${Programmer.selection.length} selected${Programmer.highlight ? ' · HIGHLIGHT' : ''}`, 'Frames', `${fps.toFixed(1)}/s (rate ${s.rate}) · ${rps.toFixed(1)} renders/s`],
                ['Effects', `${Effects.list().length} · ${eng.effects.runningCount()} running`, 'Render time', `${eng._frameMs.toFixed(2)} ms`],
                ['Armed', Pools.armed ? Pools.armed.action.toUpperCase() : '—', 'Memory', Dashboard.bytes(process.memoryUsage().rss)]
            ],
            width
        ));
        lines.push('');

        // remotes
        const rows = [];
        const totals = { inMsgs: 0, outMsgs: 0, inBytes: 0, outBytes: 0 };
        const alive = new Set();
        cs.clients.forEach((c, ws) => {
            alive.add(ws);
            const st = c.stats;
            const prev = this._prev.get(ws) || { inMsgs: st.inMsgs, outMsgs: st.outMsgs, inBytes: st.inBytes, outBytes: st.outBytes };
            const inRate = (st.inMsgs - prev.inMsgs) / dt;
            const outRate = (st.outMsgs - prev.outMsgs) / dt;
            const inBps = (st.inBytes - prev.inBytes) / dt;
            const outBps = (st.outBytes - prev.outBytes) / dt;
            this._prev.set(ws, { inMsgs: st.inMsgs, outMsgs: st.outMsgs, inBytes: st.inBytes, outBytes: st.outBytes });
            Object.keys(totals).forEach(k => { totals[k] += st[k]; });
            rows.push([
                `#${c.id}`,
                Dashboard.address(c.address),
                c.name || Dashboard.browser(c.userAgent),
                Dashboard.duration(now - c.connectedAt),
                `${st.inMsgs} · ${inRate.toFixed(1)}/s`,
                `${Dashboard.bytes(st.inBytes)} · ${Dashboard.bytes(Math.round(inBps))}/s`,
                `${st.outMsgs} · ${outRate.toFixed(1)}/s`,
                `${Dashboard.bytes(st.outBytes)} · ${Dashboard.bytes(Math.round(outBps))}/s`,
                `${st.cmds} / ${st.calls}`,
                st.lastIn ? `${Dashboard.duration(now - st.lastIn)} ago` : '—'
            ]);
        });
        [...this._prev.keys()].forEach(ws => { if (!alive.has(ws)) this._prev.delete(ws); });
        this._prevAt = now;

        lines.push(`\x1b[1m Remotes: ${cs.clients.size} connected\x1b[0m`);
        lines.push(...Dashboard.table(
            [
                { title: 'ID' }, { title: 'Address' }, { title: 'Client' }, { title: 'Connected' },
                { title: 'Msgs in', align: 'right' }, { title: 'Data in', align: 'right' },
                { title: 'Msgs out', align: 'right' }, { title: 'Data out', align: 'right' },
                { title: 'Cmd / Call', align: 'right' }, { title: 'Last input' }
            ],
            rows.length ? rows : [['', 'no remote connected — open the page in a browser', '', '', '', '', '', '', '', '']],
            width
        ));
        if (rows.length > 1) {
            lines.push(` total  in ${totals.inMsgs} msgs / ${Dashboard.bytes(totals.inBytes)}   out ${totals.outMsgs} msgs / ${Dashboard.bytes(totals.outBytes)}`);
        }
        lines.push('');

        // log
        const room = Math.max(3, Math.min(LOG_LINES, height - lines.length - 2));
        lines.push('\x1b[1m Log\x1b[0m');
        const color = { log: '', warn: '\x1b[33m', error: '\x1b[31m' };
        this.log.slice(-room).forEach(l => lines.push(Dashboard.cut(` \x1b[90m${l.time}\x1b[0m ${color[l.level]}${l.text}`, width)));

        process.stdout.write('\x1b[H\x1b[2J' + lines.join('\n') + '\n');
    }
}

module.exports = Dashboard;
