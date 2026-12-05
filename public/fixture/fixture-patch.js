/*
 * FixturePatch: one patched fixture (fixture type, DMX mode, FID, address).
 * Knows its channels, DMX footprint and how attributes map to DMX addresses.
 */

class FixturePatch {
    constructor({ fid, name, typeKey, type, modeName, universe, address, invertPan = false, invertTilt = false }) {
        this.fid = fid;
        this.name = name;
        this.typeKey = typeKey;
        this.type = type;

        this.mode = type.modes.find(m => m.name === modeName) || type.modes[0] || null;
        this.modeName = this.mode ? this.mode.name : 'Unknown';

        this.universe = universe;
        this.address = address;

        this.invertPan = !!invertPan;
        this.invertTilt = !!invertTilt;

        this._buildIndex();
    }

    _buildIndex() {
        this.channels = this.mode ? this.mode.channels : [];
        this._channelByKey = {};
        this._channelByName = {};
        this._byAttribute = {};

        this.channels.forEach(ch => {
            this._channelByKey[ch.key] = ch;
            if (!this._channelByName[ch.name]) this._channelByName[ch.name] = ch;
            const seen = new Set();
            ch.functions.forEach(fn => {
                if (seen.has(fn.attribute)) return;
                seen.add(fn.attribute);
                (this._byAttribute[fn.attribute] = this._byAttribute[fn.attribute] || []).push(ch);
            });
        });
    }

    get label() {
        return `${this.fid} ${this.name}`;
    }

    get footprint() {
        return this.mode ? this.mode.footprint : 0;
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

    static physicalToRaw(fn, physical) {
        const span = fn.physicalTo - fn.physicalFrom;
        if (span === 0) return fn.dmxFrom;
        return FixturePatch.normToRaw(fn, (physical - fn.physicalFrom) / span);
    }

    static rawToPhysical(fn, raw) {
        return fn.physicalFrom + FixturePatch.rawToNorm(fn, raw) * (fn.physicalTo - fn.physicalFrom);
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
            invertTilt: this.invertTilt
        };
    }
}

globalThis.FixturePatch = FixturePatch;
if (typeof module !== 'undefined') module.exports = FixturePatch;
