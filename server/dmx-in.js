const os = require('os');

const GONE_MS = 4500;

class DmxIn {
    static get MODES() { return ['highest', 'replace', 'controls']; }

    constructor({ onChange, onControl }) {
        this.onChange = onChange;
        this.onControl = onControl;
        this.enabled = false;
        this.routes = [];
        this.universes = new Map();
    }

    static cleanRoutes(routes) {
        const int = (v, low, high, or) => (Number.isFinite(Number(v)) ? Math.max(low, Math.min(high, Math.round(Number(v)))) : or);
        return (Array.isArray(routes) ? routes : []).slice(0, 64).map(r => ({
            from: int(r.from, 0, 32767, 0), to: int(r.to, 1, 63999, 1), count: int(r.count, 1, 512, 1),
            mode: DmxIn.MODES.includes(r.mode) ? r.mode : 'highest', enabled: r.enabled !== false
        }));
    }

    configure({ enabled, routes }) {
        this.enabled = !!enabled;
        this.routes = DmxIn.cleanRoutes(routes);
        if (!this.enabled) this.universes.clear();
        this.onChange();
    }

    static _own(rinfo, ownPort) {
        return rinfo.port === ownPort && Object.values(os.networkInterfaces()).flat().some(a => a && a.address === rinfo.address);
    }

    receive(packet, rinfo, ownPort) {
        if (!this.enabled || packet.length < 20 || DmxIn._own(rinfo, ownPort)) return;
        const universe = (packet[14] | (packet[15] << 8)) & 0x7fff;
        const length = Math.min(512, packet.readUInt16BE(16), packet.length - 18);
        const before = this.universes.get(universe);
        const now = Date.now();
        if (before && before.ip !== rinfo.address && now - before.at < GONE_MS) { before.other = rinfo.address; return; }
        const data = new Uint8Array(512);
        data.set(packet.subarray(18, 18 + length));
        const same = before && before.data.every((v, i) => v === data[i]);
        this.universes.set(universe, { data, ip: rinfo.address, at: now, packets: (before?.packets || 0) + 1, other: null });
        if (same) return;
        this._routesOf(universe).filter(r => r.mode === 'controls').forEach(() => {
            data.forEach((v, i) => { if (v !== (before ? before.data[i] : 0)) this.onControl(`dmx/${universe}/${i + 1}`, v / 255); });
        });
        this.onChange();
    }

    _routesOf(universe) {
        return this.routes.filter(r => r.enabled && universe >= r.from && universe < r.from + r.count);
    }

    tick(now = Date.now()) {
        let gone = false;
        this.universes.forEach((u, key) => { if (now - u.at > GONE_MS) { this.universes.delete(key); gone = true; } });
        if (gone) this.onChange();
    }

    apply(uni) {
        if (!this.enabled) return;
        this.universes.forEach(({ data }, universe) => this._routesOf(universe).forEach(r => {
            if (r.mode === 'controls') return;
            const out = uni(r.to + universe - r.from);
            if (r.mode === 'replace') out.set(data);
            else data.forEach((v, i) => { if (v > out[i]) out[i] = v; });
        }));
    }

    list() {
        return [...this.universes.entries()].map(([universe, u]) => ({ universe, ip: u.ip, other: u.other, packets: u.packets }));
    }
}

module.exports = DmxIn;
