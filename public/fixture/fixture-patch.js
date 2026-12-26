class FixturePatch {
    constructor({ fid, name, typeKey, type, modeName, universe, address, invertPan = false, invertTilt = false, breakStarts = null, stage = null }) {
        this.fid = fid;
        this.ref = fid;
        this.parent = null;
        this.cellIndex = null;
        this.name = name;
        this.typeKey = typeKey;
        this.type = type;

        this.mode = type.modes.find(m => m.name === modeName) || type.modes[0] || null;
        this.modeName = this.mode ? this.mode.name : 'Unknown';

        this.universe = FixturePatch.isUniverse(universe) ? Number(universe) : 1;
        this.address = FixturePatch.isAddress(address) ? Number(address) : 1;

        this.invertPan = !!invertPan;
        this.invertTilt = !!invertTilt;

        this.breakStarts = FixturePatch._cleanBreaks(breakStarts, this.mode);
        this.stage = stage && typeof stage === 'object' ? { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, ...stage } : null;

        this._buildIndex();
    }

    static get MAX_UNIVERSE() { return 32768; }

    static isUniverse(universe) {
        const n = Number(universe);
        return Number.isInteger(n) && n >= 1 && n <= FixturePatch.MAX_UNIVERSE;
    }

    static isAddress(address) {
        const n = Number(address);
        return Number.isInteger(n) && n >= 1 && n <= 512;
    }

    static _cleanBreaks(starts, mode) {
        const out = {};
        Object.entries(starts || {}).forEach(([b, at]) => {
            const [universe, address] = [Number(at?.universe), Number(at?.address)];
            if (Number(b) > 1 && mode?.breaks[b] && FixturePatch.isUniverse(universe) && FixturePatch.isAddress(address)) out[b] = { universe, address };
        });
        return out;
    }

    get dmxInputs() {
        return Object.keys(this.mode ? this.mode.breaks : {}).map(Number).sort((a, b) => a - b)
            .map(b => ({ dmxBreak: b, size: this.mode.breaks[b], ...this.getBreakStart(b), own: b === 1 || !!this.breakStarts[b] }));
    }

    _buildIndex() {
        const info = FixturePatch._modeInfo(this.type, this.mode);
        this.channels = info.channels;
        this.virtualDimmers = info.dimmers;
        this.masterDimmers = info.masters;
        this._channelByKey = {};
        this._channelByName = {};
        this._byAttribute = FixturePatch._indexAttributes(this.channels);
        const covered = new Set(info.dimmers.filter(d => d.covered).map(d => d.channel));
        if (covered.size) this._byAttribute.Dimmer = this._byAttribute.Dimmer.filter(ch => !covered.has(ch));
        this._cells = null;
        this._shared = null;

        this.channels.forEach(ch => {
            this._channelByKey[ch.key] = ch;
            if (!this._channelByName[ch.name]) this._channelByName[ch.name] = ch;
        });
    }

    static _indexAttributes(channels) {
        const out = {};
        const place = (ch, attribute) => `${ch.geometry}\t${ch.instance}\t${attribute}`;
        const own = new Set(channels.map(ch => place(ch, ch.attribute)));
        channels.forEach(ch => {
            const seen = new Set();
            ch.functions.forEach(fn => {
                if (seen.has(fn.attribute) || (fn.attribute !== ch.attribute && own.has(place(ch, fn.attribute)))) return;
                seen.add(fn.attribute);
                (out[fn.attribute] = out[fn.attribute] || []).push(ch);
            });
        });
        return out;
    }

    static parseRef(ref) {
        const m = /^(\d+)(?:\.(\d+))?$/.exec(String(ref ?? '').trim());
        return m ? { fid: Number(m[1]), cell: m[2] === undefined ? null : Number(m[2]) } : null;
    }

    static cleanRef(ref) {
        const r = FixturePatch.parseRef(ref);
        if (!r) return null;
        return r.cell === null ? r.fid : `${r.fid}.${r.cell}`;
    }

    static fidOf(ref) {
        return FixturePatch.parseRef(ref)?.fid ?? null;
    }

    static fidsOf(refs) {
        return [...new Set((refs || []).map(FixturePatch.fidOf).filter(fid => fid !== null))];
    }

    static renamed(ref, names) {
        const r = FixturePatch.parseRef(ref);
        const next = r ? names.get(r.fid) : undefined;
        if (next === undefined) return ref;
        return next === null || r.cell === null ? next : `${next}.${r.cell}`;
    }

    static renamedRefs(refs, names) {
        return refs.map(ref => FixturePatch.renamed(ref, names)).filter(ref => ref !== null);
    }

    static renamedValues(list, names) {
        return list.filter(v => names.get(v.fid) !== null).map(v => (names.has(v.fid) ? { ...v, fid: names.get(v.fid) } : v));
    }

    static renamedKeys(entries, names) {
        return Object.fromEntries(Object.entries(entries).map(([ref, v]) => [FixturePatch.renamed(ref, names), v]).filter(([ref]) => ref !== null));
    }

    get root() {
        return this.parent || this;
    }

    get cells() {
        if (this.parent) return [];
        if (!this._cells) this._cells = FixturePatch._modeInfo(this.type, this.mode).cells.map((c, i) => this._createCell(c.channels, i + 1));
        return this._cells;
    }

    getCell(index) {
        return this.cells[index - 1] || null;
    }

    get cellLayout() {
        return FixturePatch._modeInfo(this.type, this.mode).layout;
    }

    get sharedChannels() {
        const root = this.root;
        if (!root._shared) {
            const own = new Set(root.cells.flatMap(c => c.channels));
            root._shared = root.channels.filter(ch => !own.has(ch));
        }
        return root._shared;
    }

    _createCell(channels, index) {
        const cell = Object.create(this);
        cell.parent = this;
        cell.cellIndex = index;
        cell.ref = `${this.fid}.${index}`;
        cell.channels = channels;
        cell._byAttribute = FixturePatch._indexAttributes(channels);
        return cell;
    }

    static _modeCache = new WeakMap();

    static _modeInfo(type, mode) {
        if (!mode) return { channels: [], cells: [], dimmers: [], masters: [], layout: null };
        let info = FixturePatch._modeCache.get(mode);
        if (!info) {
            const found = FixturePatch._findCells(type, mode.channels.filter(ch => ch.offsets.length || ch.attribute !== 'Dimmer'));
            info = {
                ...VirtualDimmer.build(type, mode, found),
                layout: found.length ? FixturePatch._layoutCells(type, found.map(c => c.geometry)) : null
            };
            FixturePatch._modeCache.set(mode, info);
        }
        return info;
    }

    static _findCells(type, channels) {
        const byInstance = new Map();
        channels.forEach(ch => {
            if (!ch.instance) return;
            if (!byInstance.has(ch.instance)) byInstance.set(ch.instance, []);
            byInstance.get(ch.instance).push(ch);
        });
        if (byInstance.size) {
            const uses = new Map();
            const part = (ch) => `${ch.templateGeometry}|${ch.attribute}`;
            byInstance.forEach(list => new Set(list.map(part)).forEach(k => uses.set(k, (uses.get(k) || 0) + 1)));
            return [...byInstance]
                .filter(([, list]) => list.some(ch => uses.get(part(ch)) > 1))
                .map(([geometry, list]) => ({ geometry, channels: list }));
        }

        const geometries = new Map();
        channels.forEach(ch => {
            if (!ch.geometry || ch.attribute === 'NoFeature') return;
            if (!geometries.has(ch.attribute)) geometries.set(ch.attribute, new Set());
            geometries.get(ch.attribute).add(ch.geometry);
        });
        const counts = new Map();
        geometries.forEach(set => { if (set.size > 1) counts.set(set.size, (counts.get(set.size) || 0) + 1); });
        if (!counts.size) return [];
        const count = [...counts].sort((a, b) => (b[1] - a[1]) || (b[0] - a[0]))[0][0];

        const cellOf = new Map();
        geometries.forEach(set => {
            if (set.size === count) [...set].forEach((g, i) => { if (!cellOf.has(g)) cellOf.set(g, i); });
        });
        const parentOf = VirtualDimmer.parentsOf(type);
        const cellIndexOf = (geometry) => {
            for (let g = geometry, steps = 0; g && steps < 64; g = parentOf.get(g), steps++) {
                if (cellOf.has(g)) return cellOf.get(g);
            }
            return undefined;
        };

        const out = Array.from({ length: count }, () => ({ geometry: null, channels: [] }));
        channels.forEach(ch => {
            const i = cellIndexOf(ch.geometry);
            if (i === undefined) return;
            out[i].channels.push(ch);
            out[i].geometry = out[i].geometry || ch.geometry;
        });
        return out.every(c => c.channels.length) ? out : [];
    }

    static _layoutCells(type, names) {
        const n = names.length;
        const positions = new Map();
        const visit = (node) => {
            if (node.pos && !positions.has(node.name)) positions.set(node.name, node.pos);
            (node.children || []).forEach(visit);
        };
        (type.geometry || []).forEach(visit);

        const pos = names.map(name => positions.get(name));
        return (pos.every(Boolean) && FixturePatch._layoutFromPositions(pos)) || FixturePatch._defaultLayout(n);
    }

    static _defaultLayout(n) {
        const cols = n <= 12 ? n : Math.ceil(Math.sqrt(n));
        return { cols, rows: Math.ceil(n / cols), items: Array.from({ length: n }, (_, i) => ({ x: i % cols, y: Math.floor(i / cols) })) };
    }

    static _layoutFromPositions(pos) {
        const extent = (axis) => Math.max(...pos.map(p => p[axis])) - Math.min(...pos.map(p => p[axis]));
        const up = extent(2) > extent(1) ? 2 : 1;
        const points = pos.map(p => ({ x: p[0], y: -p[up] }));

        let pitch = Infinity;
        points.forEach((a, i) => points.slice(i + 1).forEach(b => { pitch = Math.min(pitch, Math.hypot(a.x - b.x, a.y - b.y)); }));
        if (!(pitch > 0.001) || !Number.isFinite(pitch)) return null;

        const lines = (key) => {
            const out = [];
            [...points].sort((a, b) => a[key] - b[key]).forEach(p => {
                if (!out.length || p[key] - out[out.length - 1] > pitch * 0.25) out.push(p[key]);
            });
            return out;
        };
        const xs = lines('x'), ys = lines('y');
        if (xs.length * ys.length <= points.length * 1.5) {
            const nearest = (list, v) => list.reduce((best, l, i) => (Math.abs(l - v) < Math.abs(list[best] - v) ? i : best), 0);
            return { cols: xs.length, rows: ys.length, items: points.map(p => ({ x: nearest(xs, p.x), y: nearest(ys, p.y) })) };
        }

        const minX = Math.min(...points.map(p => p.x)), minY = Math.min(...points.map(p => p.y));
        const items = points.map(p => ({ x: (p.x - minX) / pitch, y: (p.y - minY) / pitch }));
        return { cols: Math.max(...items.map(i => i.x)) + 1, rows: Math.max(...items.map(i => i.y)) + 1, items };
    }

    get label() {
        return `${this.ref} ${this.name}`;
    }

    get footprint() {
        return this.mode ? this.mode.footprint : 0;
    }

    static sizeOf(mode) {
        return Math.max(1, Object.values(mode?.breaks || {}).reduce((sum, size) => sum + size, 0));
    }

    get size() {
        return FixturePatch.sizeOf(this.mode);
    }

    get outside() {
        return this.getOccupiedAddresses().filter(a => a.address > 512).length;
    }

    get outsideText() {
        const n = this.outside;
        return n ? `FID ${this.fid} @ ${this.addressString}: ${n} channel${n === 1 ? ' is' : 's are'} above 512 and do${n === 1 ? 'es' : ''} nothing` : null;
    }

    get end() {
        return this.getOccupiedAddresses().reduce((last, a) => (a.universe > last.universe || (a.universe === last.universe && a.address >= last.address)
            ? { universe: a.universe, address: a.address + 1 } : last), { universe: this.universe, address: this.address });
    }

    get typeName() {
        return `${this.type.manufacturer} ${this.type.name}`;
    }

    get addressString() {
        return `${this.universe}.${String(this.address).padStart(3, '0')}`;
    }

    getBreakStart(dmxBreak = 1) {
        let universe = this.universe;
        let address = this.address;
        const breaks = this.mode ? this.mode.breaks : {};
        for (let b = 1; b < dmxBreak; b++) {
            const own = this.breakStarts[b + 1];
            if (own) { universe = own.universe; address = own.address; continue; }
            address += breaks[b] || 0;
            const nextSize = breaks[b + 1] || 0;
            if (address + nextSize - 1 > 512) { universe++; address = 1; }
        }
        return { universe, address };
    }

    getChannelAddresses(channel) {
        const start = this.getBreakStart(channel.dmxBreak);
        return channel.offsets.map(o => ({ universe: start.universe, address: start.address + o - 1 }));
    }

    getOccupiedAddresses() {
        const out = [];
        this.channels.forEach(ch => out.push(...this.getChannelAddresses(ch)));
        return out;
    }

    getChannel(key) {
        return this._channelByKey[key] || null;
    }

    getChannelByName(name) {
        return this._channelByName[name] || null;
    }

    hasAttribute(attribute) {
        return !!this._byAttribute[attribute];
    }

    get attributes() {
        return Object.keys(this._byAttribute);
    }

    getChannelsForAttribute(attribute) {
        return this._byAttribute[attribute] || [];
    }

    pickFunction(channel, attribute, readChannel = null) {
        const candidates = channel.functions.filter(f => f.attribute === attribute);
        if (candidates.length <= 1) return candidates[0] || null;

        if (readChannel) {
            const active = candidates.find(f => this.isFunctionActive(f, readChannel));
            if (active) return active;
        }
        return candidates.find(f => !f.modeMaster) || candidates[0];
    }

    isFunctionActive(fn, readChannel) {
        if (!fn.modeMaster) return true;
        const masterName = fn.modeMaster.split('.')[0];
        const master = this.getChannelByName(masterName);
        if (!master) return true;
        const value = readChannel(master);
        const from = GDTFParser.parseDMXValue(fn.modeFrom, master.bytes);
        const to = GDTFParser.parseDMXValue(fn.modeTo, master.bytes);
        return value >= from && value <= to;
    }

    decodeValue(channel, raw, readChannel = null) {
        const fn = channel.functions.find(f =>
            raw >= f.dmxFrom && raw <= f.dmxTo && (!readChannel || this.isFunctionActive(f, readChannel))
        ) || null;
        const set = fn ? fn.sets.find(s => s.name && raw >= s.dmxFrom && raw <= s.dmxTo) || null : null;
        return { fn, set };
    }

    static normToRaw(fn, norm) {
        const n = Math.max(0, Math.min(1, norm));
        return Math.round(fn.dmxFrom + n * (fn.dmxTo - fn.dmxFrom));
    }

    static rawToNorm(fn, raw) {
        const span = fn.dmxTo - fn.dmxFrom;
        if (span <= 0) return 0;
        return Math.max(0, Math.min(1, (raw - fn.dmxFrom) / span));
    }

    static curveAt(curve, x) {
        const point = curve.findLast(p => p[0] <= x + 1e-9);
        if (!point) return 0;
        const d = x - point[0];
        return point[1] + d * (point[2] + d * (point[3] + d * point[4]));
    }

    static curveInverse(curve, y) {
        const steps = 256;
        const off = (x) => Math.abs(FixturePatch.curveAt(curve, x) - y);
        let best = 0;
        for (let i = 1; i <= steps; i++) if (off(i / steps) < off(best) - 1e-12) best = i / steps;
        for (let width = 1 / steps; width > 1e-6; width /= 2) {
            best = [best, Math.max(0, best - width / 2), Math.min(1, best + width / 2)].reduce((a, b) => (off(b) < off(a) ? b : a));
        }
        return best;
    }

    static physicalToRaw(fn, physical) {
        const span = fn.physicalTo - fn.physicalFrom;
        if (span === 0) return fn.dmxFrom;
        const n = (physical - fn.physicalFrom) / span;
        return FixturePatch.normToRaw(fn, fn.curve ? FixturePatch.curveInverse(fn.curve, n) : n);
    }

    static rawToPhysical(fn, raw) {
        const n = FixturePatch.rawToNorm(fn, raw);
        return fn.physicalFrom + (fn.curve ? FixturePatch.curveAt(fn.curve, n) : n) * (fn.physicalTo - fn.physicalFrom);
    }

    get macros() {
        return this.mode?.macros || [];
    }

    get invertLabel() {
        return [this.invertPan && 'Pan', this.invertTilt && 'Tilt'].filter(Boolean).join('+');
    }

    outputRaw(channel, raw) {
        if (!this.invertPan && !this.invertTilt) return raw;
        const fn = channel.functions.find(f =>
            ((f.attribute === 'Pan' && this.invertPan) || (f.attribute === 'Tilt' && this.invertTilt))
            && raw >= f.dmxFrom && raw <= f.dmxTo
        );
        return fn ? fn.dmxFrom + fn.dmxTo - raw : raw;
    }

    toJSON() {
        return {
            fid: this.fid,
            name: this.name,
            typeKey: this.typeKey,
            modeName: this.modeName,
            universe: this.universe,
            address: this.address,
            invertPan: this.invertPan,
            invertTilt: this.invertTilt,
            ...(Object.keys(this.breakStarts).length ? { breakStarts: this.breakStarts } : {}),
            ...(this.stage ? { stage: this.stage } : {})
        };
    }
}

globalThis.FixturePatch = FixturePatch;
if (typeof module !== 'undefined') module.exports = FixturePatch;
