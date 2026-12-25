/*
 * FixtureProgrammer (global `Programmer`): fixture selection plus programmer
 * values. Runs on the console server and as a copy on every webpage. The
 * selection holds refs (whole fixtures or cells, see FixturePatch), values are
 * always stored per fixture and channel.
 */

class FixtureProgrammer {
    constructor(patchManager) {
        this.patch = patchManager;
        this.selection = [];
        this._values = new Map();
        this.highlight = false;
        this.isolate = null;
        /* Blind, null or { slot, no }, see setBlind. */
        this.blind = null;
        this.attribute = null;
        this._stepFrom = null;
        this._listeners = [];

        this.patch.on((event, data) => {
            if (event !== 'patchChanged') return;
            this._dropMissingFixtures(data);
        });
    }

    select(fids, mode = 'replace') {
        this._setSelection(this.patch.combineRefs(this.selection, fids, mode));
    }

    toggle(fid) {
        this.select([fid], 'toggle');
    }

    selectAll() {
        this._setSelection(this.patch.getAllFixtures().map(f => f.fid));
    }

    clearSelection() {
        this._setSelection([]);
    }

    /*
     * Next / Prev. With several lights selected it goes through these one by one
     * until something else is selected, otherwise through the whole patch.
     */
    step(direction = 1) {
        const one = this.selection.length === 1 ? this.selection[0] : null;
        const from = this._stepFrom && this._stepFrom.at === one ? this._stepFrom.refs.filter(ref => this.patch.getTarget(ref)) : null;
        const group = from && from.includes(one) ? from : this.selection.length > 1 ? this.selection : null;
        if (group) {
            const at = group === from ? group.indexOf(one) + direction : direction > 0 ? 0 : group.length - 1;
            const next = group[(at + group.length) % group.length];
            this._setSelection([next]);
            this._stepFrom = { refs: [...group], at: next };
            return;
        }
        const last = this.selection.length ? this.patch.getTarget(this.selection[this.selection.length - 1]) : null;
        const all = (last && last.parent ? this.patch.getAllUnits() : this.patch.getAllFixtures()).map(f => f.ref);
        if (!all.length) return;
        const current = last ? all.indexOf(last.ref) : -1;
        const next = current < 0 ? (direction > 0 ? 0 : all.length - 1) : (current + direction + all.length) % all.length;
        this._setSelection([all[next]]);
    }

    /* After Next / Prev through a group: all of its lights again. */
    stepAll() {
        if (!this._stepFrom || this.selection.length !== 1 || this.selection[0] !== this._stepFrom.at) return false;
        this._setSelection(this.patch.combineRefs([], this._stepFrom.refs));
        return true;
    }

    static get PATTERNS() { return ['odd', 'even', 'reverse', 'shuffle', 'invert']; }

    /* Odd / Even count the lights in the order they were selected, without a selection in the patch. */
    selectPattern(pattern) {
        const all = this.patch.getAllFixtures().map(f => f.ref);
        const list = this.selection.length || pattern === 'invert' ? [...this.selection] : all;
        switch (pattern) {
            case 'odd': this._setSelection(list.filter((_, i) => i % 2 === 0)); break;
            case 'even': this._setSelection(list.filter((_, i) => i % 2 === 1)); break;
            case 'reverse': this._setSelection(list.reverse()); break;
            case 'invert': this._setSelection(this.patch.combineRefs(all, list, 'remove')); break;
            case 'shuffle':
                for (let i = list.length - 1; i > 0; i--) {
                    const k = Math.floor(Math.random() * (i + 1));
                    [list[i], list[k]] = [list[k], list[i]];
                }
                this._setSelection(list);
                break;
            default: return false;
        }
        return true;
    }

    /* A cell counts as selected when its whole fixture is, a fixture when all of its cells are. */
    isSelected(ref) {
        const target = this.patch.getTarget(ref);
        return !!target && this.patch.refsCover(this.selection, target);
    }

    hasSelectedCells(fid) {
        return this.selection.some(ref => typeof ref === 'string' && FixturePatch.fidOf(ref) === Number(fid));
    }

    /* The selected fixtures and cells (a cell looks like a fixture, see FixturePatch). */
    getSelectedFixtures() {
        return this.selection.map(ref => this.patch.getTarget(ref)).filter(Boolean);
    }

    _setSelection(list) {
        const changed = list.length !== this.selection.length || list.some((v, i) => v !== this.selection[i]);
        if (!changed) return;
        this.selection = list;
        this._stepFrom = null;
        this._emit('selection', { selection: [...list] });
        if (this.highlight || this.isolate) this._emit('values', { reason: 'highlight' });
    }

    _targets(fids) {
        if (fids === undefined || fids === null) return this.getSelectedFixtures();
        return fids.map(ref => this.patch.getTarget(ref)).filter(Boolean);
    }

    resolveRaw(fixture, channel) {
        const entry = this._values.get(fixture.fid)?.get(channel.key);
        return entry ? entry.raw : channel.default;
    }

    /* Reads what lights do right now: the programmer, else the running sequences, else the default. */
    stageReader() {
        const played = typeof Playback !== 'undefined' ? Playback.snapshotValues() : null;
        return (fixture, ch) => {
            const entry = this._values.get(fixture.fid)?.get(ch.key);
            if (entry) return entry.raw;
            if (played) return played.get(`${fixture.fid}\t${ch.key}`)?.[4] ?? ch.default;
            return typeof Sequences !== 'undefined' ? Sequences.resolveRaw(fixture, ch) : ch.default;
        };
    }

    _reader(fixture) {
        return (ch) => this.resolveRaw(fixture, ch);
    }

    _store(fixture, channel, fn, raw) {
        let map = this._values.get(fixture.fid);
        if (!map) { map = new Map(); this._values.set(fixture.fid, map); }
        const entry = { attribute: fn.attribute, fnIndex: fn.index, raw };
        if (this._live) entry.live = true;
        map.set(channel.key, entry);
    }

    /* Changes made by a control somebody holds: the programmer time does not slow them down. */
    live(change) {
        this._live = true;
        try { return change(); } finally { this._live = false; }
    }

    _apply(attribute, fids, compute, meta = {}) {
        let touched = 0;
        this._targets(fids).forEach(fixture => {
            const read = this._reader(fixture);
            fixture.getChannelsForAttribute(attribute).forEach(channel => {
                const fn = fixture.pickFunction(channel, attribute, read);
                if (!fn) return;
                const raw = compute(fixture, channel, fn);
                if (raw === null || raw === undefined) return;
                this._activateModeMaster(fixture, fn, read);
                this._store(fixture, channel, fn, raw);
                touched++;
            });
        });
        if (touched) this._emit('values', { attribute, ...meta });
        return touched;
    }

    _activateModeMaster(fixture, fn, read) {
        if (!fn.modeMaster || fixture.isFunctionActive(fn, read)) return;
        const master = fixture.getChannelByName(fn.modeMaster.split('.')[0]);
        if (!master) return;
        const from = GDTFParser.parseDMXValue(fn.modeFrom, master.bytes);
        const { fn: masterFn } = fixture.decodeValue(master, from);
        if (masterFn) this._store(fixture, master, masterFn, from);
    }

    setAttribute(attribute, norm, fids = null, meta = {}) {
        return this._apply(attribute, fids, (f, ch, fn) => FixturePatch.normToRaw(fn, norm), meta);
    }

    setAttributePhysical(attribute, physical, fids = null, meta = {}) {
        return this._apply(attribute, fids, (f, ch, fn) => FixturePatch.physicalToRaw(fn, physical), meta);
    }

    /* Many channels at once, each with a value of its own in degrees: [{ fid, channelKey, attribute, physical }]. */
    setPhysicals(entries) {
        const attributes = new Set();
        this.live(() => (Array.isArray(entries) ? entries : []).forEach(e => {
            const fixture = this.patch.getFixture(Number(e.fid));
            const channel = fixture && fixture.getChannel(e.channelKey);
            const read = fixture && this._reader(fixture);
            const fn = channel && Number.isFinite(e.physical) && fixture.pickFunction(channel, e.attribute, read);
            if (!fn) return;
            this._activateModeMaster(fixture, fn, read);
            this._store(fixture, channel, fn, FixturePatch.physicalToRaw(fn, e.physical));
            attributes.add(fn.attribute);
        }));
        if (attributes.size) this._emit('values', attributes.size === 1 ? { attribute: [...attributes][0] } : {});
        return attributes.size;
    }

    /* `part` (0 – 1) of the whole DMX range, whatever function lies there. */
    setAttributeRaw(attribute, part, fids = null) {
        let touched = 0;
        this._targets(fids).forEach(fixture => fixture.getChannelsForAttribute(attribute).forEach(channel => {
            const raw = Math.round(Math.max(0, Math.min(1, Number(part) || 0)) * GDTFParser.maxValue(channel.bytes));
            const { fn } = fixture.decodeValue(channel, raw, this._reader(fixture));
            if (!fn) return;
            this._store(fixture, channel, fn, raw);
            touched++;
        }));
        if (touched) this._emit('values', { attribute });
        return touched;
    }

    /* The attribute that controls set to "Chosen attribute" move. */
    chooseAttribute(attribute) {
        this._setChosen(attribute);
    }

    _setChosen(attribute) {
        const next = attribute ? String(attribute) : null;
        if (next === this.attribute) return;
        this.attribute = next;
        this._emit('attribute', { attribute: next });
    }

    nudgeAttribute(attribute, delta, fids = null, meta = {}) {
        const read = this.stageReader();
        return this._apply(attribute, fids, (f, ch, fn) => FixturePatch.normToRaw(fn, FixtureProgrammer.normIn(fn, read(f, ch)) + delta), meta);
    }

    /* Position of a raw value in a function, 0 when another function is active. */
    static normIn(fn, raw) {
        return raw >= fn.dmxFrom && raw <= fn.dmxTo ? FixturePatch.rawToNorm(fn, raw) : 0;
    }

    /* Every channel setAttribute would write: [{ fixture, channel, fn, index }], index = place of the light. */
    channelsFor(attribute, fids = null) {
        const targets = this._targets(fids).filter(f => f.hasAttribute(attribute));
        return targets.flatMap((fixture, index) => fixture.getChannelsForAttribute(attribute)
            .map(channel => ({ fixture, channel, fn: fixture.pickFunction(channel, attribute, this._reader(fixture)), index, count: targets.length }))
            .filter(e => e.fn));
    }

    /* `compute(fixture, channel, fn)` gives the raw value of every channel. */
    setComputed(attribute, fids, compute) {
        return this._apply(attribute, fids, compute);
    }

    setChannelSet(attribute, setName, fids = null, meta = {}) {
        let touched = 0;
        this._targets(fids).forEach(fixture => {
            fixture.getChannelsForAttribute(attribute).forEach(channel => {
                const fn = channel.functions.find(f => f.attribute === attribute && f.sets.some(s => s.name === setName));
                if (!fn) return;
                this._store(fixture, channel, fn, fn.sets.find(s => s.name === setName).dmxFrom);
                touched++;
            });
        });
        if (touched) this._emit('values', { attribute, ...meta });
        return touched;
    }

    clearAttribute(attribute, fids = null) {
        let removed = 0;
        this._targets(fids).forEach(f => {
            const map = this._values.get(f.fid);
            if (!map) return;
            f.getChannelsForAttribute(attribute).forEach(ch => { if (map.delete(ch.key)) removed++; });
        });
        if (removed) this._emit('values', { attribute, cleared: true });
        return removed;
    }

    /* Takes the values of attribute groups (e.g. ['Beam', 'Shapers']) out, of the selection or of all lights. */
    clearFeature(featureGroups, fids = null) {
        const targets = fids ? this._targets(fids) : this.selection.length ? this.getSelectedFixtures() : this.patch.getAllFixtures();
        let removed = 0;
        targets.forEach(f => {
            const map = this._values.get(f.fid);
            if (!map) return;
            f.channels.forEach(ch => {
                const entry = map.get(ch.key);
                if (entry && featureGroups.includes(f.type.attributes[entry.attribute]?.featureGroup) && map.delete(ch.key)) removed++;
            });
            if (!map.size) this._values.delete(f.fid);
        });
        if (removed) this._emit('values', { cleared: true });
        return removed;
    }

    /* Removes the selected lights from the programmer: their values and the selection. */
    knockOut() {
        const refs = [...this.selection];
        if (!refs.length) return refs;
        this.clearFixtures(refs);
        this.clearSelection();
        return refs;
    }

    clearFixtures(fids = null) {
        this._targets(fids).forEach(f => {
            const map = this._values.get(f.fid);
            if (map && f.parent) f.channels.forEach(ch => map.delete(ch.key));
            if (!f.parent || (map && !map.size)) this._values.delete(f.fid);
        });
        this._emit('values', { cleared: true });
    }

    /* Takes single channels out, `list` = [{ fid, channelKey }]. */
    dropChannels(list) {
        let removed = 0;
        list.forEach(({ fid, channelKey }) => {
            const map = this._values.get(fid);
            if (map && map.delete(channelKey)) removed++;
            if (map && !map.size) this._values.delete(fid);
        });
        if (removed) this._emit('values', { cleared: true });
        return removed;
    }

    clear() {
        if (this._values.size === 0) {
            this.clearSelection();
            return;
        }
        this._values.clear();
        this._emit('values', { cleared: true });
    }

    hasValues(ref = null) {
        if (ref === null) return this._values.size > 0;
        const target = this.patch.getTarget(ref);
        const map = target && this._values.get(target.fid);
        if (!map) return false;
        return target.parent ? target.channels.some(ch => map.has(ch.key)) : map.size > 0;
    }

    getEntries(filter = null) {
        const out = [];
        this._values.forEach((map, fid) => {
            const fixture = this.patch.getFixture(fid);
            if (!fixture) return;
            map.forEach((entry, channelKey) => {
                const channel = fixture.getChannel(channelKey);
                if (!channel) return;
                if (filter && !filter(fixture, channel, entry)) return;
                out.push({ fid, channelKey, ...entry });
            });
        });
        return out;
    }

    relinkPreset(pool, swap) {
        let changed = false;
        this._values.forEach(map => map.forEach(e => {
            if (!e.src || e.src.pool !== pool) return;
            const next = swap(e.src.slot);
            if (next !== e.src.slot) { e.src = { pool, slot: next }; changed = true; }
        }));
        if (changed) this._emit('values', { reason: 'relink' });
    }

    applyEntries(entries, meta = {}) {
        const src = meta.pool && meta.slot !== undefined ? { pool: meta.pool, slot: Number(meta.slot) } : null;
        let touched = 0;
        entries.forEach(e => {
            const fixture = this.patch.getFixture(e.fid);
            const channel = fixture && fixture.getChannel(e.channelKey);
            if (!channel) return;
            const max = GDTFParser.maxValue(channel.bytes);
            let map = this._values.get(fixture.fid);
            if (!map) { map = new Map(); this._values.set(fixture.fid, map); }
            const entry = { attribute: e.attribute, fnIndex: e.fnIndex, raw: Math.max(0, Math.min(max, e.raw)) };
            if (src) entry.src = src;
            map.set(channel.key, entry);
            touched++;
        });
        if (touched) this._emit('values', { reason: 'apply', ...meta });
        return touched;
    }

    /* The lights that the programmer keeps on in a Blackout: with a dimmer value, an effect on it or Highlight. Parked ones are not its own. */
    litByHand() {
        if (this.blind) return [];
        const moved = new Set(SequencesCore.cueEffectChannels({ effects: Effects.list().filter(e => e.running && e.fids.length) }).map(e => e.key));
        return this.patch.getAllFixtures().filter(f => {
            const highlighted = this.highlight && (this.isSelected(f.ref) || this.hasSelectedCells(f.fid));
            return f.masterDimmers.some(ch => {
                if (Park.rawOf(f.fid, ch.key) !== undefined) return false;
                if ((highlighted && ch.highlight > 0) || moved.has(`${f.fid}\t${ch.key}`)) return true;
                const e = this._values.get(f.fid)?.get(ch.key);
                return !!e && e.raw > (ch.functions[e.fnIndex]?.dmxFrom || 0);
            });
        }).map(f => f.fid);
    }

    isChannelProgrammed(fid, channelKey) {
        return !!this._values.get(Number(fid))?.has(channelKey);
    }

    isAttributeProgrammed(attribute, fids = null) {
        return this._targets(fids).some(f => {
            const map = this._values.get(f.fid);
            return map && f.getChannelsForAttribute(attribute).some(ch => map.get(ch.key)?.attribute === attribute);
        });
    }

    getAttributeState(attribute, fids = null, readRaw = null) {
        const targets = this._targets(fids).filter(f => f.hasAttribute(attribute));
        if (!targets.length) return null;

        let sum = 0, count = 0, programmed = false;
        let first = null;
        const readerOf = (f) => (readRaw ? (ch) => readRaw(f, ch) : this._reader(f));

        targets.forEach(f => {
            const read = readerOf(f);
            f.getChannelsForAttribute(attribute).forEach(ch => {
                const fn = f.pickFunction(ch, attribute, read);
                const raw = read(ch);
                const entry = this._values.get(f.fid)?.get(ch.key);
                if (entry && entry.attribute === attribute) programmed = true;
                const inside = raw >= fn.dmxFrom && raw <= fn.dmxTo;
                sum += inside ? FixturePatch.rawToNorm(fn, raw) : 0;
                count++;
                if (!first) first = { fixture: f, channel: ch, fn, raw };
            });
        });

        const norm = count ? sum / count : 0;
        const decoded = first ? first.fixture.decodeValue(first.channel, first.raw, readerOf(first.fixture)) : null;

        return {
            attribute,
            norm,
            programmed,
            fixtures: targets.length,
            channels: count,
            physical: first ? FixturePatch.rawToPhysical(first.fn, first.raw) : null,
            unit: first ? (first.fixture.type.attributes[attribute]?.physicalUnit || 'None') : 'None',
            functionName: decoded?.fn?.name || null,
            setName: decoded?.set?.name || null
        };
    }

    setHighlight(on) {
        this.highlight = !!on;
        this._emit('highlight', { highlight: this.highlight });
        this._emit('values', { reason: 'highlight' });
    }

    toggleHighlight() {
        this.setHighlight(!this.highlight);
    }

    static get LOWLIGHT_LEVEL() { return 0.2; }

    /* Lights that are not selected are dimmed ('low') or dark ('solo'), null switches it off. */
    setIsolate(mode) {
        const next = mode === 'low' || mode === 'solo' ? mode : null;
        if (next === this.isolate) return;
        this.isolate = next;
        this._emit('highlight', { isolate: next });
        this._emit('values', { reason: 'highlight' });
    }

    /*
     * Blind: nothing of the programmer is on stage, the 3D view and the fixture
     * viewer show what it would look like. With a cue they show that cue instead
     * of the running ones, so it can be changed and put back with Update.
     */
    setBlind(on, slot = null, no = null) {
        const cue = on && Number(slot) > 0 && Number(no) > 0;
        const next = on ? { slot: cue ? Number(slot) : null, no: cue ? Number(no) : null } : null;
        if (JSON.stringify(next) === JSON.stringify(this.blind)) return;
        this.blind = next;
        this._emit('highlight', { blind: next });
        this._emit('values', { reason: 'highlight' });
    }

    toggleBlind() {
        this.setBlind(!this.blind);
    }

    /* The cue shown in Blind, null when it shows the stage. */
    get blindCue() {
        return this.blind && this.blind.slot ? this.blind : null;
    }

    toggleIsolate(mode) {
        this.setIsolate(this.isolate === mode ? null : mode);
    }

    /* What the dimmer of a light is scaled with because of Lowlight / Solo. */
    isolateLevel(fixture) {
        if (!this.isolate || !this.selection.length) return 1;
        if (this.isSelected(fixture.ref) || this.hasSelectedCells(fixture.fid)) return 1;
        return this.isolate === 'solo' ? 0 : FixtureProgrammer.LOWLIGHT_LEVEL;
    }

    snapshotValues() {
        const out = new Map();
        this._values.forEach((map, fid) => {
            map.forEach((e, key) => out.set(`${fid}\t${key}`, e.src
                ? [fid, key, e.attribute, e.fnIndex, e.raw, e.src]
                : [fid, key, e.attribute, e.fnIndex, e.raw]));
        });
        return out;
    }

    hydrate({ full = false, set = [], del = [], selection, highlight, isolate, blind, attribute } = {}) {
        let valuesChanged = full || set.length > 0 || del.length > 0;
        if (full) this._values.clear();
        del.forEach(([fid, key]) => {
            const map = this._values.get(fid);
            if (!map) return;
            map.delete(key);
            if (!map.size) this._values.delete(fid);
        });
        set.forEach(([fid, key, attribute, fnIndex, raw]) => {
            let map = this._values.get(fid);
            if (!map) { map = new Map(); this._values.set(fid, map); }
            map.set(key, { attribute, fnIndex, raw });
        });
        if (Array.isArray(selection)) {
            const changed = selection.length !== this.selection.length || selection.some((v, i) => v !== this.selection[i]);
            if (changed) {
                this.selection = [...selection];
                this._emit('selection', { selection: [...selection] });
            }
        }
        if (highlight !== undefined && !!highlight !== this.highlight) {
            this.highlight = !!highlight;
            this._emit('highlight', { highlight: this.highlight });
        }
        if (isolate !== undefined && isolate !== this.isolate) {
            this.isolate = isolate;
            this._emit('highlight', { isolate });
        }
        if (blind !== undefined && JSON.stringify(blind) !== JSON.stringify(this.blind)) {
            this.blind = blind;
            this._emit('highlight', { blind });
        }
        if (attribute !== undefined) this._setChosen(attribute);
        if (valuesChanged) this._emit('values', { reason: 'server' });
    }

    /* Undo / Redo: `values` is a list of [key, value of snapshotValues() or null]. */
    restore(values, selection) {
        values.forEach(([key, v]) => {
            const tab = key.indexOf('\t');
            const fid = Number(key.slice(0, tab)), channelKey = key.slice(tab + 1);
            let map = this._values.get(fid);
            if (!v) {
                if (map && map.delete(channelKey) && !map.size) this._values.delete(fid);
                return;
            }
            if (!this.patch.getFixture(fid)?.getChannel(channelKey)) return;
            if (!map) { map = new Map(); this._values.set(fid, map); }
            const [, , attribute, fnIndex, raw, src] = v;
            map.set(channelKey, src ? { attribute, fnIndex, raw, src } : { attribute, fnIndex, raw });
        });
        this._setSelection(this.patch.combineRefs([], selection));
        this._emit('values', { reason: 'undo' });
    }

    toJSON() {
        return { values: [...this.snapshotValues().values()], selection: [...this.selection], highlight: this.highlight, blind: !!this.blind };
    }

    loadJSON(data) {
        this._values.clear();
        this.selection = [];
        this.highlight = false;
        this.isolate = null;
        this.blind = data && data.blind ? { slot: null, no: null } : null;
        this.attribute = null;
        this._stepFrom = null;
        if (data && Array.isArray(data.values)) {
            data.values.forEach(([fid, key, attribute, fnIndex, raw, src]) => {
                const fixture = this.patch.getFixture(fid);
                if (!fixture || !fixture.getChannel(key)) return;
                let map = this._values.get(fid);
                if (!map) { map = new Map(); this._values.set(fid, map); }
                map.set(key, src ? { attribute, fnIndex, raw, src } : { attribute, fnIndex, raw });
            });
        }
        if (data && Array.isArray(data.selection)) this.selection = this.patch.combineRefs([], data.selection);
        if (data && data.highlight) this.highlight = true;
        this._emit('selection', { selection: [...this.selection] });
        this._emit('values', { reason: 'load' });
    }

    _dropMissingFixtures(data = {}) {
        if (data.previousFid !== undefined && data.updated !== undefined && data.previousFid !== data.updated) {
            const vals = this._values.get(data.previousFid);
            this._values.delete(data.previousFid);
            if (vals) this._values.set(data.updated, vals);
            this.selection = this.selection.map(ref => FixturePatch.renameRef(ref, data.previousFid, data.updated));
        }

        let changed = false;
        [...this._values.keys()].forEach(fid => {
            const f = this.patch.getFixture(fid);
            if (!f) { this._values.delete(fid); changed = true; return; }
            const map = this._values.get(fid);
            [...map.keys()].forEach(key => { if (!f.getChannel(key)) { map.delete(key); changed = true; } });
        });
        const sel = this.selection.filter(ref => this.patch.getTarget(ref));
        if (sel.length !== this.selection.length) this._setSelection(sel);
        if (changed) this._emit('values', { reason: 'patch' });
    }

    on(callback) {
        this._listeners.push(callback);
        return () => { this._listeners = this._listeners.filter(l => l !== callback); };
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('Programmer listener error:', e); }
        });
    }
}

const Programmer = new FixtureProgrammer(PatchManager);
globalThis.Programmer = Programmer;
globalThis.FixtureProgrammer = FixtureProgrammer;
if (typeof module !== 'undefined') module.exports = Programmer;
