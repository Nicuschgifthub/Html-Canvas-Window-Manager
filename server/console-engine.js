/**
 * ConsoleEngine — the output loop of the console server. It reads the patch
 * and the programmer straight from the console state (PatchManager /
 * Programmer, loaded by server/console-core.js) and owns nothing else.
 *
 * Every frame (settings.rate Hz, own clock):
 *
 *   GDTF default
 *     → sequences          (PlaybackEngine, LTP between sequences, fades)
 *     → programmer         (always wins over the sequences)
 *     → effects            (EffectEngine, LTP over that / relative around it)
 *     → highlight          (selected fixtures, while highlight is on)
 *     → Pan / Tilt invert  (FixturePatch.outputRaw)
 *     → DMX universes → Art-Net and / or sACN (E1.31), each universe to every
 *       destination OutputRouting gives it (default mapping + routes)
 *
 * Remotes get the rendered universes back (~10 Hz, binary) for the DMX
 * monitor, plus a status message once a second (sent through `broadcast`).
 */
const ArtNetSender = require('./artnet.js');
const SACNSender = require('./sacn.js');
const ArtNetNodes = require('./artnet-nodes.js');
const EffectEngine = require('./effect-engine.js');
const PlaybackEngine = require('./playback-engine.js');

const MONITOR_INTERVAL_MS = 100;
const STATUS_INTERVAL_MS = 1000;

class ConsoleEngine {
    /**
     * @param {object} opts
     * @param {function} opts.broadcast    (message | Buffer) → send to every remote
     * @param {function} opts.remoteCount  () → number of connected remotes
     */
    constructor({ broadcast, remoteCount }) {
        this.broadcast = broadcast;
        this.remoteCount = remoteCount;
        this.settings = ShowDefaults.ARTNET;      // Art-Net + the output rate (all protocols)
        this.sacnSettings = ShowDefaults.SACN;

        this.artnet = new ArtNetSender();
        this.nodes = new ArtNetNodes(this.artnet);
        this.sacn = new SACNSender();
        this.effects = new EffectEngine();
        this.playback = new PlaybackEngine();
        globalThis.Playback = this.playback;

        this.universes = new Map();      // universe → Uint8Array(512), last rendered
        this._lastSent = new Map();      // universe → ms
        this._changed = new Set();       // universes changed since last Art-Net send
        this._monitorDirty = true;
        this._renderNow = true;

        this._timer = null;
        this._frameMs = 0;               // render time of the last frame
        this.stats = { frames: 0, renders: 0 };

        this._restartLoop();
        setInterval(() => this._sendMonitor(), MONITOR_INTERVAL_MS);
        setInterval(() => this.sendStatus(), STATUS_INTERVAL_MS);
    }

    /** Patch or programmer changed — render on the next frame. */
    invalidate() {
        this._renderNow = true;
    }

    /** A new remote wants the current universes right away. */
    monitorDirty() {
        this._monitorDirty = true;
    }

    setSettings(artnet) {
        this.settings = { ...ShowDefaults.ARTNET, ...(artnet || {}) };
        this.universes.forEach((_, u) => this._changed.add(u));
        this._restartLoop();
        this.invalidate();
    }

    _sacnStreams(settings) {
        const out = new Map();     // `${ip}/${universe}` → dest
        if (!settings.enabled) return out;
        this.universes.forEach((_, u) => OutputRouting.sacnDestinations(u, settings).forEach(d => out.set(`${d.ip}/${d.universe}`, d)));
        return out;
    }

    setSacnSettings(sacn) {
        const before = this.sacnSettings;
        const next = { ...ShowDefaults.SACN, ...(sacn || {}) };
        // streams that stop: receivers drop us right away instead of holding the last frame until their timeout
        const now = this._sacnStreams(next);
        const gone = [...this._sacnStreams(before).entries()].filter(([k]) => !now.has(k)).map(([, d]) => d);
        if (gone.length) this.sacn.terminate(gone, before);
        this.sacnSettings = next;
        this.universes.forEach((_, u) => this._changed.add(u));
        this.invalidate();
    }

    setEffects(list) {
        this.effects.setEffects(list);
        this.invalidate();
    }

    // ── output loop ──────────────────────────────────────────────────────

    _restartLoop() {
        if (this._timer) clearInterval(this._timer);
        const rate = Math.max(1, Math.min(44, Number(this.settings.rate) || 30));
        this._timer = setInterval(() => this._frame(), 1000 / rate);
    }

    _frame() {
        const now = Date.now();
        this.stats.frames++;
        this.playback.tick(now);
        // nothing moves without effects / fades — only re-render after a change
        if (this._renderNow || this.effects.hasRunning() || this.playback.hasRunning(now)) {
            this._renderNow = false;
            const t0 = process.hrtime.bigint();
            this._render(now);
            this._frameMs = Number(process.hrtime.bigint() - t0) / 1e6;
            this.stats.renders++;
        }
        const artnet = !!this.settings.enabled;
        const sacn = !!this.sacnSettings.enabled;
        if (!artnet && !sacn) return;

        this.universes.forEach((data, u) => {
            const stale = now - (this._lastSent.get(u) || 0) > 800; // keep-alive (sACN receivers time out after 2.5 s)
            if (this._changed.has(u) || stale) {
                this._changed.delete(u);
                this._lastSent.set(u, now);
                if (artnet) OutputRouting.artnetDestinations(u, this.settings).forEach(d => this.artnet.sendTo(d.portAddress, data, d.ip, d.port, u));
                if (sacn) OutputRouting.sacnDestinations(u, this.sacnSettings).forEach(d => this.sacn.send(d, data, this.sacnSettings));
            }
        });
    }

    _render(now) {
        const patch = PatchManager._fixtures; // Map fid → FixturePatch

        // 1. default, per channel (kept raw so effects and invert work in function space)
        const raws = new Map(); // fixture → Map(channelKey → raw)
        patch.forEach(fixture => {
            const m = new Map();
            fixture.channels.forEach(ch => m.set(ch.key, ch.default));
            raws.set(fixture, m);
        });

        // 2. sequences (LTP among themselves), 3. programmer on top of them
        this.playback.apply((fixture, ch, raw) => { const m = raws.get(fixture); if (m) m.set(ch.key, raw); }, now);
        patch.forEach(fixture => {
            const m = raws.get(fixture);
            fixture.channels.forEach(ch => {
                if (Programmer.isChannelProgrammed(fixture.fid, ch.key)) m.set(ch.key, Programmer.resolveRaw(fixture, ch));
            });
        });

        // 4. effects — relative ones move around the value before effects (a copy, so they never feed back into themselves)
        const base = new Map();
        raws.forEach((m, fixture) => base.set(fixture, new Map(m)));
        const baseRaw = (fixture, ch) => {
            const m = base.get(fixture);
            return m && m.has(ch.key) ? m.get(ch.key) : ch.default;
        };
        this.effects.apply(patch, baseRaw, (fixture, ch, raw) => raws.get(fixture).set(ch.key, raw), now);

        // 5. highlight, 6. invert, 7. bytes into universes
        const highlighted = Programmer.highlight ? new Set(Programmer.selection) : null;
        const next = new Map();
        const uni = (u) => {
            if (!next.has(u)) next.set(u, new Uint8Array(512));
            return next.get(u);
        };

        patch.forEach(fixture => {
            const m = raws.get(fixture);
            const hl = highlighted && highlighted.has(fixture.fid);
            fixture.channels.forEach(ch => {
                let raw = m.get(ch.key);
                if (hl && ch.highlight !== null && ch.highlight !== undefined) raw = ch.highlight;
                raw = fixture.outputRaw(ch, raw);
                const bytes = GDTFParser.splitBytes(raw, ch.bytes);
                fixture.getChannelAddresses(ch).forEach((addr, i) => {
                    if (addr.address < 1 || addr.address > 512) return;
                    uni(addr.universe)[addr.address - 1] = bytes[i];
                });
            });
        });

        // diff → which universes need sending
        const all = new Set([...this.universes.keys(), ...next.keys()]);
        all.forEach(u => {
            const before = this.universes.get(u);
            const after = next.get(u) || new Uint8Array(512);
            if (!before || before.some((v, i) => v !== after[i])) {
                this._changed.add(u);
                this._monitorDirty = true;
            }
            next.set(u, after);
        });
        this.universes = next;
    }

    // ── to the remotes ───────────────────────────────────────────────────

    /** Binary: [0x44 'D'] then per universe [u16 LE universe][512 bytes]. */
    _sendMonitor() {
        if (!this._monitorDirty || !this.remoteCount()) return;
        this._monitorDirty = false;
        const list = [...this.universes.entries()];
        const buf = Buffer.alloc(1 + list.length * 514);
        buf[0] = 0x44;
        list.forEach(([u, data], i) => {
            const o = 1 + i * 514;
            buf.writeUInt16LE(u, o);
            buf.set(data, o + 2);
        });
        this.broadcast(buf);
    }

    sendStatus() {
        if (!this.remoteCount()) return;
        this.broadcast({
            type: 'status',
            artnet: {
                enabled: !!this.settings.enabled,
                packets: this.artnet.stats.packets,
                errors: this.artnet.stats.errors,
                lastError: this.artnet.stats.lastError,
                sourcePort: this.artnet.boundPort
            },
            sacn: {
                enabled: !!this.sacnSettings.enabled,
                packets: this.sacn.stats.packets,
                errors: this.sacn.stats.errors,
                lastError: this.sacn.stats.lastError
            },
            fixtures: PatchManager._fixtures.size,
            universes: this.universes.size,
            effectsRunning: this.effects.runningCount(),
            // elapsed cycles per running effect — the phaser editor animates from this
            effectCycles: Object.fromEntries(this.effects.effects.filter(e => e.running).map(e => [e.id, this.effects.cyclesFor(e)])),
            frameMs: Math.round(this._frameMs * 100) / 100,
            remotes: this.remoteCount()
        });
    }
}

module.exports = ConsoleEngine;
