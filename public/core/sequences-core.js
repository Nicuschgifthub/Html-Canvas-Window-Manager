class SequencesCore {
    constructor() {
        this.runtime = {};
        this._output = new Map();
        this.uiRequest = null;
        this._listeners = [];
    }

    static get DEFAULT_SETTINGS() {
        return { tracking: true, wrap: true, offFade: 2, faderStart: true, faderStop: false, realFade: false, moveInBlack: false };
    }

    static get TRIGGERS() {
        return [
            { key: 'go', label: 'Go' },
            { key: 'follow', label: 'Follow' }
        ];
    }

    static get CUE_FIELDS() {
        return ['no', 'name', 'trig', 'time', 'fade', 'delay'];
    }

    static get TIMING_VERSION() { return 2; }

    static get FADE_GROUPS() {
        return PoolsCore.TYPES.filter(t => t.featureGroups).map(t => ({ key: t.short, label: t.label, color: t.color, featureGroups: t.featureGroups }));
    }

    static featureGroupsOf(key) {
        return SequencesCore.FADE_GROUPS.find(g => g.key === key)?.featureGroups || [];
    }

    static parseTime(text) {
        const m = /^\s*(\d*[.,]?\d+)\s*s?(?:\s*(?:thru|through|-|–|>)\s*(\d*[.,]?\d+)\s*s?)?\s*$/i.exec(String(text));
        if (!m) return null;
        const [from, to] = [m[1], m[2] ?? m[1]].map(v => Number(v.replace(',', '.')));
        return Math.max(from, to) <= 3600 ? [from, to] : null;
    }

    static timeText(cue, key) {
        const [from, to] = [cue[key], cue[`${key}To`] ?? cue[key]].map(v => Math.round((Number(v) || 0) * 100) / 100);
        return from === to ? String(from) : `${from} Thru ${to}`;
    }

    static runsOver(cue) {
        return cue.timeTo !== undefined || cue.fadeTo !== undefined;
    }

    static fidsOfCue(cue) {
        return [...new Set([...(cue.links || []), ...(cue.values || [])].map(v => v.fid).concat(FixturePatch.fidsOf((cue.effects || []).flatMap(e => e.fids))))];
    }

    static lightOrder(cue) {
        if (!SequencesCore.runsOver(cue)) return null;
        const { direction = 'selection', refs = [], pixels = false } = cue.spread || {};
        const fids = SequencesCore.fidsOfCue(cue).filter(fid => PatchManager.getFixture(fid));
        const picked = refs.filter(ref => PatchManager.getTarget(ref) && fids.includes(FixturePatch.fidOf(ref)));
        const taken = new Set(FixturePatch.fidsOf(picked));
        const list = [...picked, ...fids.filter(fid => !taken.has(fid))].flatMap(ref => {
            const target = PatchManager.getTarget(ref);
            return pixels && target.cells?.length ? target.cells.map(c => c.ref) : [ref];
        });
        const { fids: ordered, slots } = FixtureGrid.order([...new Set(list)], direction);
        const last = slots ? Math.max(...slots) : ordered.length - 1;
        const out = new Map();
        ordered.forEach((ref, i) => {
            const at = last > 0 ? (slots ? slots[i] : i) / last : 0;
            out.set(ref, at);
            const fid = FixturePatch.fidOf(ref);
            if (fid !== ref) out.set(fid, Math.min(at, out.get(fid) ?? 1));
        });
        return out;
    }

    static _cleanSpread(spread) {
        if (!spread || typeof spread !== 'object') return null;
        const known = FixtureGridStore.DIRECTIONS.some(d => d.key === spread.direction);
        const refs = (Array.isArray(spread.refs) ? spread.refs : []).map(FixturePatch.cleanRef).filter(ref => ref !== null);
        return { direction: known ? spread.direction : 'selection', ...(refs.length ? { refs } : {}), ...(spread.pixels ? { pixels: true } : {}) };
    }

    static _migrate(seq) {
        if (!seq || seq.timing === SequencesCore.TIMING_VERSION || !Array.isArray(seq.cues)) return;
        const cues = seq.cues;
        cues.forEach(c => { c.time = Number(c.delay) || 0; });
        cues.forEach((c, i) => {
            const next = cues[i + 1];
            const wait = next ? Number(next.trigTime) || 0 : 0;
            if (next && next.trig === 'time') c.delay = Math.max(0, wait - c.time - (Number(c.fade) || 0));
            else if (next && next.trig === 'follow') c.delay = wait;
            else c.delay = 0;
        });
        cues.forEach(c => {
            if (c.trig !== 'go' && c.trig !== 'follow') c.trig = c.trig === 'time' ? 'follow' : 'go';
            delete c.trigTime;
        });
        seq.timing = SequencesCore.TIMING_VERSION;
    }

    _all() {
        const show = FGMShowHandler.getShowFile();
        show.memory = show.memory || {};
        if (!show.memory.sequences || typeof show.memory.sequences !== 'object') show.memory.sequences = {};
        Object.values(show.memory.sequences).forEach(seq => SequencesCore._migrate(seq));
        return show.memory.sequences;
    }

    all() {
        return this._all();
    }

    list() {
        return Object.keys(this._all())
            .map(Number).filter(Number.isFinite).sort((a, b) => a - b)
            .map(slot => ({ slot, sequence: this._all()[String(slot)] }));
    }

    get(slot) {
        return this._all()[String(slot)] || null;
    }

    highestSlot() {
        return Object.keys(this._all()).reduce((n, k) => Math.max(n, Number(k) || 0), 0);
    }

    settingsOf(slot) {
        const seq = this.get(slot);
        return { ...SequencesCore.DEFAULT_SETTINGS, ...(seq && seq.settings ? seq.settings : {}) };
    }

    create(slot, name = null) {
        slot = Number(slot);
        if (!Number.isInteger(slot) || slot < 1) throw new Error('Invalid sequence slot');
        const all = this._all();
        if (!all[String(slot)]) {
            all[String(slot)] = { name: String(name || `Sequence ${slot}`), settings: { ...SequencesCore.DEFAULT_SETTINGS }, timing: SequencesCore.TIMING_VERSION, cues: [] };
            this._changed(slot);
        }
        return all[String(slot)];
    }

    remove(slot) {
        delete this._all()[String(slot)];
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot);
        Masters.removeSequence(slot);
        this._changed(slot);
        return true;
    }

    move(from, to) {
        const all = this._all();
        const a = all[String(from)], b = all[String(to)];
        if (!a) return false;
        all[String(to)] = a;
        if (b) all[String(from)] = b; else delete all[String(from)];
        Masters.swapSequences(from, to);
        this._emit('moved', { from, to });
        this._changed();
        if (typeof Playback !== 'undefined') [from, to].forEach(slot => Playback.cueChanged(slot));
        return true;
    }

    copy(from, to) {
        const seq = this.get(from);
        if (!seq || this.get(to)) return false;
        const copy = JSON.parse(JSON.stringify(seq));
        copy.name = PoolsCore.copyName(seq.name);
        this._all()[String(to)] = copy;
        this._changed(to);
        if (typeof Playback !== 'undefined') Playback.cueChanged(to);
        return true;
    }

    relinkPreset(pool, swap) {
        let changed = false;
        Object.values(this._all()).forEach(seq => (seq.cues || []).forEach(cue => (cue.links || []).forEach(l => {
            if (l.pool !== pool) return;
            const next = swap(l.slot);
            if (next !== l.slot) { l.slot = next; changed = true; }
        })));
        if (changed) this._changed();
    }

    update(slot, changes = {}) {
        const seq = this.get(slot);
        if (!seq) throw new Error(`Sequence ${slot} does not exist`);
        if (changes.name !== undefined) {
            const name = String(changes.name).trim();
            if (name) seq.name = name;
        }
        if (changes.settings && typeof changes.settings === 'object') {
            seq.settings = { ...SequencesCore.DEFAULT_SETTINGS, ...(seq.settings || {}), ...changes.settings };
        }
        this._changed(slot);
        if (changes.settings && typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return seq;
    }

    getCue(slot, no) {
        const seq = this.get(slot);
        return seq ? seq.cues.find(c => c.no === Number(no)) || null : null;
    }

    cueIndex(slot, no) {
        const seq = this.get(slot);
        return seq ? seq.cues.findIndex(c => c.no === Number(no)) : -1;
    }

    nextCueNo(slot) {
        const seq = this.get(slot);
        if (!seq || !seq.cues.length) return 1;
        return Math.floor(seq.cues[seq.cues.length - 1].no) + 1;
    }

    static cleanNo(no) {
        const n = Math.round(Number(no) * 1000) / 1000;
        return Number.isFinite(n) && n > 0 ? n : null;
    }

    _sort(seq) {
        seq.cues.sort((a, b) => a.no - b.no);
    }

    static _setNo(cue, no) {
        if (cue.name === `Cue ${cue.no}`) cue.name = `Cue ${no}`;
        cue.no = no;
        return cue;
    }

    cuesBetween(slot, from, to = from) {
        const [a, b] = [Number(from), Number(to)];
        const seq = this.get(slot);
        return seq ? seq.cues.filter(c => c.no >= Math.min(a, b) && c.no <= Math.max(a, b)) : [];
    }

    copyCues(slot, from, to, at = null, target = null) {
        return this._placeCues(false, slot, from, to, at, target);
    }

    moveCues(slot, from, to, at = null, target = null) {
        return this._placeCues(true, slot, from, to, at, target);
    }

    _placeCues(move, slot, from, to, at, target) {
        slot = Number(slot);
        target = target === null || target === undefined ? slot : Number(target);
        const cues = this.cuesBetween(slot, from, to);
        if (!cues.length) throw new Error(`Sequence ${slot} has no cue ${Number(from) === Number(to) ? from : 'in this range'}`);
        if (!Number.isInteger(target) || target < 1) throw new Error('Invalid sequence slot');
        const first = at === null || at === undefined ? cues[0].no : SequencesCore.cleanNo(at);
        if (!first) throw new Error(`"${at}" is not a cue number`);
        const places = new Map(cues.map(cue => [cue.no, SequencesCore.cleanNo(first + cue.no - cues[0].no)]));
        const same = target === slot;
        const used = [...places.values()].find(no => this.getCue(target, no) && !(move && same && places.has(no)));
        if (used !== undefined) throw new Error(`Cue ${used} already exists${same ? '' : ` in sequence ${target}`}`);

        const into = this.get(target) || this.create(target);
        const placed = move ? cues : JSON.parse(JSON.stringify(cues));
        if (move) this.get(slot).cues = this.get(slot).cues.filter(cue => !cues.includes(cue));
        placed.forEach(cue => SequencesCore._setNo(cue, places.get(cue.no)));
        into.cues.push(...placed);
        this._sort(into);

        const touched = move && !same ? [slot, target] : [target];
        touched.forEach(n => this._changed(n));
        if (typeof Playback !== 'undefined') touched.forEach(n => Playback.cueChanged(n, { renumbered: move && same ? places : null }));
        return [...places.values()];
    }

    storeCue(slot, no = null, mode = 'ask', options = Pools.storeOptions) {
        slot = Number(slot);
        const entries = Pools.entriesFor(null, options);
        const effects = SequencesCore.programmerEffects(options);
        if (!entries.length && !effects.length) {
            const limited = Programmer.hasValues() || Effects.list().some(e => e.running && e.fids.length);
            return this._fail(`Store cue: ${limited ? 'the store options leave nothing to store' : 'the programmer is empty'}`);
        }

        const cueNo = no === null || no === undefined ? this.nextCueNo(slot) : SequencesCore.cleanNo(no);
        if (!cueNo) return this._fail(`Store cue: "${no}" is not a cue number`);
        const seq = this.get(slot) || this.create(slot);
        const existing = this.getCue(slot, cueNo);

        if (existing && mode === 'ask') {
            return this._ask({ action: 'storeCue', slot, no: cueNo, cueName: existing.name, seqName: seq.name, options },
                `Cue ${cueNo} already exists: type Store Cue ${cueNo} Seq ${slot} Merge or Overwrite`) && 'ask';
        }

        const content = { ...this._contentFromEntries(entries), effects };
        if (existing && mode === 'merge') {
            this._mergeInto(existing, content);
        } else if (existing) {
            Object.assign(existing, content);
        } else {
            seq.cues.push({ no: cueNo, name: `Cue ${cueNo}`, trig: 'go', time: 0, fade: 0, delay: 0, ...content });
            this._sort(seq);
        }
        this._changed(slot);
        if (typeof Playback !== 'undefined') {
            Playback.cueChanged(slot, { stored: cueNo });
            Playback.lastUsed = slot;
        }
        const { time, fade, delay } = options.times || {};
        if (options.name || options.times) this.updateCue(slot, cueNo, { time, fade, delay, name: options.name });
        return cueNo;
    }

    _mergeInto(cue, content) {
        const merged = this._mergeEffects(cue, content);
        const map = this._channelMap(cue);
        this._channelMap(content).forEach((v, k) => map.set(k, v));
        Object.assign(cue, this._fromChannelMap(map), { effects: merged });
    }

    mergeValues(slot, no, entries) {
        const cue = this.getCue(slot, no);
        if (!cue) return false;
        this._mergeInto(cue, { ...this._contentFromEntries(entries), effects: [] });
        this._changed(slot);
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return true;
    }

    cuesWith(pool, slot) {
        return Object.values(this._all()).reduce((n, seq) => n + (seq.cues || []).filter(cue => (cue.links || []).some(l => l.pool === pool && l.slot === Number(slot))).length, 0);
    }

    updateCue(slot, no, changes = {}) {
        const seq = this.get(slot);
        const cue = this.getCue(slot, no);
        if (!seq || !cue) throw new Error(`Cue ${no} does not exist`);
        const oldNo = cue.no;

        if (changes.no !== undefined) {
            const n = SequencesCore.cleanNo(changes.no);
            if (!n) throw new Error('Invalid cue number');
            if (n !== cue.no && this.getCue(slot, n)) throw new Error(`Cue ${n} already exists`);
            SequencesCore._setNo(cue, n);
            this._sort(seq);
        }
        if (changes.name !== undefined) {
            const name = String(changes.name).trim();
            if (name) cue.name = name;
        }
        const seconds = SequencesCore._seconds;
        const before = SequencesCore.runsOver(cue);
        SequencesCore._setTimes(cue, changes);
        if (changes.spread !== undefined) cue.spread = SequencesCore._cleanSpread(changes.spread);
        else if (!before && !cue.spread && SequencesCore.runsOver(cue)) cue.spread = SequencesCore._cleanSpread({ direction: 'selection', refs: this.pickedFor(cue) });
        if (!cue.spread) delete cue.spread;
        if (changes.fades !== undefined) {
            const fades = Object.fromEntries(Object.entries(changes.fades || {})
                .filter(([k, v]) => SequencesCore.featureGroupsOf(k).length && v !== null && v !== '' && Number.isFinite(Number(v)))
                .map(([k, v]) => [k, seconds(v)]));
            if (Object.keys(fades).length) cue.fades = fades; else delete cue.fades;
        }
        if (changes.trig !== undefined && SequencesCore.TRIGGERS.some(t => t.key === changes.trig)) cue.trig = changes.trig;

        this._changed(slot);
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot, { renumbered: cue.no !== oldNo ? new Map([[oldNo, cue.no]]) : null });
        return cue;
    }

    static _seconds(v) {
        return Math.max(0, Math.min(3600, Number(v) || 0));
    }

    static _setTimes(cue, times) {
        ['time', 'fade'].filter(key => times[key] !== undefined).forEach(key => {
            const [from, to] = [].concat(times[key]).map(SequencesCore._seconds);
            cue[key] = from;
            if (to !== undefined && to !== from) cue[`${key}To`] = to; else delete cue[`${key}To`];
        });
        if (times.delay !== undefined) cue.delay = SequencesCore._seconds(times.delay);
        return cue;
    }

    static withTimes(cue, times) {
        const { fades, ...rest } = cue;
        return SequencesCore._setTimes(times.fade === undefined ? { ...cue } : rest, times);
    }

    pickedFor(cue) {
        const fids = SequencesCore.fidsOfCue(cue);
        return Programmer.selection.filter(ref => fids.includes(FixturePatch.fidOf(ref)));
    }

    removeCue(slot, no) {
        return this.removeCues(slot, no).length > 0;
    }

    removeCues(slot, from, to = from) {
        const gone = this.cuesBetween(slot, from, to);
        if (!gone.length) return [];
        const seq = this.get(slot);
        seq.cues = seq.cues.filter(cue => !gone.includes(cue));
        this._changed(slot);
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return gone.map(cue => cue.no);
    }

    removeLink(slot, no, pool, presetSlot) {
        const cue = this.getCue(slot, no);
        if (!cue) return false;
        cue.links = (cue.links || []).filter(l => !(l.pool === pool && l.slot === Number(presetSlot)));
        this._changed(slot);
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return true;
    }

    removeValues(slot, no, fid, attribute = null) {
        const cue = this.getCue(slot, no);
        if (!cue) return false;
        cue.values = (cue.values || []).filter(v => !(v.fid === Number(fid) && (!attribute || v.attribute === attribute)));
        this._changed(slot);
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return true;
    }

    removeEffect(slot, no, effectId) {
        const cue = this.getCue(slot, no);
        if (!cue) return false;
        cue.effects = (cue.effects || []).filter(e => e.id !== effectId);
        this._changed(slot);
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return true;
    }

    static programmerEffects({ selectedOnly = false, groups = null } = {}) {
        const allowed = groups && groups.flatMap(k => Pools.getType(k).featureGroups);
        const fits = (e) => !allowed || allowed.includes(e.attribute === EffectsStore.RAINBOW ? 'Color'
            : PatchManager.getTarget(e.fids[0])?.type.attributes[e.attribute]?.featureGroup);
        return Effects.list().filter(e => e.running && e.fids.length && fits(e)).map(e => {
            const { id, fids, slots, direction, running, group, ...def } = e;
            const stored = { id, fids: [...fids], slots: slots ? [...slots] : null, direction: direction || 'selection', def: JSON.parse(JSON.stringify(def)) };
            if (!selectedOnly) return stored;
            const mine = fids.filter(ref => Programmer.isSelected(ref));
            return mine.length === fids.length ? stored : SequencesCore._withFixtures(stored, mine);
        }).filter(e => e.fids.length);
    }

    static _withFixtures(cueEffect, refs) {
        const { fids, slots } = FixtureGrid.order(refs, cueEffect.direction || 'selection');
        return { ...cueEffect, fids, slots };
    }

    _mergeEffects(cue, content) {
        const written = this._channelMap(content);
        const out = [];
        (cue.effects || []).forEach(old => {
            const same = content.effects.find(e => e.id === old.id);
            if (same) return;
            const attribute = SequencesCore.effectOf(old).attribute;
            const taken = old.fids.filter(ref => {
                const target = PatchManager.getTarget(ref);
                if (!target) return false;
                const channels = EffectsStore.channelsOf(target, attribute).map(e => e.channel);
                return channels.length > 0 && channels.every(ch => written.has(`${target.fid}\t${ch.key}`));
            });
            const replaced = content.effects.filter(e => SequencesCore.effectOf(e).attribute === attribute).flatMap(e => e.fids);
            const gone = [...taken, ...replaced];
            const fids = gone.length ? PatchManager.combineRefs(old.fids, gone, 'remove') : old.fids;
            if (fids.length) out.push(fids.length === old.fids.length ? old : SequencesCore._withFixtures(old, fids));
        });
        content.effects.forEach(e => {
            const old = (cue.effects || []).find(o => o.id === e.id);
            out.push(old ? SequencesCore._withFixtures(e, PatchManager.combineRefs(old.fids, e.fids, 'add')) : e);
        });
        return out;
    }

    static effectOf(cueEffect) {
        return Effects.get(cueEffect.id) || cueEffect.def || {};
    }

    static cueEffectChannels(cue) {
        const out = [];
        (cue.effects || []).forEach(cueEffect => {
            const { attribute } = SequencesCore.effectOf(cueEffect);
            cueEffect.fids.forEach((ref, index) => {
                const target = PatchManager.getTarget(ref);
                if (!target) return;
                EffectsStore.channelsOf(target, attribute).forEach(({ channel: ch, fn, attribute: own }) => {
                    out.push({ key: `${target.fid}\t${ch.key}`, fid: target.fid, channelKey: ch.key, attribute: own, fnIndex: fn.index, fx: { cueEffect, index } });
                });
            });
        });
        return out;
    }

    rename(names) {
        Object.values(this._all()).forEach(seq => (seq.cues || []).forEach(cue => {
            if (cue.values) cue.values = FixturePatch.renamedValues(cue.values, names);
            if (cue.links) cue.links = FixturePatch.renamedValues(cue.links, names);
            if (cue.effects) cue.effects = cue.effects.map(e => EffectsStore.withRefs(e, FixturePatch.renamedRefs(e.fids, names))).filter(e => e.fids.length);
            if (cue.spread?.refs) cue.spread.refs = FixturePatch.renamedRefs(cue.spread.refs, names);
        }));
        this._changed();
    }

    freezePreset(pool, slot) {
        const presets = new Map();
        Object.values(this._all()).forEach(seq => (seq.cues || []).forEach(cue => (cue.links || []).forEach(l => {
            if (l.pool !== pool || l.slot !== Number(slot)) return;
            const live = SequencesCore._liveValues(l, presets);
            l.values = l.values.map(v => {
                const now = live.get(v.channelKey);
                return now ? { channelKey: v.channelKey, attribute: now.attribute, fnIndex: now.fnIndex, raw: now.raw } : v;
            });
        })));
    }

    _contentFromEntries(entries) {
        const values = [];
        const links = new Map();
        entries.forEach(e => {
            const v = { channelKey: e.channelKey, attribute: e.attribute, fnIndex: e.fnIndex, raw: e.raw };
            const src = e.src;
            const preset = src && typeof Pools !== 'undefined' ? Pools.getSlot(src.pool, src.slot) : null;
            if (preset && preset.values) {
                const key = `${src.pool}|${src.slot}|${e.fid}`;
                if (!links.has(key)) links.set(key, { pool: src.pool, slot: src.slot, fid: e.fid, values: [] });
                links.get(key).values.push(v);
            } else {
                values.push({ fid: e.fid, ...v });
            }
        });
        return { values, links: [...links.values()] };
    }

    _channelMap(cue) {
        const map = new Map();
        (cue.links || []).forEach(l => l.values.forEach(v => {
            map.set(`${l.fid}\t${v.channelKey}`, { kind: 'link', pool: l.pool, slot: l.slot, fid: l.fid, ...v });
        }));
        (cue.values || []).forEach(v => map.set(`${v.fid}\t${v.channelKey}`, { kind: 'value', ...v }));
        return map;
    }

    _fromChannelMap(map) {
        const values = [];
        const links = new Map();
        map.forEach(e => {
            const v = { channelKey: e.channelKey, attribute: e.attribute, fnIndex: e.fnIndex, raw: e.raw };
            if (e.kind === 'link') {
                const key = `${e.pool}|${e.slot}|${e.fid}`;
                if (!links.has(key)) links.set(key, { pool: e.pool, slot: e.slot, fid: e.fid, values: [] });
                links.get(key).values.push(v);
            } else {
                values.push({ fid: e.fid, ...v });
            }
        });
        return { values, links: [...links.values()] };
    }

    static _liveValues({ pool, slot, fid }, presets) {
        const place = `${pool}|${slot}`;
        if (!presets.has(place)) {
            const item = Pools.getSlot(pool, slot);
            presets.set(place, item && item.values ? { item, byFid: PoolsCore.valuesByFid(item), lights: new Map() } : null);
        }
        const preset = presets.get(place);
        if (!preset) return new Map();
        if (!preset.lights.has(fid)) preset.lights.set(fid, new Map(Pools.resolveValues(preset.item, [fid], preset.byFid).map(v => [v.channelKey, v])));
        return preset.lights.get(fid);
    }

    resolveCue(cue, presets = new Map()) {
        const out = new Map();
        (cue.links || []).forEach(l => {
            const live = SequencesCore._liveValues(l, presets);
            l.values.forEach(v => {
                const hit = live.get(v.channelKey);
                const src = hit || v;
                out.set(`${l.fid}\t${v.channelKey}`, {
                    fid: l.fid, channelKey: v.channelKey, attribute: src.attribute, fnIndex: src.fnIndex, raw: src.raw,
                    link: { pool: l.pool, slot: l.slot, live: !!hit }
                });
            });
        });
        (cue.values || []).forEach(v => out.set(`${v.fid}\t${v.channelKey}`, { ...v, link: null }));
        return out;
    }

    trackedState(slot, index) {
        const seq = this.get(slot);
        const out = new Map();
        if (!seq || index < 0 || index >= seq.cues.length) return out;
        const from = this.settingsOf(slot).tracking ? 0 : index;
        const presets = new Map();
        for (let i = from; i <= index; i++) {
            const cue = seq.cues[i];
            this.resolveCue(cue, presets).forEach((v, k) => out.set(k, { ...v, cueNo: cue.no }));
            SequencesCore.cueEffectChannels(cue).forEach(({ key, fx, ...e }) => {
                const base = out.get(key);
                const fnIndex = base && base.attribute === e.attribute ? base.fnIndex : e.fnIndex;
                out.set(key, { cueNo: cue.no, ...base, ...e, fnIndex, fx });
            });
        }
        return out;
    }

    effectChannels() {
        const out = new Set();
        const add = (cueEffects) => SequencesCore.cueEffectChannels({ effects: cueEffects }).forEach(e => out.add(e.key));
        const runtime = typeof Playback !== 'undefined' ? Playback.runtimeJSON() : this.runtime;
        Object.entries(runtime || {}).forEach(([slot, run]) => {
            if (run.releasing || run.index < 0) return;
            this.trackedState(slot, run.index).forEach((entry, key) => { if (entry.fx) out.add(key); });
        });
        add(Effects.list().filter(e => e.running));
        return out;
    }

    playbackOf(slot) {
        if (typeof Playback !== 'undefined') return Playback.runtimeJSON()[String(slot)] || null;
        return this.runtime[String(slot)] || null;
    }

    isRunning(slot) {
        const p = this.playbackOf(slot);
        return !!p && !p.releasing;
    }

    runtimeJSON() {
        return typeof Playback !== 'undefined' ? Playback.runtimeJSON() : {};
    }

    hydrateCues(changes) {
        const all = this._all();
        Object.entries(changes).forEach(([slot, change]) => {
            if (!change) { delete all[slot]; return; }
            const { cues = [], ...head } = all[slot] || {};
            const known = new Map(cues.map(cue => [cue.no, cue]));
            all[slot] = { ...(change.head || head), cues: change.cues.map(cue => (typeof cue === 'number' ? known.get(cue) : cue)) };
        });
    }

    hydrateRuntime(rt = {}) {
        this.runtime = rt || {};
        this._emit('runtime', {});
    }

    hydrateValues({ full = false, set = [], del = [] } = {}) {
        if (full) this._output.clear();
        del.forEach(([fid, key]) => {
            const m = this._output.get(fid);
            if (!m) return;
            m.delete(key);
            if (!m.size) this._output.delete(fid);
        });
        set.forEach(([fid, key, attribute, fnIndex, raw, slot]) => {
            let m = this._output.get(fid);
            if (!m) { m = new Map(); this._output.set(fid, m); }
            m.set(key, { attribute, fnIndex, raw, slot });
        });
        this._emit('values', {});
    }

    outputOf(fid, channelKey) {
        if (typeof Playback !== 'undefined') {
            const v = Playback.snapshotValues().get(`${fid}\t${channelKey}`);
            return v ? { attribute: v[2], fnIndex: v[3], raw: v[4], slot: v[5] } : null;
        }
        return this._output.get(Number(fid))?.get(channelKey) || null;
    }

    hasOutput(fid) {
        return (this._output.get(Number(fid))?.size || 0) > 0;
    }

    resolveRaw(fixture, channel) {
        if (Programmer.isChannelProgrammed(fixture.fid, channel.key)) return Programmer.resolveRaw(fixture, channel);
        const v = this.outputOf(fixture.fid, channel.key);
        return v ? v.raw : channel.default;
    }

    _fail(message) {
        if (typeof Pools !== 'undefined') Pools.fail(message);
        else console.warn(`Sequences: ${message}`);
        return false;
    }

    _ask(request, otherwise) {
        if (typeof this.uiRequest !== 'function' || this.uiRequest(request) !== false) return true;
        return this._fail(otherwise);
    }

    _changed(slot = null) {
        this._emit('changed', { slot });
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
            try { cb(event, data); } catch (e) { console.error('Sequences listener error:', e); }
        });
    }
}

const Sequences = new SequencesCore();
globalThis.Sequences = Sequences;
globalThis.SequencesCore = SequencesCore;
if (typeof module !== 'undefined') module.exports = Sequences;
