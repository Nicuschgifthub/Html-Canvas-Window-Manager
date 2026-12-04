/**
 * HCWNetworkField — Output & Network: Art-Net / sACN output settings, the
 * universe routing and the Art-Net nodes found on the network.
 *
 *   ┌ title ───────────────────────────────────────── status ─ ✕ ┐
 *   │ OUTPUT        │  card                                       │
 *   │  Art-Net   ●  │   label ............ [ value box       ✎ ]   │
 *   │  sACN      ○  │   label ............ [ seg | seg | seg ]    │
 *   │  Universes 2  │  card …                                     │
 *   │ NODES      ⟳  │                                             │
 *   │  .200 Node 2  │                                             │
 *   └───────────────┴─────────────────────────────────────────────┘
 *
 * Built on HCWPanelField (title, nav, cards, dialogs). The field only draws and reports what was tapped; FGMNetwork
 * (public/fgm/fgm-network.js) feeds it with setData() and does the work.
 * Confirm dialogs are drawn inside the field (confirm() → Promise<boolean>).
 *
 * data: {
 *   connected, artnet: {enabled, ip, port, universeStart, rate}, sacn: {enabled, mode, ip, universeStart, priority, sourceName},
 *   (artnet / sacn also carry unrouted + routes, see OutputRouting)
 *   status, artStats: {packets, errors, lastError, rate}, sacnStats: {…}, sourcePort,
 *   universes: [{ u, fixtures, active }], nodes: [ArtNetNodes.list() node], interfaces: [], nodesError
 * }
 */
class HCWNetworkField extends HCWPanelField {
    constructor(label = 'Output & Network') {
        super(label);
        this.className = 'HCWNetworkField';
        this.page = 'artnet';           // artnet | sacn | artnet-route | sacn-route | universes | nodes | node
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.NETWORK;
    }

    // ── helpers shared with FGMNetwork ───────────────────────────────────

    static netSubUni(pa) {
        pa = Number(pa) || 0;
        return `${pa >> 8}:${(pa >> 4) & 15}:${pa & 15}`;
    }

    /** "1", "0:0:1" or "0.0.1" → port-address, null when invalid */
    static parsePortAddress(text) {
        const s = String(text).trim();
        if (/^\d+$/.test(s)) { const n = Number(s); return n <= 0x7fff ? n : null; }
        const m = /^(\d+)[:.](\d+)[:.](\d+)$/.exec(s);
        if (!m) return null;
        const [net, sub, uni] = [Number(m[1]), Number(m[2]), Number(m[3])];
        if (net > 127 || sub > 15 || uni > 15) return null;
        return (net << 8) | (sub << 4) | uni;
    }

    /**
     * "5", "1-5", "1–5", "1..5" → { from, to }. With addresses (Art-Net) each end may be
     * Net:Sub:Uni ("0:0:5-0:0:9"). null when invalid.
     */
    static parseRange(text, kind = 'number') {
        const one = (t) => kind === 'artnet' ? HCWNetworkField.parsePortAddress(t) : (/^\d+$/.test(t.trim()) ? Number(t.trim()) : null);
        const parts = String(text).trim().split(/\s*(?:-|–|\.\.|to)\s*/i).filter(Boolean);
        if (parts.length < 1 || parts.length > 2) return null;
        const from = one(parts[0]);
        const to = parts.length === 2 ? one(parts[1]) : from;
        if (from === null || to === null || to < from) return null;
        return { from, to };
    }

    static plural(n, word) {
        return `${n} ${word}${n === 1 ? '' : 's'}`;
    }

    static isInputPort(p) {
        return p.canInput && !p.canOutput;
    }

    static portAddress(p) {
        return HCWNetworkField.isInputPort(p) ? p.inputAddress : p.outputAddress;
    }

    /** What a node port receives from us: { text, state: good | off | none | input, universes: [n] } */
    static portReceives(p, nodeIp, artnet, sacn, patched = null) {
        if (HCWNetworkField.isInputPort(p)) return { text: 'input — sends DMX to the network', state: 'input', universes: [] };
        const pa = HCWNetworkField.portAddress(p);
        const proto = p.output && p.output.sacn ? 'sacn' : 'artnet';
        const name = proto === 'sacn' ? 'sACN' : 'Art-Net';
        const settings = (proto === 'sacn' ? sacn : artnet) || {};
        let hits = OutputRouting.receivedBy(proto, pa, nodeIp, artnet || {}, sacn || {});
        // only universes that exist in the patch count — an empty one would be "received" but nothing is sent
        if (patched) hits = hits.filter(h => patched.has(h.u));
        if (!hits.length) return { text: `nothing of ours on ${name} ${HCWNetworkField.addr(proto, pa)}`, state: 'none', universes: [] };
        const us = hits.map(h => h.u);
        return {
            text: `patch universe ${us.join(' + ')} via ${name}${hits.some(h => h.route) ? ' route' : ''}${settings.enabled ? '' : ` (${name} output is off)`}`,
            state: settings.enabled ? 'good' : 'off',
            universes: us
        };
    }

    _report(intent, data = {}) {
        if (typeof FGMNetwork !== 'undefined') FGMNetwork.handle(this, intent, data);
    }

    _titleStatus(d) {
        if (!d.connected) return { text: '⚠ server not connected', color: GS.STATUS.OFFLINE };
        return {
            text: `Art-Net ${d.artnet?.enabled ? 'ON' : 'OFF'}  ·  sACN ${d.sacn?.enabled ? 'ON' : 'OFF'}`,
            color: GS.PALETTE.TEXT_SECONDARY
        };
    }

    // ── navigation ───────────────────────────────────────────────────────

    _navActive(page, id) {
        return (this.page === page || this.page === `${page}-route`) && (page !== 'node' || this.nodeId === id);
    }

    _navItems(n, d) {
        const C = GS.FIELDS.PANEL;
        const a = d.artnet || {}, s = d.sacn || {};
        n.section('OUTPUT');
        const sub = (on, def, routes) => {
            if (!on) return 'off';
            const count = (routes || []).filter(r => r.enabled !== false).length;
            return [def, count ? HCWNetworkField.plural(count, 'route') : null].filter(Boolean).join(' · ') || 'nothing routed';
        };
        n.item('artnet', null, 'Art-Net', sub(a.enabled, a.unrouted !== false ? `→ ${a.ip}` : null, a.routes), { text: a.enabled ? 'ON' : 'OFF', color: a.enabled ? C.GOOD : C.OFF });
        n.item('sacn', null, 'sACN', sub(s.enabled, s.unrouted !== false ? `→ ${s.mode === 'unicast' ? s.ip || '?' : 'multicast'}` : null, s.routes), { text: s.enabled ? 'ON' : 'OFF', color: s.enabled ? C.GOOD : C.OFF });
        n.item('universes', null, 'Routing', 'patch → Art-Net / sACN', { text: HCWNetworkField.plural((d.universes || []).length, 'univ.'), color: C.LABEL });

        n.gap(6);
        n.section('ART-NET NODES', { label: 'Poll', intent: 'poll' });
        const nodes = d.nodes || [];
        n.item('nodes', null, 'All nodes', `${nodes.filter(node => node.online).length} online`, null, 40);
        nodes.forEach(node => {
            const color = !node.online ? C.ERROR : node.indicator === 'locate' ? C.WARN : C.GOOD;
            n.item('node', node.id, node.longName || node.ports[0]?.shortName || 'Node', `${node.ip} · ${node.ports.length} port${node.ports.length === 1 ? '' : 's'}`, { color }, 50);
        });
    }

    // ── content pages ────────────────────────────────────────────────────

    _renderPage(ctx, x, y, w, d) {
        const node = this.page === 'node' ? (d.nodes || []).find(n => n.id === this.nodeId) : null;
        if (this.page === 'artnet') return this._pageArtnet(ctx, x, y, w, d);
        else if (this.page === 'sacn') return this._pageSacn(ctx, x, y, w, d);
        else if (this.page === 'artnet-route') return this._pageRoute(ctx, x, y, w, d, 'artnet');
        else if (this.page === 'sacn-route') return this._pageRoute(ctx, x, y, w, d, 'sacn');
        else if (this.page === 'universes') return this._pageUniverses(ctx, x, y, w, d);
        else if (this.page === 'node' && node) return this._pageNode(ctx, x, y, w, d, node);
        return this._pageNodes(ctx, x, y, w, d);
    }

    _outputSwitchCard(ctx, x, y, w, on, intent, title, statusLine, statusColor) {
        const C = GS.FIELDS.PANEL;
        const h = 70;
        this._card(ctx, x, y, w, h);
        this._switch(ctx, 'content', x + 16, y + (h - 30) / 2, on, { intent });
        this._text(ctx, title, x + 90, statusLine ? y + 24 : y + h / 2, { font: GS.FONTS.HEADER, maxW: w - 110 });
        if (statusLine) this._text(ctx, statusLine, x + 90, y + 47, { font: GS.FONTS.SMALL_BOLD, color: statusColor, maxW: w - 110 });
        return y + h + 12;
    }

    _statsCard(ctx, x, y, w, stats, extra = []) {
        const C = GS.FIELDS.PANEL;
        const rows = [
            ['Packets sent', `${stats.packets || 0}   (${(stats.rate || 0).toFixed(1)} / s)`, null],
            ['Errors', String(stats.errors || 0), stats.errors ? C.ERROR : null],
            ['Last error', stats.lastError || '–', stats.lastError ? C.ERROR : C.HINT],
            ...extra
        ];
        const h = 32 + rows.length * 28 + 8;
        const by = this._card(ctx, x, y, w, h, 'Statistics');
        rows.forEach((r, k) => this._infoRow(ctx, x + 16, by + k * 28, w - 32, r[0], r[1], r[2]));
        return y + h + 12;
    }

    /** chips: [{ label, value, active }] — a row of quick-pick buttons, wraps */
    _chips(ctx, x, y, w, chips, intent, dataFn) {
        let cx = x, cy = y;
        const h = 30;
        ctx.font = GS.FONTS.SMALL_BOLD;
        chips.forEach(c => {
            const cw = Math.min(w, ctx.measureText(c.label).width + 28);
            if (cx + cw > x + w) { cx = x; cy += h + 6; }
            this._button(ctx, 'content', cx, cy, cw, h, c.label, { intent, data: dataFn(c), active: c.active, font: GS.FONTS.SMALL_BOLD });
            cx += cw + 6;
        });
        return cy + h;
    }

    _chipsHeight(ctx, w, chips) {
        ctx.font = GS.FONTS.SMALL_BOLD;
        let cx = 0, lines = 1;
        chips.forEach(c => {
            const cw = Math.min(w, ctx.measureText(c.label).width + 28);
            if (cx + cw > w) { cx = 0; lines++; }
            cx += cw + 6;
        });
        return lines * 30 + (lines - 1) * 6;
    }

    _targetChips(d, current) {
        const chips = [{ label: 'Broadcast 255.255.255.255', value: '255.255.255.255' }];
        (d.interfaces || []).forEach(i => {
            const [ip, mask] = i.split('/');
            const a = ip.split('.').map(Number), m = (mask || '255.255.255.0').split('.').map(Number);
            const bc = a.map((n, k) => (n & m[k]) | (~m[k] & 255)).join('.');
            if (!chips.some(c => c.value === bc)) chips.push({ label: `Subnet ${bc}`, value: bc });
        });
        (d.nodes || []).filter(n => n.online).forEach(n => chips.push({ label: `${n.ip} · ${n.longName || 'node'}`, value: n.ip }));
        chips.forEach(c => { c.active = c.value === current; });
        return chips;
    }

    /** Art-Net / sACN address as text: port-address → "0:0:1", sACN universe → "U 5" */
    static addr(proto, n) {
        return proto === 'sacn' ? `U ${n}` : HCWNetworkField.netSubUni(n);
    }

    static routeText(proto, r) {
        const last = r.from + r.count - 1;
        const A = (n) => HCWNetworkField.addr(proto, n);
        return r.count > 1
            ? `Patch ${r.from}–${last}  →  ${A(r.start)} … ${A(r.start + r.count - 1)}`
            : `Patch ${r.from}  →  ${A(r.start)}`;
    }

    _patchedSet() {
        return new Set(((this.data && this.data.universes) || []).map(r => r.u));
    }

    _destText(proto, mode, ip, d) {
        const node = (d.nodes || []).find(n => n.ip === ip);
        const name = node ? `  (${node.longName || 'node'})` : '';
        if (proto === 'sacn') return mode === 'unicast' ? (ip ? `unicast → ${ip}${name}` : 'unicast — no IP set') : 'multicast 239.255.x.y';
        return OutputRouting.isBroadcast(ip) ? `broadcast → ${ip}` : `unicast → ${ip}${name}`;
    }

    _pageArtnet(ctx, x, y, w, d) {
        const C = GS.FIELDS.PANEL;
        const a = d.artnet || {};
        const R = HCWNetworkField.ROW_H;
        y = this._pageTitle(ctx, x, y, w, 'Art-Net', 'Sends every patched universe as ArtDmx over UDP — to the default and / or along routes.');

        const st = d.artStats || {};
        const status = a.enabled
            ? st.errors && st.lastError ? st.lastError : `Sending ${HCWNetworkField.plural((d.universes || []).length, 'universe')}`
            : 'Off';
        y = this._outputSwitchCard(ctx, x, y, w, a.enabled, 'artnet-toggle', 'Art-Net output', a.enabled ? status : '',
            a.enabled ? (st.lastError ? C.ERROR : C.GOOD) : C.HINT);

        y = this._routesSummary(ctx, x, y, w, d, 'artnet');

        // default
        const unrouted = a.unrouted !== false;
        const node = (d.nodes || []).find(n => n.ip === a.ip);
        const chips = this._targetChips(d, a.ip);
        const chipsH = this._chipsHeight(ctx, w - 32, chips);
        let h = 32 + R + 8 + (unrouted ? R + 8 + chipsH + 10 + R + 4 : 0);
        let by = this._card(ctx, x, y, w, h, 'Default');
        this._segRow(ctx, 'content', x + 16, by, w - 32, 'Unrouted universes', [{ label: 'Send to default', value: true }, { label: "Don't send", value: false }], unrouted, 'artnet-unrouted');
        by += R + 8;
        if (unrouted) {
            this._valueRow(ctx, 'content', x + 16, by, w - 32, 'Target IP', a.ip, {
                hint: OutputRouting.isBroadcast(a.ip) ? 'Broadcast — every node gets it' : node ? `Unicast → ${node.longName || 'node'}` : 'Unicast',
                intent: 'artnet-edit', data: { key: 'ip' }
            });
            by += R + 8;
            by = this._chips(ctx, x + 16, by, w - 32, chips, 'artnet-set', c => ({ changes: { ip: c.value } })) + 10;
            const us = Number(a.universeStart) || 0;
            this._valueRow(ctx, 'content', x + 16, by, w - 32, 'Patch universe 1 =', `${HCWNetworkField.netSubUni(us)}   (port-address ${us})`, {
                hint: `2 → ${HCWNetworkField.netSubUni(us + 1)},  3 → ${HCWNetworkField.netSubUni(us + 2)} …`,
                intent: 'artnet-edit', data: { key: 'universeStart' }
            });
        }
        y += h + 12;

        // port + rate
        const rates = [25, 30, 40, 44];
        if (!rates.includes(Number(a.rate))) rates.push(Number(a.rate));
        h = 32 + R * 2 + 12;
        by = this._card(ctx, x, y, w, h, 'Port & rate');
        this._valueRow(ctx, 'content', x + 16, by, w - 32, 'UDP port', String(a.port), { hint: 'Standard 6454 (all routes)', intent: 'artnet-edit', data: { key: 'port' } });
        by += R + 4;
        this._segRow(ctx, 'content', x + 16, by, w - 32, 'Frames per second', rates.sort((p, q) => p - q).map(r => ({ label: `${r} Hz`, value: r })), Number(a.rate), 'artnet-rate', {}, 'Art-Net and sACN');
        y += h + 12;

        const sp = d.sourcePort;
        return this._statsCard(ctx, x, y, w, st, [
            ['Source port', sp === 6454 ? '6454' : `⚠ ${sp || '–'} — some nodes ignore this`, sp === 6454 ? null : C.WARN]
        ]);
    }

    _pageSacn(ctx, x, y, w, d) {
        const C = GS.FIELDS.PANEL;
        const s = d.sacn || {};
        const R = HCWNetworkField.ROW_H;
        y = this._pageTitle(ctx, x, y, w, 'sACN (E1.31)', 'Streaming ACN — multicast per universe or unicast, as default and / or along routes.');

        const st = d.sacnStats || {};
        const unrouted = s.unrouted !== false;
        const unicast = s.mode === 'unicast';
        const status = s.enabled
            ? unrouted && unicast && !s.ip ? 'No target IP set' : `Sending ${HCWNetworkField.plural((d.universes || []).length, 'universe')}`
            : 'Off';
        y = this._outputSwitchCard(ctx, x, y, w, s.enabled, 'sacn-toggle', 'sACN output', s.enabled ? status : '',
            s.enabled ? (unrouted && unicast && !s.ip ? C.WARN : C.GOOD) : C.HINT);

        y = this._routesSummary(ctx, x, y, w, d, 'sacn');

        // default
        const chips = unicast ? this._targetChips(d, s.ip).filter(c => !OutputRouting.isBroadcast(c.value)) : [];
        const chipsH = chips.length ? this._chipsHeight(ctx, w - 32, chips) + 10 : 0;
        let h = 32 + R + 8 + (unrouted ? R + 8 + (unicast ? R + 8 + chipsH : 0) + R + 4 : 0);
        let by = this._card(ctx, x, y, w, h, 'Default');
        this._segRow(ctx, 'content', x + 16, by, w - 32, 'Unrouted universes', [{ label: 'Send to default', value: true }, { label: "Don't send", value: false }], unrouted, 'sacn-unrouted');
        by += R + 8;
        if (unrouted) {
            this._segRow(ctx, 'content', x + 16, by, w - 32, 'Mode', [{ label: 'Multicast', value: 'multicast' }, { label: 'Unicast', value: 'unicast' }], unicast ? 'unicast' : 'multicast', 'sacn-set-mode');
            by += R + 8;
            if (unicast) {
                this._valueRow(ctx, 'content', x + 16, by, w - 32, 'Target IP', s.ip || 'not set', { intent: 'sacn-edit', data: { key: 'ip' }, hint: s.ip ? null : 'tap to set', hintColor: C.WARN });
                by += R + 8;
                if (chips.length) by = this._chips(ctx, x + 16, by, w - 32, chips, 'sacn-set', c => ({ changes: { ip: c.value } })) + 10;
            } else {
                const u = Number(s.universeStart) || 1;
                by += 0;
            }
            this._valueRow(ctx, 'content', x + 16, by, w - 32, 'Patch universe 1 =', `sACN universe ${s.universeStart}`, { intent: 'sacn-edit', data: { key: 'universeStart' }, hint: 'usually 1' });
        }
        y += h + 12;

        h = 32 + R * 2 + 12;
        by = this._card(ctx, x, y, w, h, 'Priority & name');
        const prios = [50, 100, 150, 200];
        if (!prios.includes(Number(s.priority))) prios.push(Number(s.priority));
        this._segRow(ctx, 'content', x + 16, by, w - 32, 'Priority', prios.sort((p, q) => p - q).map(p => ({ label: String(p), value: p })), Number(s.priority), 'sacn-set-priority', {}, 'highest source wins');
        by += R + 4;
        this._valueRow(ctx, 'content', x + 16, by, w - 32, 'Source name', s.sourceName, { intent: 'sacn-edit', data: { key: 'sourceName' }, mono: false, hint: 'shown on receivers' });
        y += h + 12;

        return this._statsCard(ctx, x, y, w, st);
    }

    _pageRoute(ctx, x, y, w, d, proto) {
        const C = GS.FIELDS.PANEL;
        const R = HCWNetworkField.ROW_H;
        const settings = (proto === 'sacn' ? d.sacn : d.artnet) || {};
        const name = proto === 'sacn' ? 'sACN' : 'Art-Net';
        const r = (settings.routes || []).find(o => o.id === this.nodeId);
        this._button(ctx, 'content', x, y, 130, 30, `‹ ${name}`, { key: 'back', local: () => this.setPage(proto) });
        y += 42;
        if (!r) {
            this._text(ctx, 'This route does not exist any more.', x + 2, y + 10, { font: GS.FONTS.LABEL, color: C.HINT });
            return y + 30;
        }
        const ref = { proto, id: r.id };
        y = this._pageTitle(ctx, x, y, w, `${name} route`, HCWNetworkField.routeText(proto, r) + '   ·   ' + this._destText(proto, r.mode, r.ip, d));

        // universes
        let h = 32 + 44 + R * 3 + 12;
        let by = this._card(ctx, x, y, w, h, 'Universes');
        this._switch(ctx, 'content', x + 16, by + 4, r.enabled !== false, { intent: 'route-toggle', data: ref });
        this._text(ctx, r.enabled !== false ? 'Active' : 'Off', x + 88, by + 19, { font: GS.FONTS.LABEL, color: r.enabled !== false ? C.GOOD : C.HINT, maxW: w - 110 });
        by += 44;
        this._valueRow(ctx, 'content', x + 16, by, w - 32, 'First patch universe', String(r.from), { intent: 'route-edit', data: { ...ref, key: 'from' } });
        by += R + 4;
        this._valueRow(ctx, 'content', x + 16, by, w - 32, 'Number of universes', String(r.count), { intent: 'route-edit', data: { ...ref, key: 'count' }, hint: `patch ${r.from} – ${r.from + r.count - 1}` });
        by += R + 4;
        this._valueRow(ctx, 'content', x + 16, by, w - 32, `${name} universe of patch ${r.from}`,
            proto === 'sacn' ? `sACN universe ${r.start}` : `${HCWNetworkField.netSubUni(r.start)}   (port-address ${r.start})`,
            { intent: 'route-edit', data: { ...ref, key: 'start' } });
        y += h + 12;

        // destination
        if (proto === 'sacn') {
            const unicast = r.mode === 'unicast';
            const chips = unicast ? this._targetChips(d, r.ip).filter(c => !OutputRouting.isBroadcast(c.value)) : [];
            const chipsH = chips.length ? this._chipsHeight(ctx, w - 32, chips) + 10 : 0;
            h = 32 + R + 8 + (unicast ? R + 8 + chipsH : 0);
            by = this._card(ctx, x, y, w, h, 'Destination');
            this._segRow(ctx, 'content', x + 16, by, w - 32, 'Mode', [{ label: 'Multicast', value: 'multicast' }, { label: 'Unicast', value: 'unicast' }], unicast ? 'unicast' : 'multicast', 'route-set-mode', ref);
            by += R + 8;
            if (unicast) {
                this._valueRow(ctx, 'content', x + 16, by, w - 32, 'Target IP', r.ip || 'not set', { intent: 'route-edit', data: { ...ref, key: 'ip' }, hint: r.ip ? null : 'tap to set', hintColor: C.WARN });
                by += R + 8;
                if (chips.length) this._chips(ctx, x + 16, by, w - 32, chips, 'route-set', c => ({ ...ref, changes: { ip: c.value } }));
            }
        } else {
            const chips = this._targetChips(d, r.ip);
            const chipsH = this._chipsHeight(ctx, w - 32, chips);
            h = 32 + R + 8 + chipsH + 12;
            by = this._card(ctx, x, y, w, h, 'Destination');
            this._valueRow(ctx, 'content', x + 16, by, w - 32, 'Target IP', r.ip, {
                intent: 'route-edit', data: { ...ref, key: 'ip' },
                hint: OutputRouting.isBroadcast(r.ip) ? 'Broadcast' : 'Unicast — only this device'
            });
            by += R + 8;
            this._chips(ctx, x + 16, by, w - 32, chips, 'route-set', c => ({ ...ref, changes: { ip: c.value } }));
        }
        y += h + 12;

        // preview — and which node ports get it
        const shown = Math.min(r.count, 8);
        h = 32 + shown * 24 + (r.count > shown ? 24 : 0) + 8;
        by = this._card(ctx, x, y, w, h, 'Preview');
        for (let i = 0; i < shown; i++) {
            const u = r.from + i, addr = r.start + i;
            const receivers = [];
            (d.nodes || []).forEach(n => n.ports.forEach((p, pi) => {
                if (HCWNetworkField.isInputPort(p) || !!(p.output && p.output.sacn) !== (proto === 'sacn')) return;
                if (HCWNetworkField.portAddress(p) !== addr) return;
                const reach = proto === 'sacn' ? (r.mode !== 'unicast' || r.ip === n.ip) : (r.ip === n.ip || OutputRouting.isBroadcast(r.ip));
                if (reach) receivers.push(`${n.ip} ${p.shortName || 'Port ' + (pi + 1)}`);
            }));
            const ly = by + i * 24 + 10;
            this._text(ctx, `Patch ${u}`, x + 16, ly, { font: GS.FONTS.SMALL_BOLD, color: C.LABEL });
            this._text(ctx, `→ ${HCWNetworkField.addr(proto, addr)}`, x + 100, ly, { font: GS.FIELDS.PANEL.MONO });
            this._text(ctx, receivers.length ? '● ' + receivers.join(',  ') : 'no node port found on this address', x + 220, ly,
                { font: GS.FONTS.SMALL, color: receivers.length ? C.GOOD : C.HINT, maxW: w - 240 });
        }
        if (r.count > shown) this._text(ctx, `… ${r.count - shown} more`, x + 16, by + shown * 24 + 10, { font: GS.FONTS.SMALL, color: C.HINT });
        y += h + 12;

        this._button(ctx, 'content', x, y, 170, 34, 'Delete route', { intent: 'route-delete', data: ref, kind: 'danger' });
        return y + 46;
    }

    _pageUniverses(ctx, x, y, w, d) {
        y = this._pageTitle(ctx, x, y, w, 'Routing', 'Which patch universes go where. Tap a cell to change it — e.g. Patch 1-5 → Art-Net 5-9 → 192.168.2.200.');
        y = this._rulesCard(ctx, x, y, w, d, 'artnet');
        y = this._rulesCard(ctx, x, y, w, d, 'sacn');
        return this._resultCard(ctx, x, y, w, d);
    }

    /** A bordered, tappable table cell with one or two lines. */
    _cell(ctx, x, y, w, h, line1, line2, { intent = null, data = {}, key = null, local = null, color = null, mono = true, dim = false } = {}) {
        const C = GS.FIELDS.PANEL;
        const tappable = !!(intent || local);
        const t = tappable ? this._target('content', x, y, w, h, { intent, data, key, local }) : null;
        this._rr(ctx, x, y, w, h, 6);
        ctx.fillStyle = t && this._pressed(t.id) ? C.VALUE_BOX_PRESSED : tappable ? C.VALUE_BOX_BG : 'transparent';
        ctx.fill();
        if (tappable) { ctx.strokeStyle = C.VALUE_BOX_BORDER; ctx.lineWidth = 1; ctx.stroke(); }
        const main = dim ? C.OFF : color || C.VALUE;
        this._text(ctx, line1, x + 10, line2 ? y + h / 2 - 8 : y + h / 2, { font: mono ? GS.FIELDS.PANEL.MONO : GS.FONTS.LABEL, color: main, maxW: w - 20 });
        if (line2) this._text(ctx, line2, x + 10, y + h / 2 + 9, { font: GS.FONTS.SMALL, color: dim ? C.OFF : C.HINT, maxW: w - 20 });
    }

    /** Node ports that get something from this rule (route id, or null = default). */
    _ruleReceivers(d, proto, routeId) {
        const patched = this._patchedSet();
        const out = [];
        (d.nodes || []).forEach(n => n.ports.forEach((p, pi) => {
            if (HCWNetworkField.isInputPort(p) || !!(p.output && p.output.sacn) !== (proto === 'sacn')) return;
            const hits = OutputRouting.receivedBy(proto, HCWNetworkField.portAddress(p), n.ip, d.artnet || {}, d.sacn || {})
                .filter(h => h.route === routeId && patched.has(h.u));
            if (hits.length) out.push({ text: `${n.ip} ${p.shortName || 'Port ' + (pi + 1)}`, u: hits.map(h => h.u), online: n.online });
        }));
        return out;
    }

    _rulesCard(ctx, x, y, w, d, proto) {
        const C = GS.FIELDS.PANEL;
        const settings = (proto === 'sacn' ? d.sacn : d.artnet) || {};
        const name = proto === 'sacn' ? 'sACN' : 'Art-Net';
        const on = !!settings.enabled;
        const routes = settings.routes || [];
        const rowH = 50, gap = 6;
        const rows = routes.length + 1;                                  // + default row
        const h = 56 + 22 + rows * (rowH + gap) + 6;

        ctx.fillStyle = C.CARD_BG;
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = C.CARD_HEADER_BG;
        ctx.fillRect(x, y, w, 54);

        // header: protocol, output switch, add
        this._switch(ctx, 'content', x + 14, y + 12, on, { intent: `${proto}-toggle` });
        this._text(ctx, name, x + 84, y + 20, { font: GS.FONTS.HEADER });
        this._text(ctx, on ? 'ON' : 'OFF', x + 84, y + 38, { font: GS.FONTS.SMALL_BOLD, color: on ? C.GOOD : C.HINT, maxW: w - 300 });
        this._button(ctx, 'content', x + w - 174, y + 12, 160, 32, `+ Add ${name} route`, { intent: 'route-add', data: { proto }, kind: 'primary', font: GS.FONTS.SMALL_BOLD });

        // columns
        const tx = x + 12, tw = w - 24;
        const swW = 70, arrowW = 26, chevW = 26, delW = 40;
        const avail = tw - swW - arrowW - chevW - delW;
        const col = {};
        col.patch = { x: tx + swW, w: avail * 0.2 };
        col.out = { x: col.patch.x + col.patch.w + arrowW, w: avail * 0.27 };
        col.dest = { x: col.out.x + col.out.w + 6, w: avail * 0.31 };
        col.rec = { x: col.dest.x + col.dest.w + 6, w: avail - col.patch.w - col.out.w - col.dest.w - 12 };
        let ry = y + 56;
        [['On', tx + 4], ['Patch universes', col.patch.x + 4], [`${name} universes`, col.out.x + 4], ['Destination', col.dest.x + 4], ['Received by', col.rec.x + 4]]
            .forEach(([t, cx]) => this._text(ctx, t.toUpperCase(), cx, ry + 6, { font: GS.FONTS.TINY_BOLD, color: C.CARD_TITLE }));
        ry += 22;

        const A = (n) => HCWNetworkField.addr(proto, n);
        const destOf = (mode, ip) => proto === 'sacn'
            ? (mode === 'unicast' ? { l1: ip || 'no IP set', l2: 'unicast', color: ip ? null : C.WARN } : { l1: 'multicast', l2: '239.255.x.y', color: null })
            : (OutputRouting.isBroadcast(ip) ? { l1: ip, l2: 'broadcast', color: null } : { l1: ip, l2: this._nodeName(d, ip) || 'unicast', color: null });
        const recCell = (cx, cy, list, dim) => {
            if (!list.length) { this._text(ctx, '— no node port', cx + 6, cy + rowH / 2, { font: GS.FONTS.SMALL, color: C.HINT, maxW: col.rec.w - 10 }); return; }
            this._dot(ctx, cx + 10, cy + rowH / 2 - 8, dim ? C.OFF : list.every(r => r.online) ? C.GOOD : C.WARN, 4);
            this._text(ctx, HCWNetworkField.plural(list.length, 'port'), cx + 20, cy + rowH / 2 - 8, { font: GS.FONTS.SMALL_BOLD, color: dim ? C.OFF : C.VALUE });
            this._text(ctx, list.map(r => r.text).join(', '), cx + 6, cy + rowH / 2 + 9, { font: GS.FONTS.SMALL, color: C.HINT, maxW: col.rec.w - 10 });
        };

        routes.forEach(r => {
            const active = on && r.enabled !== false;
            const ref = { proto, id: r.id };
            ctx.fillStyle = C.ROW_EVEN;
            this._rr(ctx, tx, ry, tw, rowH, 6); ctx.fill();
            this._switch(ctx, 'content', tx + 6, ry + (rowH - 30) / 2, r.enabled !== false, { intent: 'route-toggle', data: ref });
            const last = r.from + r.count - 1;
            this._cell(ctx, col.patch.x, ry + 4, col.patch.w, rowH - 8, r.count > 1 ? `${r.from} – ${last}` : `${r.from}`, HCWNetworkField.plural(r.count, 'universe'), { intent: 'route-range', data: ref, dim: !active });
            this._text(ctx, '→', col.out.x - arrowW / 2, ry + rowH / 2, { font: GS.FONTS.HEADER, color: active ? C.NAV_ACCENT : C.OFF, align: 'center' });
            this._cell(ctx, col.out.x, ry + 4, col.out.w, rowH - 8, r.count > 1 ? `${A(r.start)} … ${A(r.start + r.count - 1)}` : A(r.start),
                proto === 'sacn' ? 'sACN universe' : `port-address ${r.start}${r.count > 1 ? '–' + (r.start + r.count - 1) : ''}`, { intent: 'route-target', data: ref, dim: !active });
            const dst = destOf(r.mode, r.ip);
            this._cell(ctx, col.dest.x, ry + 4, col.dest.w, rowH - 8, dst.l1, dst.l2, { intent: 'route-dest', data: ref, dim: !active, color: dst.color });
            recCell(col.rec.x, ry, this._ruleReceivers(d, proto, r.id), !active);
            this._button(ctx, 'content', tx + tw - chevW - delW + 2, ry + 9, delW - 6, rowH - 18, '✕', { intent: 'route-delete', data: ref, kind: 'danger' });
            const t = this._target('content', tx + tw - chevW, ry, chevW, rowH, { key: `route|${r.id}`, local: () => this.setPage(`${proto}-route`, r.id) });
            this._text(ctx, '›', tx + tw - chevW / 2, ry + rowH / 2, { font: GS.FONTS.HEADER, color: this._pressed(t.id) ? C.VALUE : C.HINT, align: 'center' });
            ry += rowH + gap;
        });

        // default row — every universe no active route covers
        const defOn = settings.unrouted !== false;
        const active = on && defOn;
        const start = proto === 'sacn' ? (Number(settings.universeStart) || 1) : (Number(settings.universeStart) || 0);
        ctx.fillStyle = C.ROW_ODD;
        this._rr(ctx, tx, ry, tw, rowH, 6); ctx.fill();
        this._switch(ctx, 'content', tx + 6, ry + (rowH - 30) / 2, defOn, { intent: 'default-toggle', data: { proto } });
        this._cell(ctx, col.patch.x, ry + 4, col.patch.w, rowH - 8, routes.length ? 'all others' : 'all', 'default', { mono: false, dim: !active });
        this._text(ctx, '→', col.out.x - arrowW / 2, ry + rowH / 2, { font: GS.FONTS.HEADER, color: active ? C.NAV_ACCENT : C.OFF, align: 'center' });
        this._cell(ctx, col.out.x, ry + 4, col.out.w, rowH - 8, `from ${A(start)}`, `patch 1 → ${A(start)}, 2 → ${A(start + 1)} …`,
            { intent: `${proto}-edit`, data: { key: 'universeStart' }, dim: !active });
        const dst = destOf(settings.mode, settings.ip);
        this._cell(ctx, col.dest.x, ry + 4, col.dest.w, rowH - 8, dst.l1, dst.l2, { intent: 'route-dest', data: { proto, id: null }, dim: !active, color: dst.color });
        if (defOn) recCell(col.rec.x, ry, this._ruleReceivers(d, proto, null), !active);
        else this._text(ctx, 'off', col.rec.x + 6, ry + rowH / 2, { font: GS.FONTS.SMALL, color: C.HINT, maxW: col.rec.w + chevW + delW });
        return y + h + 12;
    }

    _nodeName(d, ip) {
        const n = (d.nodes || []).find(o => o.ip === ip);
        return n ? (n.longName || 'node') : null;
    }

    /** Art-Net / sACN pages: the routes are edited on the Routing page — show what there is and a way there. */
    _routesSummary(ctx, x, y, w, d, proto) {
        const C = GS.FIELDS.PANEL;
        const settings = (proto === 'sacn' ? d.sacn : d.artnet) || {};
        const routes = settings.routes || [];
        const lines = routes.slice(0, 4);
        const h = 32 + Math.max(1, lines.length) * 22 + (routes.length > 4 ? 20 : 0) + 48;
        let by = this._card(ctx, x, y, w, h, 'Routes');
        if (!routes.length) this._text(ctx, 'No routes', x + 16, by + 10, { font: GS.FONTS.SMALL, color: C.HINT, maxW: w - 32 });
        lines.forEach((r, k) => {
            const on = r.enabled !== false;
            this._dot(ctx, x + 22, by + k * 22 + 10, on ? C.GOOD : C.OFF, 4);
            this._text(ctx, HCWNetworkField.routeText(proto, r), x + 34, by + k * 22 + 10, { font: GS.FIELDS.PANEL.MONO, color: on ? C.VALUE : C.OFF, maxW: w * 0.5 });
            this._text(ctx, this._destText(proto, r.mode, r.ip, d), x + 34 + w * 0.5, by + k * 22 + 10, { font: GS.FONTS.SMALL, color: on ? C.LABEL : C.OFF, maxW: w * 0.5 - 50 });
        });
        if (routes.length > 4) this._text(ctx, `… ${routes.length - 4} more`, x + 34, by + 4 * 22 + 10, { font: GS.FONTS.SMALL, color: C.HINT });
        this._button(ctx, 'content', x + 14, y + h - 44, 200, 32, 'Edit in Routing ›', { key: `goto-routing-${proto}`, local: () => this.setPage('universes') });
        this._button(ctx, 'content', x + 222, y + h - 44, 150, 32, '+ Add route', { intent: 'route-add', data: { proto }, kind: 'primary' });
        return y + h + 12;
    }

    _resultCard(ctx, x, y, w, d) {
        const C = GS.FIELDS.PANEL;
        const a = d.artnet || {}, s = d.sacn || {};

        const list = d.universes || [];
        const cols = [
            { title: 'Patch', w: 0.08 }, { title: 'Fixtures', w: 0.1 }, { title: 'Art-Net', w: 0.22 },
            { title: 'sACN', w: 0.17 }, { title: 'Received by', w: 0.43 }
        ];
        const rowH = 44;
        const h = 32 + 26 + Math.max(1, list.length) * rowH + 10;
        const by = this._card(ctx, x, y, w, h, 'Universes');
        const tx = x + 12, tw = w - 24;
        let cx = tx;
        cols.forEach(c => { c.x = cx; c.px = c.w * tw; cx += c.px; this._text(ctx, c.title, c.x + 6, by + 10, { font: GS.FONTS.TINY_BOLD, color: C.CARD_TITLE }); });

        if (!list.length) this._text(ctx, 'Nothing patched yet.', tx + 6, by + 26 + rowH / 2, { font: GS.FONTS.SMALL, color: C.HINT });
        const shortIp = (ip) => OutputRouting.isBroadcast(ip) ? 'bcast' : ip;

        list.forEach((row, k) => {
            const ry = by + 26 + k * rowH;
            const t = this._target('content', tx, ry, tw, rowH - 2, { intent: 'universe-monitor', data: { u: row.u } });
            ctx.fillStyle = this._pressed(t.id) ? C.VALUE_BOX_PRESSED : k % 2 ? C.ROW_ODD : C.ROW_EVEN;
            ctx.fillRect(tx, ry, tw, rowH - 2);
            const mid = ry + rowH / 2 - 1;
            this._text(ctx, String(row.u), cols[0].x + 8, mid, { font: GS.FONTS.HEADER });
            this._text(ctx, `${row.fixtures}`, cols[1].x + 8, mid - 8, { font: GS.FONTS.LABEL });
            this._text(ctx, `${row.active} ch > 0`, cols[1].x + 8, mid + 9, { font: GS.FONTS.SMALL, color: C.HINT, maxW: cols[1].px - 10 });

            const cell = (col, enabled, dests, addr, where) => {
                if (!enabled) { this._text(ctx, 'off', col.x + 8, mid, { font: GS.FONTS.SMALL, color: C.OFF }); return; }
                if (!dests.length) { this._text(ctx, 'not sent', col.x + 8, mid, { font: GS.FONTS.SMALL_BOLD, color: C.WARN }); return; }
                const routed = dests.some(dd => dd.route);
                this._text(ctx, dests.map(addr).filter((v, i, arr) => arr.indexOf(v) === i).join(' + '), col.x + 8, mid - 8,
                    { font: GS.FIELDS.PANEL.MONO, maxW: col.px - 12 });
                this._text(ctx, (routed ? 'route → ' : '') + dests.map(where).join(', '), col.x + 8, mid + 9,
                    { font: GS.FONTS.SMALL, color: routed ? C.GOOD : C.HINT, maxW: col.px - 12 });
            };
            cell(cols[2], a.enabled, OutputRouting.artnetDestinations(row.u, a), dd => HCWNetworkField.netSubUni(dd.portAddress), dd => shortIp(dd.ip));
            cell(cols[3], s.enabled, OutputRouting.sacnDestinations(row.u, s), dd => `U ${dd.universe}`, dd => dd.multicast ? 'multicast' : dd.ip);

            const receivers = [];
            (d.nodes || []).forEach(n => n.ports.forEach((p, pi) => {
                const r = HCWNetworkField.portReceives(p, n.ip, a, s, this._patchedSet());
                if (r.universes.includes(row.u)) receivers.push({ text: `${n.ip} · ${p.shortName || 'Port ' + (pi + 1)}`, ok: r.state === 'good' && n.online });
            }));
            if (!receivers.length) {
                this._text(ctx, '— no node port', cols[4].x + 8, mid, { font: GS.FONTS.SMALL, color: C.HINT });
            } else {
                receivers.slice(0, 2).forEach((r, i) => {
                    const ly = receivers.length === 1 ? mid : mid - 8 + i * 17;
                    this._dot(ctx, cols[4].x + 12, ly, r.ok ? C.GOOD : C.WARN, 4);
                    this._text(ctx, r.text + (i === 1 && receivers.length > 2 ? `  +${receivers.length - 2}` : ''), cols[4].x + 22, ly,
                        { font: GS.FONTS.SMALL_BOLD, color: C.VALUE, maxW: cols[4].px - 40 });
                });
            }
            this._text(ctx, '›', tx + tw - 10, mid, { font: GS.FONTS.HEADER, color: C.HINT, align: 'right' });
        });
        return y + h + 12;
    }

    _pageNodes(ctx, x, y, w, d) {
        const C = GS.FIELDS.PANEL;
        y = this._pageTitle(ctx, x, y, w, 'Art-Net Nodes', 'Found with ArtPoll every 3 seconds. Tap a node to set it up.');

        // discovery
        const sp = d.sourcePort;
        const rows = [
            ['This computer', (d.interfaces || []).join(',  ') || '–', null],
            ['Listening on', d.nodesError ? d.nodesError : sp === 6454 ? 'UDP 6454' : `⚠ UDP ${sp || '–'} — another program holds 6454, nodes cannot answer`, d.nodesError || sp !== 6454 ? C.ERROR : null]
        ];
        let h = 32 + rows.length * 28 + 8;
        const by = this._card(ctx, x, y, w, h, 'Discovery');
        rows.forEach((r, k) => this._infoRow(ctx, x + 16, by + k * 28, w - 32, r[0], r[1], r[2]));
        y += h + 12;

        const nodes = d.nodes || [];
        if (!nodes.length) {
            h = 80;
            this._card(ctx, x, y, w, h);
            this._text(ctx, 'No nodes found', x + 16, y + 40, { font: GS.FONTS.HEADER, color: C.LABEL });
            return y + h + 12;
        }

        const a = d.artnet || {}, s = d.sacn || {};
        nodes.forEach(n => {
            const ch = 64 + n.ports.length * 22 + 10;
            const t = this._target('content', x, y, w, ch, { key: `open|${n.id}`, local: () => this.setPage('node', n.id) });
            ctx.fillStyle = this._pressed(t.id) ? C.NAV_ITEM_PRESSED : C.CARD_BG;
            ctx.fillRect(x, y, w, ch);
            this._dot(ctx, x + 20, y + 24, n.online ? C.GOOD : C.ERROR, 6);
            this._text(ctx, n.longName || 'Node', x + 36, y + 24, { font: GS.FONTS.HEADER, maxW: w * 0.55 });
            this._text(ctx, n.ip, x + 36, y + 44, { font: GS.FONTS.SMALL, color: C.HINT, maxW: w - 60 });
            if (!n.online) this._pill(ctx, x + w - 34, y + 24, 'OFFLINE', C.ERROR, 'right');
            else if (n.indicator === 'locate') this._pill(ctx, x + w - 34, y + 24, 'LOCATE', C.WARN, 'right');
            this._text(ctx, '›', x + w - 14, y + ch / 2, { font: GS.FONTS.HEADER, color: C.HINT, align: 'right' });
            n.ports.forEach((p, k) => {
                const py = y + 64 + k * 22 + 4;
                const r = HCWNetworkField.portReceives(p, n.ip, a, s, this._patchedSet());
                const color = r.state === 'good' ? C.GOOD : r.state === 'none' ? C.ERROR : C.HINT;
                this._text(ctx, `${p.shortName || 'Port ' + (k + 1)}`, x + 36, py, { font: GS.FONTS.SMALL_BOLD, color: C.LABEL, maxW: 120 });
                this._text(ctx, HCWNetworkField.netSubUni(HCWNetworkField.portAddress(p)) + (p.output?.sacn ? ' sACN' : ''), x + 164, py, { font: GS.FIELDS.PANEL.MONO });
                this._text(ctx, r.text, x + 260, py, { font: GS.FONTS.SMALL, color, maxW: w - 300 });
            });
            y += ch + 10;
        });
        return y;
    }

    _pageNode(ctx, x, y, w, d, n) {
        const C = GS.FIELDS.PANEL;
        const R = HCWNetworkField.ROW_H;
        const a = d.artnet || {}, s = d.sacn || {};
        const caps = n.caps || {};
        const ref = { nodeId: n.id };

        // header
        let h = 116;
        this._card(ctx, x, y, w, h);
        this._dot(ctx, x + 22, y + 26, n.online ? C.GOOD : C.ERROR, 7);
        this._text(ctx, n.longName || 'Node', x + 40, y + 26, { font: GS.FONTS.HEADER, maxW: w - 200 });
        this._text(ctx, `${n.ip}  ·  ${n.mac}`, x + 40, y + 50, { font: GS.FONTS.SMALL, color: C.HINT, maxW: w - 60 });
        let px = x + w - 16;
        if (!n.online) px -= this._pill(ctx, px, y + 26, `OFFLINE ${Math.round(n.seenAgo / 1000)} s`, C.ERROR, 'right') + 6;
        else px -= this._pill(ctx, px, y + 26, 'ONLINE', C.GOOD, 'right') + 6;
        if (n.indicator === 'locate') this._pill(ctx, px, y + 26, 'LOCATE', C.WARN, 'right');
        if (n.report) this._text(ctx, n.report, x + 40, y + 68, { font: GS.FONTS.SMALL, color: C.LABEL, maxW: w - 60 });

        const btnY = y + h - 44, btnH = 32;
        const buttons = [
            { label: n.indicator === 'locate' ? 'Locate: ON' : 'Locate', intent: 'node-locate', active: n.indicator === 'locate' },
            { label: '✎ Rename', intent: 'node-rename' },
            caps.webConfig ? { label: 'Web config ↗', intent: 'node-web' } : null,
            a.ip === n.ip ? { label: '✓ Art-Net goes here', intent: 'node-target', active: true } : { label: '→ Send Art-Net here', intent: 'node-target', kind: 'primary' }
        ].filter(Boolean);
        const bw = Math.min(170, (w - 32 - (buttons.length - 1) * 8) / buttons.length);
        buttons.forEach((b, k) => this._button(ctx, 'content', x + 16 + k * (bw + 8), btnY, bw, btnH, b.label, { intent: b.intent, data: ref, active: b.active, kind: b.kind }));
        y += h + 12;

        // ports
        const twoCols = w >= 720 && n.ports.length > 1;
        const colW = twoCols ? (w - 12) / 2 : w;
        const portH = (p) => {
            let rows = 1;                                              // protocol / merge rows below
            if (p.canOutput && caps.sacnSwitch) rows++;
            if (caps.directionSwitch) rows++;
            if (p.canOutput && caps.styleSwitch) rows++;
            if (p.canOutput && caps.failsafe) rows++;
            if (p.canOutput && caps.rdmSwitch) rows++;
            return 32 + 64 + 8 + rows * R + 40;
        };
        const heights = n.ports.map(portH);
        for (let k = 0; k < n.ports.length; k += twoCols ? 2 : 1) {
            const rowH = Math.max(heights[k], twoCols && heights[k + 1] ? heights[k + 1] : 0);
            this._portCard(ctx, x, y, colW, rowH, n, n.ports[k], k, a, s, caps);
            if (twoCols && n.ports[k + 1]) this._portCard(ctx, x + colW + 12, y, colW, rowH, n, n.ports[k + 1], k + 1, a, s, caps);
            y += rowH + 12;
        }

        // IP
        const ip = n.ipProg;
        const rows = 3 + (caps.dhcpCapable ? 1 : 0);
        h = 32 + 30 + rows * R + 50;
        let by = this._card(ctx, x, y, w, h, 'IP settings', { text: ip ? `read ${Math.round((Date.now() - ip.at) / 1000)} s ago` : 'node did not answer ArtIpProg', color: ip ? C.HINT : C.WARN });
        this._text(ctx, ip ? `${ip.ip} / ${ip.mask}${ip.gateway ? '  ·  gateway ' + ip.gateway : ''}  ·  ${ip.dhcp ? 'DHCP' : 'static'}` : n.ip,
            x + 16, by + 10, { font: GS.FIELDS.PANEL.MONO, color: C.VALUE, maxW: w - 32 });
        by += 30;
        if (caps.dhcpCapable) {
            this._segRow(ctx, 'content', x + 16, by, w - 32, 'Addressing', [{ label: 'Static IP', value: false }, { label: 'DHCP', value: true }], ip ? ip.dhcp : !!caps.dhcpActive, 'ip-dhcp', ref);
            by += R;
        }
        this._valueRow(ctx, 'content', x + 16, by, w - 32, 'IP address', ip ? ip.ip : n.ip, { intent: 'ip-edit', data: { ...ref, key: 'ip' } });
        by += R;
        this._valueRow(ctx, 'content', x + 16, by, w - 32, 'Subnet mask', ip ? ip.mask : '–', { intent: 'ip-edit', data: { ...ref, key: 'mask' } });
        by += R;
        this._valueRow(ctx, 'content', x + 16, by, w - 32, 'Gateway', ip && ip.gateway ? ip.gateway : '–', { intent: 'ip-edit', data: { ...ref, key: 'gateway' } });
        by += R + 8;
        this._button(ctx, 'content', x + 16, by, 200, 32, 'Read from node', { intent: 'ip-read', data: ref });
        y += h + 12;
        return y;
    }

    _portCard(ctx, x, y, w, h, n, p, k, a, s, caps) {
        const C = GS.FIELDS.PANEL;
        const R = HCWNetworkField.ROW_H;
        const ref = { nodeId: n.id, k };
        const sacn = p.canOutput && p.output.sacn;
        const input = HCWNetworkField.isInputPort(p);
        let by = this._card(ctx, x, y, w, h, `Port ${k + 1}  ·  ${p.protocol}${input ? ' in' : ' out'}`);
        this._button(ctx, 'content', x + w - 120, y + 2, 118, 22, `✎ ${p.shortName || 'Name'}`, { intent: 'port-rename', data: ref, font: GS.FONTS.SMALL_BOLD });

        // universe — big, tappable
        const pa = HCWNetworkField.portAddress(p);
        const r = HCWNetworkField.portReceives(p, n.ip, a, s, this._patchedSet());
        const t = this._target('content', x + 16, by, w - 32, 60, { intent: 'port-addr', data: ref });
        this._rr(ctx, x + 16, by, w - 32, 60, 8);
        ctx.fillStyle = this._pressed(t.id) ? C.VALUE_BOX_PRESSED : C.VALUE_BOX_BG;
        ctx.fill();
        ctx.strokeStyle = C.VALUE_BOX_BORDER;
        ctx.stroke();
        this._text(ctx, HCWNetworkField.netSubUni(pa), x + 30, by + 24, { font: GS.FONTS.MONO_DISPLAY });
        ctx.font = GS.FONTS.MONO_DISPLAY;
        const uw = ctx.measureText(HCWNetworkField.netSubUni(pa)).width;
        this._text(ctx, `${sacn ? 'sACN universe' : 'port-address'} ${pa}`, x + 40 + uw, by + 24, { font: GS.FONTS.SMALL, color: C.HINT, maxW: w - uw - 90 });
        const rc = r.state === 'good' ? C.GOOD : r.state === 'none' ? C.ERROR : C.HINT;
        this._text(ctx, (r.state === 'good' ? '● ' : '') + r.text, x + 30, by + 46, { font: GS.FONTS.SMALL_BOLD, color: rc, maxW: w - 80 });
        this._text(ctx, '✎', x + w - 30, by + 30, { font: GS.FONTS.HEADER, color: C.HINT, align: 'right' });
        by += 64 + 8;

        const inner = w - 32;
        const seg = (label, options, current, command) => {
            this._segRow(ctx, 'content', x + 16, by, inner, label, options, current, 'port-cmd', { ...ref, command });
            by += R;
        };
        if (p.canOutput && caps.sacnSwitch) seg('Protocol', [{ label: 'Art-Net', value: 'artnet' }, { label: 'sACN', value: 'sacn' }], sacn ? 'sacn' : 'artnet');
        if (p.canOutput) seg('Merge', [{ label: 'HTP', value: 'mergeHtp' }, { label: 'LTP', value: 'mergeLtp' }], p.output.ltp ? 'mergeLtp' : 'mergeHtp');
        if (caps.directionSwitch) seg('Direction', [{ label: 'Output', value: 'directionOutput' }, { label: 'Input', value: 'directionInput' }], input ? 'directionInput' : 'directionOutput');
        if (p.canOutput && caps.styleSwitch) seg('DMX output', [{ label: 'Delta', value: 'styleDelta' }, { label: 'Constant', value: 'styleConstant' }], p.output.continuous ? 'styleConstant' : 'styleDelta');
        if (p.canOutput && caps.failsafe) seg('Fail-safe', [
            { label: 'Hold', value: 'failHold' }, { label: 'Zero', value: 'failZero' }, { label: 'Full', value: 'failFull' }, { label: 'Scene', value: 'failScene' }
        ], { hold: 'failHold', zero: 'failZero', full: 'failFull', scene: 'failScene' }[p.failsafe] || 'failHold');
        if (p.canOutput && caps.rdmSwitch) seg('RDM', [{ label: 'Off', value: 'rdmDisable' }, { label: 'On', value: 'rdmEnable' }], p.output.rdmDisabled ? 'rdmDisable' : 'rdmEnable');

        // status line
        const sy = y + h - 22;
        const flags = input
            ? [['DMX in', p.input.data, C.GOOD], ['Errors', p.input.errors, C.ERROR], ['Disabled', p.input.disabled, C.WARN]]
            : [['Data', p.output.data, C.GOOD], ['Merging', p.output.merging, C.WARN], ['Short', p.output.shortCircuit, C.ERROR]];
        let fx = x + 18;
        flags.forEach(([label, on, color]) => {
            this._dot(ctx, fx + 4, sy, on ? color : C.OFF, 5);
            this._text(ctx, label, fx + 14, sy, { font: GS.FONTS.SMALL_BOLD, color: on ? C.VALUE : C.HINT });
            ctx.font = GS.FONTS.SMALL_BOLD;
            fx += 24 + ctx.measureText(label).width + 10;
        });
        if (p.canOutput && p.output.merging) this._button(ctx, 'content', x + w - 140, sy - 13, 124, 26, 'Cancel merge', { intent: 'port-cmd', data: { ...ref, command: 'cancelMerge', value: 'cancelMerge' }, font: GS.FONTS.SMALL_BOLD, kind: 'danger' });
        else if (r.state === 'none') this._button(ctx, 'content', x + w - 190, sy - 13, 174, 26, '+ Send a universe here', { intent: 'port-route', data: ref, font: GS.FONTS.SMALL_BOLD, kind: 'primary' });
    }
}

globalThis.HCWNetworkField = HCWNetworkField;
