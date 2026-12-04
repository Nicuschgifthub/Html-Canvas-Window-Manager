/**
 * FGMNetwork — controller of the Output & Network window (HCWNetworkField).
 *
 * Opens the field as a full-screen modal, feeds it with the output settings,
 * the server's output status and the Art-Net nodes (ConsoleLink.ArtNetNodes,
 * server/artnet-nodes.js, read once a second while open), and runs what the
 * field reports: setting changes go to the server (DMXOutput.updateSettings /
 * updateSacnSettings), node changes as ArtAddress / ArtIpProg.
 *
 *   FGMNetwork.open('artnet' | 'sacn' | 'universes' | 'nodes')
 */
class FGMNetwork {

    static get MODAL() { return { ID: 1015, LOCATION_ID: '0.015' }; }
    static get CLOSE_EVENT() { return 'ACTION_NETWORK_CLOSE'; }
    static get NODES_MS() { return 1000; }

    static _nodes = { nodes: [], interfaces: [], sourcePort: null, error: null };
    static _rates = { at: 0, art: 0, sacn: 0, artRate: 0, sacnRate: 0 };

    static _field() {
        const win = HCWDB.getWindowById(this.MODAL.ID);
        return win ? { win, field: win.getContextField() } : null;
    }

    static async open(page = 'artnet') {
        const existing = this._field();
        if (existing) { existing.field.setPage(page); FGMModal.showOnly(existing.win); return; }

        const field = new HCWNetworkField('Output & Network').setLocationId(this.MODAL.LOCATION_ID);
        field.modal = true;
        field.page = page;

        const { x, y, sx, sy } = FGMModal._focusRect();
        const win = new HCWWindow()
            .setTouchZoneColor(GLOBAL_STYLES.FIELDS_GLOBAL.TEMP_TOUCH_ZONE_COLOR)
            .setPosition(x, y)
            .setSize(sx, sy)
            .setContextField(field)
            .setPageId(GLOBAL_CORE.DEFS.PAGES.EMPTY)
            .setId(this.MODAL.ID);

        FGMShowHandler.setPageEmpty();
        HCWDB.addWindows([win]);
        win.setHidden(false);

        // live data: output status (DMXOutput events, max 4/s) + node list (1/s)
        let alive = true;
        let last = 0;
        const push = () => { if (alive) field.setData(this._collect()); };
        const unsubscribe = DMXOutput.on(() => {
            const now = performance.now();
            if (now - last < 250) return;
            last = now;
            push();
        });
        const loadNodes = async () => {
            await this._loadNodes();
            push();
        };
        const timer = setInterval(loadNodes, this.NODES_MS);
        push();
        loadNodes();

        try {
            while (true) {
                const { GlobalActionType } = await GlobalInterrupter.waitForSome(
                    GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED,
                    this.CLOSE_EVENT
                );
                if (GlobalActionType === GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED) {
                    if (field._sub) continue;                  // keyboard / monitor open
                    if (field.cancelDialog()) continue;        // tap outside a dialog = Cancel
                }
                break;
            }
        } finally {
            alive = false;
            clearInterval(timer);
            unsubscribe();
            field.cancelDialog();
            FGMModal.close(win);
        }
    }

    static async _loadNodes() {
        try {
            const r = await ConsoleLink.ArtNetNodes.list();
            this._nodes = { ...r, error: null };
        } catch (e) {
            this._nodes = { ...this._nodes, error: e.message };
        }
    }

    static _collect() {
        const st = DMXOutput.status || {};
        const art = DMXOutput.stats, sac = DMXOutput.sacnStats;

        // packets per second from the counters
        const now = performance.now();
        const r = this._rates;
        if (now - r.at >= 900) {
            const dt = r.at ? (now - r.at) / 1000 : 0;
            if (dt) {
                r.artRate = Math.max(0, (art.packets - r.art) / dt);
                r.sacnRate = Math.max(0, (sac.packets - r.sacn) / dt);
            }
            r.at = now; r.art = art.packets; r.sacn = sac.packets;
        }

        // universes: patched ones + whatever the server outputs
        const count = new Map();
        PatchManager.getAllFixtures().forEach(f => {
            const u = Number(f.universe);
            if (u >= 1) count.set(u, (count.get(u) || 0) + 1);
        });
        DMXOutput.universes.forEach((_, u) => { if (!count.has(u)) count.set(u, 0); });
        const universes = [...count.entries()].sort((a, b) => a[0] - b[0]).map(([u, fixtures]) => ({
            u, fixtures, active: DMXOutput.getUniverse(u).filter(v => v > 0).length
        }));

        return {
            connected: DMXOutput.connected,
            artnet: { ...DMXOutput.getSettings() },
            sacn: { ...DMXOutput.getSacnSettings() },
            status: st,
            artStats: { ...art, rate: r.artRate },
            sacnStats: { ...sac, rate: r.sacnRate },
            sourcePort: (st.artnet && st.artnet.sourcePort) || this._nodes.sourcePort,
            universes,
            nodes: this._nodes.nodes || [],
            interfaces: this._nodes.interfaces || [],
            nodesError: this._nodes.error
        };
    }

    // ── sub dialogs (keyboard, DMX monitor) ──────────────────────────────

    static async _sub(field, fn) {
        field._sub = true;
        try {
            return await fn();
        } finally {
            setTimeout(() => { field._sub = false; }, 0);
            const open = this._field();
            if (open) FGMModal.showOnly(open.win);
        }
    }

    static _input(field, opts) {
        return this._sub(field, () => FGMModal.input(opts));
    }

    static _verifyIp(val) {
        const s = String(val).trim();
        return /^(\d{1,3}\.){3}\d{1,3}$/.test(s) && s.split('.').every(x => Number(x) <= 255)
            ? { valid: true, infoText: '' } : { valid: false, infoText: 'IPv4 address, e.g. 192.168.2.200' };
    }

    static _verifyText(max) {
        return (v) => String(v).trim() && String(v).length <= max ? { valid: true, infoText: '' } : { valid: false, infoText: `1 – ${max} characters` };
    }

    // ── what the field reports ───────────────────────────────────────────

    static async handle(field, intent, data = {}) {
        try {
            await this._handle(field, intent, data);
        } catch (e) {
            console.error(`Network ${intent}:`, e);
            field.flash(`⚠ ${e.message || e}`);
        }
        field.setData(this._collect());
    }

    static async _handle(field, intent, data) {
        const nodes = ConsoleLink.ArtNetNodes;
        const node = data.nodeId ? (this._nodes.nodes || []).find(n => n.id === data.nodeId) : null;
        const port = node && data.k !== undefined ? node.ports[data.k] : null;
        const afterNodeChange = () => setTimeout(async () => { await this._loadNodes(); field.setData(this._collect()); }, 400);

        switch (intent) {
            case 'close':
                GlobalInterrupter.resolveEvent(this.CLOSE_EVENT, {});
                return;
            case 'page':
                if (data.page === 'node' && node) nodes.ipQuery(node.ip).catch(() => { });
                return;
            case 'poll':
                await nodes.poll();
                field.flash('ArtPoll sent', 1500);
                afterNodeChange();
                return;

            // ── Art-Net ──
            case 'artnet-toggle':
                await DMXOutput.updateSettings({ enabled: !DMXOutput.getSettings().enabled });
                return;
            case 'artnet-set':
                await DMXOutput.updateSettings(data.changes || {});
                return;
            case 'artnet-rate':
                await DMXOutput.updateSettings({ rate: Number(data.value) });
                return;
            case 'artnet-edit': {
                const a = DMXOutput.getSettings();
                const ed = {
                    ip: { label: 'Art-Net target IP (x.x.x.255 = broadcast)', verify: (v) => this._verifyIp(v), to: (v) => String(v).trim() },
                    port: { label: 'UDP port (standard 6454)', verify: FGMModal.verifyInt(1, 65535), to: Number },
                    universeStart: {
                        label: 'Patch universe 1 = port-address (0 – 32767 or Net:Sub:Uni)',
                        verify: (v) => HCWNetworkField.parsePortAddress(v) !== null ? { valid: true, infoText: '' } : { valid: false, infoText: '0 – 32767 or 0:0:1' },
                        to: (v) => HCWNetworkField.parsePortAddress(v)
                    }
                }[data.key];
                if (!ed) return;
                const v = await this._input(field, { label: ed.label, initial: a[data.key], verify: ed.verify });
                if (v !== null) await DMXOutput.updateSettings({ [data.key]: ed.to(v) });
                return;
            }

            // ── sACN ──
            case 'sacn-toggle':
                await DMXOutput.updateSacnSettings({ enabled: !DMXOutput.getSacnSettings().enabled });
                return;
            case 'sacn-set':
                await DMXOutput.updateSacnSettings(data.changes || {});
                return;
            case 'sacn-set-mode':
                await DMXOutput.updateSacnSettings({ mode: data.value });
                return;
            case 'sacn-set-priority':
                await DMXOutput.updateSacnSettings({ priority: Number(data.value) });
                return;
            case 'sacn-edit': {
                const s = DMXOutput.getSacnSettings();
                const ed = {
                    ip: { label: 'sACN unicast target IP', verify: (v) => this._verifyIp(v), to: (v) => String(v).trim() },
                    universeStart: { label: 'sACN universe of patch universe 1 (1 – 63999)', verify: FGMModal.verifyInt(1, 63999), to: Number },
                    priority: { label: 'Priority (0 – 200, default 100)', verify: FGMModal.verifyInt(0, 200), to: Number },
                    sourceName: { label: 'Source name (shown on receivers)', verify: this._verifyText(63), to: (v) => String(v).trim() }
                }[data.key];
                if (!ed) return;
                const v = await this._input(field, { label: ed.label, initial: s[data.key], verify: ed.verify });
                if (v !== null) await DMXOutput.updateSacnSettings({ [data.key]: ed.to(v) });
                return;
            }

            case 'artnet-unrouted':
                await DMXOutput.updateSettings({ unrouted: data.value === true || data.value === 'true' });
                return;
            case 'sacn-unrouted':
                await DMXOutput.updateSacnSettings({ unrouted: data.value === true || data.value === 'true' });
                return;

            // ── routes ──
            case 'route-add': {
                const s = this._settings(data.proto);
                const covered = (u) => (s.routes || []).some(r => u >= r.from && u < r.from + r.count);
                const patched = this._collect().universes.map(r => r.u);
                const from = patched.find(u => !covered(u)) || ((s.routes || []).reduce((m, r) => Math.max(m, r.from + r.count), 0) || 1);
                const defStart = data.proto === 'sacn' ? (Number(s.universeStart) || 1) : (Number(s.universeStart) || 0);
                const route = data.proto === 'sacn'
                    ? { id: this._newId(), enabled: true, from, count: 1, start: defStart + from - 1, mode: 'multicast', ip: '' }
                    : { id: this._newId(), enabled: true, from, count: 1, start: defStart + from - 1, ip: s.ip || '255.255.255.255' };
                await this._saveRoutes(data.proto, [...(s.routes || []), route]);
                if (field.page !== 'universes') field.setPage(`${data.proto}-route`, route.id);
                else field.flash(`Route added: patch ${from} — tap its cells to set universes and destination`);
                return;
            }
            case 'route-toggle':
                await this._updateRoute(data.proto, data.id, (r) => ({ enabled: r.enabled === false }));
                return;
            case 'route-set':
                await this._updateRoute(data.proto, data.id, () => data.changes || {});
                return;
            case 'route-set-mode':
                await this._updateRoute(data.proto, data.id, () => ({ mode: data.value }));
                return;
            case 'route-edit': {
                const r = (this._settings(data.proto).routes || []).find(o => o.id === data.id);
                if (!r) return;
                const sacn = data.proto === 'sacn';
                const ed = {
                    from: { label: 'First patch universe of this route', verify: FGMModal.verifyInt(1, 32768), to: Number, initial: r.from },
                    count: { label: 'Number of universes (patch universes in a row)', verify: FGMModal.verifyInt(1, 512), to: Number, initial: r.count },
                    start: sacn
                        ? { label: `sACN universe of patch universe ${r.from}`, verify: FGMModal.verifyInt(1, 63999), to: Number, initial: r.start }
                        : {
                            label: `Art-Net universe of patch universe ${r.from} (Net:Sub:Uni or port-address)`,
                            verify: (v) => HCWNetworkField.parsePortAddress(v) !== null ? { valid: true, infoText: '' } : { valid: false, infoText: '0:0:1 or 0 – 32767' },
                            to: (v) => HCWNetworkField.parsePortAddress(v), initial: HCWNetworkField.netSubUni(r.start)
                        },
                    ip: { label: sacn ? 'Unicast target IP' : 'Target IP (x.x.x.255 = broadcast)', verify: (v) => this._verifyIp(v), to: (v) => String(v).trim(), initial: r.ip }
                }[data.key];
                if (!ed) return;
                const v = await this._input(field, { label: ed.label, initial: ed.initial, verify: ed.verify });
                if (v !== null) await this._updateRoute(data.proto, data.id, () => ({ [data.key]: ed.to(v) }));
                return;
            }
            case 'default-toggle': {
                const s = this._settings(data.proto);
                const changes = { unrouted: s.unrouted === false };
                await (data.proto === 'sacn' ? DMXOutput.updateSacnSettings(changes) : DMXOutput.updateSettings(changes));
                return;
            }
            case 'route-range': {
                const r = (this._settings(data.proto).routes || []).find(o => o.id === data.id);
                if (!r) return;
                const v = await this._input(field, {
                    label: 'Patch universes of this route — e.g. 1-5, or 3 for one',
                    initial: r.count > 1 ? `${r.from}-${r.from + r.count - 1}` : String(r.from),
                    verify: (val) => {
                        const rg = HCWNetworkField.parseRange(val);
                        if (!rg || rg.from < 1) return { valid: false, infoText: '1-5 or 3' };
                        if (rg.to - rg.from + 1 > 512) return { valid: false, infoText: 'max 512 universes' };
                        return { valid: true, infoText: '' };
                    }
                });
                if (v === null) return;
                const rg = HCWNetworkField.parseRange(v);
                await this._updateRoute(data.proto, data.id, () => ({ from: rg.from, count: rg.to - rg.from + 1 }));
                return;
            }
            case 'route-target': {
                const r = (this._settings(data.proto).routes || []).find(o => o.id === data.id);
                if (!r) return;
                const sacn = data.proto === 'sacn';
                const fmt = (n) => (sacn ? String(n) : HCWNetworkField.netSubUni(n));
                const kind = sacn ? 'number' : 'artnet';
                const v = await this._input(field, {
                    label: `${sacn ? 'sACN' : 'Art-Net'} universes for patch ${r.count > 1 ? `${r.from}-${r.from + r.count - 1}` : r.from} — the first one, or a range of ${r.count} (e.g. ${fmt(r.start)}${r.count > 1 ? '-' + fmt(r.start + r.count - 1) : ''})`,
                    initial: r.count > 1 ? `${fmt(r.start)}-${fmt(r.start + r.count - 1)}` : fmt(r.start),
                    verify: (val) => {
                        const rg = HCWNetworkField.parseRange(val, kind);
                        if (!rg) return { valid: false, infoText: sacn ? '5 or 5-9' : '5, 0:0:5 or 0:0:5-0:0:9' };
                        const n = rg.to - rg.from + 1;
                        if (n !== 1 && n !== r.count) return { valid: false, infoText: `${n} universes — the route has ${r.count}` };
                        const max = sacn ? 63999 : 32767;
                        if ((sacn && rg.from < 1) || rg.from + r.count - 1 > max) return { valid: false, infoText: `${sacn ? 1 : 0} – ${max}` };
                        return { valid: true, infoText: '' };
                    }
                });
                if (v === null) return;
                await this._updateRoute(data.proto, data.id, () => ({ start: HCWNetworkField.parseRange(v, kind).from }));
                return;
            }
            case 'route-dest': {
                const sacn = data.proto === 'sacn';
                const s = this._settings(data.proto);
                const r = data.id ? (s.routes || []).find(o => o.id === data.id) : null;
                const cur = r || s;                                  // null id = the default
                const curKey = sacn ? (cur.mode === 'unicast' ? cur.ip : 'multicast') : cur.ip;
                const options = [];
                if (sacn) options.push({ label: 'Multicast', sub: 'every receiver listening to the universe', value: { mode: 'multicast' } });
                else {
                    options.push({ label: 'Broadcast 255.255.255.255', sub: 'every node on every network', value: { ip: '255.255.255.255' } });
                    (this._nodes.interfaces || []).forEach(i => {
                        const [ip, mask] = i.split('/');
                        const a = ip.split('.').map(Number), m = (mask || '255.255.255.0').split('.').map(Number);
                        const bc = a.map((n, k) => (n & m[k]) | (~m[k] & 255)).join('.');
                        if (!options.some(o => o.value.ip === bc)) options.push({ label: `Broadcast ${bc}`, sub: `every node in ${ip}'s network`, value: { ip: bc } });
                    });
                }
                (this._nodes.nodes || []).forEach(n => options.push({
                    label: `${n.ip}  ·  ${n.longName || 'node'}`, sub: `unicast — only this node${n.online ? '' : ' (offline)'}`,
                    value: sacn ? { mode: 'unicast', ip: n.ip } : { ip: n.ip }
                }));
                options.push({ label: 'Other IP …', sub: 'type an address', value: { other: true } });
                options.forEach(o => { o.active = sacn ? (o.value.mode === 'multicast' ? curKey === 'multicast' : o.value.ip === curKey) : o.value.ip === curKey; });

                let pick = await field.choose({ title: `Destination — ${r ? HCWNetworkField.routeText(data.proto, r) : 'default (all other universes)'}`, options });
                if (!pick) return;
                if (pick.other) {
                    const v = await this._input(field, { label: sacn ? 'sACN unicast IP' : 'Art-Net target IP (x.x.x.255 = broadcast)', initial: cur.ip || '', verify: (val) => this._verifyIp(val) });
                    if (v === null) return;
                    pick = sacn ? { mode: 'unicast', ip: String(v).trim() } : { ip: String(v).trim() };
                }
                if (r) await this._updateRoute(data.proto, data.id, () => pick);
                else await (sacn ? DMXOutput.updateSacnSettings(pick) : DMXOutput.updateSettings(pick));
                return;
            }
            case 'route-delete': {
                const s = this._settings(data.proto);
                const r = (s.routes || []).find(o => o.id === data.id);
                if (!r) return;
                if (!await field.confirm({ title: 'Delete this route?', text: `${HCWNetworkField.routeText(data.proto, r)}\nIts universes use the default again (if "unrouted" is on).`, yes: 'Delete', danger: true })) return;
                await this._saveRoutes(data.proto, s.routes.filter(o => o.id !== data.id));
                if (field.page.endsWith('-route')) field.setPage(data.proto);       // from the Routing table: stay there
                field.flash('Route deleted', 2000);
                return;
            }
            case 'port-route': {
                if (!port) return;
                const proto = port.output && port.output.sacn ? 'sacn' : 'artnet';
                const pa = HCWNetworkField.portAddress(port);
                const patched = this._collect().universes.map(r => r.u);
                const v = await this._input(field, {
                    label: `Which patch universe goes to ${node.longName || node.ip} · ${port.shortName || 'port ' + (data.k + 1)} (${proto === 'sacn' ? 'sACN ' + pa : HCWNetworkField.netSubUni(pa)})?`,
                    initial: patched[0] || 1, verify: FGMModal.verifyInt(1, 32768)
                });
                if (v === null) return;
                const route = proto === 'sacn'
                    ? { id: this._newId(), enabled: true, from: Number(v), count: 1, start: pa, mode: 'unicast', ip: node.ip }
                    : { id: this._newId(), enabled: true, from: Number(v), count: 1, start: pa, ip: node.ip };
                const s = this._settings(proto);
                await this._saveRoutes(proto, [...(s.routes || []), route]);
                const name = proto === 'sacn' ? 'sACN' : 'Art-Net';
                field.flash(s.enabled ? `Route added: patch ${v} → ${node.ip}` : `Route added — but ${name} output is off`);
                return;
            }

            // ── universes ──
            case 'universe-monitor':
                await this._sub(field, () => FGMOutputPanel.monitor(Number(data.u)));
                return;

            // ── node ──
            case 'node-locate':
                if (!node) return;
                await nodes.locate(node.ip, node.indicator !== 'locate');
                afterNodeChange();
                return;
            case 'node-rename': {
                if (!node) return;
                const v = await this._input(field, { label: `Name of node ${node.ip} (max 63)`, initial: node.longName, verify: this._verifyText(63) });
                if (v === null) return;
                await nodes.setNames(node.ip, node.ports[0]?.bindIndex || 0, { longName: String(v).trim() });
                afterNodeChange();
                return;
            }
            case 'node-web':
                if (node) window.open(`http://${node.ip}/`, '_blank');
                return;
            case 'node-target': {
                if (!node) return;
                const a = DMXOutput.getSettings();
                if (a.ip === node.ip) {
                    if (!await field.confirm({ title: 'Back to broadcast?', text: `Art-Net goes to ${node.ip} only. Send it to every node again (255.255.255.255)?`, yes: 'Broadcast' })) return;
                    await DMXOutput.updateSettings({ ip: '255.255.255.255' });
                    return;
                }
                if (!await field.confirm({
                    title: `Send Art-Net to ${node.longName || node.ip}?`,
                    text: `Art-Net is sent as unicast to ${node.ip} only (now: ${a.ip}). Other nodes stop receiving it.${a.enabled ? '' : '\nArt-Net output is switched on.'}`,
                    yes: 'Send here'
                })) return;
                await DMXOutput.updateSettings({ ip: node.ip, enabled: true });
                return;
            }

            // ── ports ──
            case 'port-rename': {
                if (!port) return;
                const v = await this._input(field, {
                    label: `Name of port ${data.k + 1} (max 17)`, initial: port.shortName,
                    verify: (val) => String(val).length <= 17 ? { valid: true, infoText: '' } : { valid: false, infoText: 'Max 17 characters' }
                });
                if (v === null) return;
                await nodes.setNames(node.ip, port.bindIndex, { shortName: String(v).trim() });
                afterNodeChange();
                return;
            }
            case 'port-addr': {
                if (!port) return;
                const a = DMXOutput.getSettings();
                const current = HCWNetworkField.portAddress(port);
                const v = await this._input(field, {
                    label: `Universe of port ${data.k + 1}: Net:Sub:Uni or port-address — our patch universe n = ${HCWNetworkField.netSubUni(Number(a.universeStart) || 0)} + n - 1`,
                    initial: HCWNetworkField.netSubUni(current),
                    verify: (val) => HCWNetworkField.parsePortAddress(val) !== null ? { valid: true, infoText: '' } : { valid: false, infoText: '0:0:1 or 0 – 32767' }
                });
                if (v === null) return;
                const pa = HCWNetworkField.parsePortAddress(v);
                const sameBind = node.ports.filter(o => o !== port && o.bindIndex === port.bindIndex);
                if (sameBind.length && (pa >> 4) !== (current >> 4) && !await field.confirm({
                    title: 'Other ports move too',
                    text: `Net and Sub-Net are shared by ${sameBind.length + 1} ports of this node. Changing them to ${HCWNetworkField.netSubUni(pa)} moves the other ${sameBind.length} port(s) as well.`,
                    yes: 'Change'
                })) return;
                await nodes.setPortAddress(node.ip, port.bindIndex, port.index, pa, HCWNetworkField.isInputPort(port));
                afterNodeChange();
                return;
            }
            case 'port-cmd': {
                if (!port) return;
                const command = data.value || data.command;
                if (command === 'directionInput' && !await field.confirm({
                    title: `Make port ${data.k + 1} an input?`,
                    text: 'It stops outputting DMX and sends the DMX it receives to the network instead.',
                    yes: 'Make input', danger: true
                })) return;
                await nodes.command(node.ip, port.bindIndex, command, port.index);
                afterNodeChange();
                return;
            }

            // ── IP ──
            case 'ip-read':
                if (node) await nodes.ipQuery(node.ip);
                afterNodeChange();
                return;
            case 'ip-edit': {
                if (!node) return;
                const ip = node.ipProg || {};
                const labels = { ip: 'IP address', mask: 'Subnet mask', gateway: 'Default gateway' };
                const v = await this._input(field, { label: `${labels[data.key]} of node ${node.ip}`, initial: ip[data.key] || (data.key === 'ip' ? node.ip : ''), verify: (val) => this._verifyIp(val) });
                if (v === null) return;
                const value = String(v).trim();
                const outside = data.key === 'ip' && !this._sameSubnet(value);
                if (!await field.confirm({
                    title: `Set ${labels[data.key].toLowerCase()} to ${value}?`,
                    text: `Node ${node.longName || node.ip} may restart.` + (outside ? `\n⚠ ${value} is not in this computer's network (${(this._nodes.interfaces || []).join(', ')}) — you will not reach the node afterwards.` : ''),
                    yes: 'Program', danger: outside
                })) return;
                await nodes.ipProgram(node.ip, { [data.key]: value });
                field.flash(`Sent — the node may come back as ${data.key === 'ip' ? value : node.ip}`);
                afterNodeChange();
                return;
            }
            case 'ip-dhcp': {
                if (!node) return;
                const dhcp = data.value === true || data.value === 'true';
                const ip = node.ipProg || { ip: node.ip, mask: '255.255.255.0' };
                if (dhcp) {
                    if (!await field.confirm({ title: 'Switch to DHCP?', text: `Node ${node.ip} gets its address from your DHCP server — find it again in the node list.`, yes: 'Use DHCP' })) return;
                    await nodes.ipProgram(node.ip, { dhcp: true });
                } else {
                    if (!await field.confirm({ title: 'Switch to a static IP?', text: `Node keeps ${ip.ip} / ${ip.mask} as its fixed address.`, yes: 'Use static' })) return;
                    await nodes.ipProgram(node.ip, { ip: ip.ip, mask: ip.mask });
                }
                afterNodeChange();
                return;
            }
        }
    }

    // ── routes ───────────────────────────────────────────────────────────

    static _settings(proto) {
        return proto === 'sacn' ? DMXOutput.getSacnSettings() : DMXOutput.getSettings();
    }

    static _newId() {
        return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    }

    static _saveRoutes(proto, routes) {
        return proto === 'sacn' ? DMXOutput.updateSacnSettings({ routes }) : DMXOutput.updateSettings({ routes });
    }

    static _updateRoute(proto, id, fn) {
        const routes = (this._settings(proto).routes || []).map(r => (r.id === id ? { ...r, ...fn(r) } : r));
        return this._saveRoutes(proto, routes);
    }

    /** Is ip inside one of this computer's networks? */
    static _sameSubnet(ip) {
        const toInt = (s) => s.split('.').map(Number).reduce((a, n) => (a * 256 + n) >>> 0, 0);
        return (this._nodes.interfaces || []).some(i => {
            const [addr, mask] = i.split('/');
            const m = toInt(mask || '255.255.255.0');
            return ((toInt(addr) & m) >>> 0) === ((toInt(ip) & m) >>> 0);
        });
    }
}

globalThis.FGMNetwork = FGMNetwork;
