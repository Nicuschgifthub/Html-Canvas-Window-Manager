class ParkCore {
    constructor() {
        this.stage = null;
        this._listeners = [];
        if (globalThis.CONSOLE_AUTHORITY) PatchManager.on((event, data) => { if (event === 'patchChanged') this._patchChanged(data); });
    }

    _all() {
        const show = FGMShowHandler.getShowFile();
        show.memory = show.memory || {};
        if (!show.memory.parked || typeof show.memory.parked !== 'object') show.memory.parked = {};
        return show.memory.parked;
    }

    of(fid) {
        return this._all()[fid] || null;
    }

    rawOf(fid, channelKey) {
        return this._all()[fid]?.[channelKey]?.raw;
    }

    get fids() {
        return Object.keys(this._all()).map(Number).filter(fid => PatchManager.getFixture(fid)).sort((a, b) => a - b);
    }

    isParked(ref) {
        const target = PatchManager.getTarget(ref);
        const held = target && this.of(target.fid);
        return !!held && target.channels.some(ch => held[ch.key]);
    }

    attributesOf(fid) {
        const fixture = PatchManager.getFixture(fid), held = this.of(fid) || {};
        const parked = fixture ? fixture.channels.filter(ch => held[ch.key]) : [];
        return parked.length && parked.length === fixture.channels.length ? null : [...new Set(parked.map(ch => ch.attribute))];
    }

    note() {
        const n = this.fids.length;
        return n ? `${n} parked light${n === 1 ? ' stays' : 's stay'} as ${n === 1 ? 'it is' : 'they are'}` : '';
    }

    darkNote(refs) {
        if (!Masters.blackout) return '';
        const fids = [...new Set(this._targets(refs).map(target => target.fid))];
        const dark = fids.filter(fid => PatchManager.getFixture(fid).masterDimmers.some(ch => {
            const e = this.of(fid)?.[ch.key];
            return e && e.raw <= (ch.functions[e.fnIndex]?.dmxFrom || 0);
        }));
        if (!dark.length) return '';
        return dark.length === fids.length ? ' dark, Blackout is on' : `, ${dark.length} of them dark because Blackout is on`;
    }

    _targets(refs) {
        return [].concat(refs).map(ref => PatchManager.getTarget(ref)).filter(Boolean);
    }

    static _channels(target, only) {
        if (!only) return target.channels;
        if (only.attribute) return target.getChannelsForAttribute(only.attribute);
        return target.channels.filter(ch => (only.featureGroups || []).includes(target.type.attributes[ch.attribute]?.featureGroup));
    }

    _put(target, ch, fn, raw) {
        const all = this._all();
        const held = all[target.fid] = all[target.fid] || {};
        held[ch.key] = { attribute: fn ? fn.attribute : ch.attribute, fnIndex: fn ? fn.index : -1, raw };
    }

    hold(refs, only = null) {
        const stage = this.stage ? this.stage() : new Map();
        const lights = new Set();
        this._targets(refs).forEach(target => {
            const values = stage.get(PatchManager.getFixture(target.fid));
            const read = (ch) => values?.get(ch.key) ?? ch.default;
            ParkCore._channels(target, only).forEach(ch => {
                this._put(target, ch, target.decodeValue(ch, read(ch), read).fn, read(ch));
                lights.add(target.fid);
            });
        });
        if (lights.size) this._changed();
        return lights.size;
    }

    setComputed(attribute, refs, compute) {
        const stage = Programmer.stageReader();
        let touched = 0;
        this._targets(refs).forEach(target => {
            const read = (ch) => this.rawOf(target.fid, ch.key) ?? stage(target, ch);
            target.getChannelsForAttribute(attribute).forEach(ch => {
                const fn = target.pickFunction(ch, attribute, read);
                if (!fn) return;
                Programmer._activateModeMaster(target, fn, read, (...args) => this._put(...args));
                this._put(target, ch, fn, compute(target, ch, fn));
                touched++;
            });
        });
        if (touched) this._changed();
        return touched;
    }

    release(refs = null, only = null) {
        const all = this._all();
        const lights = new Set();
        this._targets(refs === null ? this.fids : refs).forEach(target => {
            const held = all[target.fid];
            if (!held) return;
            const more = only?.attribute ? target.channels.filter(ch => ch.attribute === only.attribute) : [];
            [...ParkCore._channels(target, only), ...more].forEach(ch => { if (held[ch.key]) { delete held[ch.key]; lights.add(target.fid); } });
            if (!Object.keys(held).length) delete all[target.fid];
        });
        if (lights.size) this._changed();
        return lights.size;
    }

    convert(fid, convert) {
        const all = this._all();
        if (!all[fid]) return;
        const values = convert(Object.entries(all[fid]).map(([channelKey, e]) => ({ channelKey, ...e })));
        all[fid] = Object.fromEntries(values.map(v => [v.channelKey, { attribute: v.attribute, fnIndex: v.fnIndex, raw: v.raw }]));
    }

    _patchChanged({ names } = {}) {
        const all = this._all();
        let changed = false;
        if (names && Object.keys(all).some(fid => names.has(Number(fid)))) {
            const moved = FixturePatch.renamedKeys(all, names);
            Object.keys(all).forEach(fid => delete all[fid]);
            Object.assign(all, moved);
            changed = true;
        }
        Object.keys(all).forEach(fid => {
            const fixture = PatchManager.getFixture(Number(fid));
            const keys = Object.keys(all[fid]);
            const gone = keys.filter(key => !fixture || !fixture.getChannel(key));
            gone.forEach(key => delete all[fid][key]);
            if (gone.length === keys.length) delete all[fid];
            if (gone.length) changed = true;
        });
        if (changed) this._changed();
    }

    _changed() {
        this._emit('changed', {});
    }

    notify() {
        this._emit('changed', { reason: 'server' });
    }

    on(callback) {
        this._listeners.push(callback);
        return () => { this._listeners = this._listeners.filter(l => l !== callback); };
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('Park listener error:', e); }
        });
    }
}

const Park = new ParkCore();
globalThis.Park = Park;
globalThis.ParkCore = ParkCore;
if (typeof module !== 'undefined') module.exports = Park;
