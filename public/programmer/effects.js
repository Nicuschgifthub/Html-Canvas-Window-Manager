class EffectsStore {
    constructor() {
        this._listeners = [];
        this._counter = 0;
    }

    static get WAVES() {
        return ['sine', 'triangle', 'ramp', 'saw', 'square', 'random'];
    }

    static get RAINBOW() { return 'Rainbow'; }

    static get GROUP_FIELDS() {
        return ['bpm', 'speedGroup', 'spread', 'wings', 'blocks', 'groups', 'steps', 'stepCurve', 'fids', 'slots', 'direction', 'running', 'preset', 'name', 'color'];
    }

    static get TEMPLATES() {
        return [
            {
                key: 'dimmer-sine', label: 'Dimmer Wave',
                build: () => [{ name: 'Dimmer Wave', attribute: 'Dimmer', wave: 'sine', mode: 'absolute', low: 0, high: 1, bpm: 30, spread: 1 }]
            },
            {
                key: 'dimmer-chase', label: 'Dimmer Chase',
                build: () => [{ name: 'Dimmer Chase', attribute: 'Dimmer', wave: 'square', mode: 'absolute', low: 0, high: 1, bpm: 30, spread: 1, duty: 0 }]
            },
            {
                key: 'dimmer-random', label: 'Dimmer Random',
                build: () => [{ name: 'Dimmer Random', attribute: 'Dimmer', wave: 'random', mode: 'absolute', low: 0, high: 1, bpm: 120, spread: 1 }]
            },
            {
                key: 'circle', label: 'Position Circle',
                build: () => [
                    { name: 'Circle Pan', attribute: 'Pan', wave: 'sine', mode: 'relative', size: 0.2, bpm: 20, spread: 0, phase: 0 },
                    { name: 'Circle Tilt', attribute: 'Tilt', wave: 'sine', mode: 'relative', size: 0.2, bpm: 20, spread: 0, phase: 0.25 }
                ]
            },
            {
                key: 'figure8', label: 'Position Figure 8',
                build: () => [
                    { name: 'Figure 8 Pan', attribute: 'Pan', wave: 'sine', mode: 'relative', size: 0.25, bpm: 15, spread: 0, phase: 0 },
                    { name: 'Figure 8 Tilt', attribute: 'Tilt', wave: 'sine', mode: 'relative', size: 0.15, bpm: 15, rate: 2, spread: 0, phase: 0.25 }
                ]
            },
            {
                key: 'pan-wave', label: 'Pan Wave',
                build: () => [{ name: 'Pan Wave', attribute: 'Pan', wave: 'sine', mode: 'relative', size: 0.3, bpm: 20, spread: 1 }]
            },
            {
                key: 'tilt-wave', label: 'Tilt Wave',
                build: () => [{ name: 'Tilt Wave', attribute: 'Tilt', wave: 'sine', mode: 'relative', size: 0.3, bpm: 20, spread: 1 }]
            },
            {
                key: 'rainbow', label: 'Rainbow',
                build: () => [{ name: 'Rainbow', attribute: EffectsStore.RAINBOW, wave: 'ramp', mode: 'absolute', low: 0, high: 1, bpm: 12, spread: 1 }]
            },
            { key: 'phaser', label: 'Phaser from presets…', build: null },
            { key: 'custom', label: 'Custom attribute…', build: null }
        ];
    }

    static channelsOf(target, attribute, read = null) {
        const of = (a) => target.getChannelsForAttribute(a)
            .map(channel => ({ channel, fn: target.pickFunction(channel, a, read), attribute: a })).filter(e => e.fn && e.fn.attribute === a);
        if (attribute !== EffectsStore.RAINBOW) return of(attribute);
        const levels = ColorMix.levels(target, { r: 1, g: 0, b: 0 }, EffectsStore.colorMode());
        return levels.wheel ? of(levels.wheel.attribute) : Object.keys(levels).flatMap(of);
    }

    static colorMode() {
        return FGMShowHandler.getShowFile().settings?.colorMix || 'direct';
    }

    static supports(target, attribute) {
        return attribute === EffectsStore.RAINBOW ? ColorMix.systemOf(target) !== null : target.hasAttribute(attribute);
    }

    static rainbowRaw(target, { channel, fn, attribute }, hue) {
        const levels = ColorMix.levels(target, ColorMix.hsv(hue - Math.floor(hue)), EffectsStore.colorMode());
        if (levels.wheel) return levels.wheel.attribute === attribute ? levels.wheel.raw : null;
        return levels[attribute] === undefined ? null : FixturePatch.normToRaw(fn, levels[attribute]);
    }

    static stepValues(step, ref) {
        if (step.values) return step.values[ref] || step.values[FixturePatch.fidOf(ref)] || {};
        const item = Pools.getSlot(step.pool, step.slot);
        const target = PatchManager.getTarget(ref);
        if (!item || !item.values || !target) return {};
        const out = {};
        Pools.resolveValues(item, [ref]).forEach(v => {
            const ch = target.root.getChannel(v.channelKey);
            const fn = ch && (ch.functions[v.fnIndex] || ch.functions[0]);
            if (fn && out[v.attribute] === undefined) out[v.attribute] = FixtureProgrammer.normIn(fn, v.raw);
        });
        return out;
    }

    static lightPoints(effect) {
        if (effect.wave !== 'steps' || !Array.isArray(effect.steps)) return null;
        const n = effect.steps.length;
        const curve = EffectCurve.TRANSITIONS.includes(effect.stepCurve) ? effect.stepCurve : 'smooth';
        return (effect.fids || []).map(ref => effect.steps.map((step, i) => ({ pos: i / n, value: EffectsStore.stepValues(step, ref)[effect.attribute], curve }))
            .filter(p => p.value !== undefined));
    }

    static stepLabel(step) {
        const lights = Object.keys(step.values || {}).length;
        if (step.values) return `${step.name ? `${step.name}, ` : ''}${lights} light${lights === 1 ? '' : 's'}`;
        return Pools.getSlot(step.pool, step.slot)?.name || `${Pools.getType(step.pool)?.short || 'Preset'} ${step.slot} (empty)`;
    }

    static _stepAttributes(steps) {
        const out = new Set();
        steps.forEach(step => {
            if (step.values) Object.values(step.values).forEach(v => Object.keys(v).forEach(a => out.add(a)));
            else {
                const item = Pools.getSlot(step.pool, step.slot);
                (item?.values || []).forEach(v => out.add(v.attribute));
                Object.values(item?.global || {}).forEach(list => list.forEach(v => out.add(v.attribute)));
            }
        });
        return [...out].filter(a => a !== 'NoFeature');
    }

    static _cleanSteps(steps) {
        return (Array.isArray(steps) ? steps : []).filter(s => s && (s.values || (Pools.getType(s.pool)?.featureGroups !== undefined && Number(s.slot) > 0)))
            .map(s => (s.values ? { ...(s.name ? { name: String(s.name) } : {}), values: JSON.parse(JSON.stringify(s.values)) } : { pool: s.pool, slot: Number(s.slot) }));
    }

    static programmerStep() {
        const values = {};
        Programmer.getEntries().forEach(e => {
            const fn = PatchManager.getFixture(e.fid).getChannel(e.channelKey).functions[e.fnIndex];
            const place = Programmer.selection.find(ref => PatchManager.getTarget(ref)?.fid === e.fid && PatchManager.getTarget(ref).channels.some(c => c.key === e.channelKey)) ?? e.fid;
            const light = values[place] = values[place] || {};
            if (fn && light[e.attribute] === undefined) light[e.attribute] = FixtureProgrammer.normIn(fn, e.raw);
        });
        return Object.keys(values).length ? { values } : null;
    }

    createPhaser(steps, fids, { name = null, bpm = 30, curve = 'smooth', spread = 0, preset = null, direction = 'selection' } = {}) {
        const clean = EffectsStore._cleanSteps(steps);
        const attributes = EffectsStore._stepAttributes(clean);
        if (clean.length < 2 || !attributes.length) throw new Error('A phaser needs two steps or more with values');
        const slot = this._openPreset(preset);
        const drafts = attributes.map(attribute => ({ name: name || `Phaser ${slot}`, attribute, wave: 'steps', mode: 'absolute', low: 0, high: 1, bpm, spread, steps: clean, stepCurve: curve }));
        return this.create(drafts, fids, { running: fids.length > 0, preset: slot, direction });
    }

    setSteps(id, steps) {
        const lead = this.get(id);
        const clean = EffectsStore._cleanSteps(steps);
        const wanted = EffectsStore._stepAttributes(clean);
        if (!lead || clean.length < 2 || !wanted.length) throw new Error('A phaser needs two steps or more with values');
        const list = this.list();
        const members = this.groupOf(lead);
        const group = lead.group || (wanted.length > 1 ? this._newId() : null);
        const kept = members.filter(e => wanted.includes(e.attribute));
        const at = list.indexOf(members[0]);
        const made = wanted.filter(a => !kept.some(e => e.attribute === a)).map(attribute => ({ ...JSON.parse(JSON.stringify(lead)), id: this._newId(), attribute }));
        for (let i = list.length - 1; i >= 0; i--) if (members.includes(list[i])) list.splice(i, 1);
        const next = [...kept, ...made];
        next.forEach(e => { e.group = group; e.wave = 'steps'; e.steps = JSON.parse(JSON.stringify(clean)); });
        list.splice(at, 0, ...next);
        this._changed();
        return next[0].id;
    }

    addProgrammerStep(id) {
        const lead = this.get(id);
        const step = EffectsStore.programmerStep();
        if (!lead || !step) throw new Error('The programmer is empty');
        return this.setSteps(id, [...(lead.steps || []), step]);
    }

    copyCurve(fromId, toId) {
        const from = this.get(fromId);
        const to = this.get(toId);
        if (!from || !to || from.wave === 'steps' || to.wave === 'steps') return false;
        this.update(toId, { wave: from.wave, duty: from.duty, points: from.points ? from.points.map(p => ({ ...p })) : null });
        return true;
    }

    list() {
        const show = (typeof FGMShowHandler !== 'undefined' && FGMShowHandler) ? FGMShowHandler.getShowFile() : null;
        if (!show) return [];
        show.memory = show.memory || {};
        if (!Array.isArray(show.memory.effects)) show.memory.effects = [];
        const list = show.memory.effects;
        if (list.some(e => !e.preset)) this._assignPresets(list);
        return list;
    }

    _assignPresets(list) {
        const used = new Set(list.filter(e => e.preset).map(e => e.preset));
        let next = 1;
        list.forEach(e => {
            if (e.preset) return;
            const mate = e.group && list.find(o => o.group === e.group && o.preset);
            if (mate) { e.preset = mate.preset; return; }
            while (used.has(next)) next++;
            e.preset = next;
            used.add(next);
        });
    }

    presetEffects(slot) {
        return this.list().filter(e => e.preset === Number(slot));
    }

    preset(slot) {
        return this.presetEffects(slot)[0] || null;
    }

    nextFreePreset() {
        const used = new Set(this.list().map(e => e.preset));
        let n = 1;
        while (used.has(n)) n++;
        return n;
    }

    _openPreset(wanted) {
        return wanted && !this.preset(wanted) ? Number(wanted) : this.nextFreePreset();
    }

    applyToSelection(slot, selection) {
        const lead = this.preset(slot);
        if (!lead || !selection.length) return null;
        const inside = selection.every(ref => {
            const target = PatchManager.getTarget(ref);
            return !!target && PatchManager.refsCover(lead.fids, target);
        });
        const fids = PatchManager.combineRefs(lead.fids, selection, inside ? 'remove' : 'add');
        this.setFixtures(lead.id, fids);
        this.update(lead.id, { running: fids.length > 0 });
        return inside ? 'removed' : 'added';
    }

    rename(names) {
        this.list().forEach(e => Object.assign(e, EffectsStore.withRefs(e, FixturePatch.renamedRefs(e.fids, names))));
        this._changed();
    }

    static withRefs(effect, refs) {
        if (refs.length === effect.fids.length) return { ...effect, fids: refs };
        return { ...effect, ...FixtureGrid.order(refs, effect.direction || 'selection') };
    }

    static allSteps() {
        const inCues = Object.values(Sequences.all()).flatMap(seq => seq.cues || []).flatMap(cue => (cue.effects || []).map(e => ({ ...e.def, fids: e.fids })));
        const steps = new Map();
        [...Effects.list(), ...inCues].forEach(({ fids, steps: list }) => (list || []).forEach(step => {
            steps.set(step, [...new Set([...(steps.get(step) || []), ...fids])]);
        }));
        return steps;
    }

    static renameSteps(names) {
        EffectsStore.allSteps().forEach((_, step) => { if (step.values) step.values = FixturePatch.renamedKeys(step.values, names); });
    }

    static copySteps(from, to) {
        const names = new Map([[from, to]]);
        EffectsStore.allSteps().forEach((_, step) => {
            if (!step.values) return;
            const mine = Object.entries(step.values).filter(([ref]) => FixturePatch.fidOf(ref) === from);
            if (mine.length) step.values = { ...step.values, ...JSON.parse(JSON.stringify(FixturePatch.renamedKeys(Object.fromEntries(mine), names))) };
        });
    }

    static stepsWith(pool, slot) {
        return [...EffectsStore.allSteps()].filter(([step]) => !step.values && step.pool === pool && step.slot === Number(slot));
    }

    static relinkSteps(pool, swap) {
        EffectsStore.allSteps().forEach((_, step) => { if (!step.values && step.pool === pool) step.slot = swap(step.slot); });
    }

    static freezeSteps(pool, slot) {
        const item = Pools.getSlot(pool, slot);
        EffectsStore.stepsWith(pool, slot).forEach(([step, fids]) => {
            const lights = fids.length ? fids : PatchManager.getAllFixtures().map(f => f.fid);
            const values = lights.map(ref => [ref, EffectsStore.stepValues(step, ref)]).filter(([, v]) => Object.keys(v).length);
            delete step.pool;
            delete step.slot;
            step.name = item.name;
            step.values = Object.fromEntries(values);
        });
    }

    get(id) {
        return this.list().find(e => e.id === id) || null;
    }

    groupOf(effect) {
        return effect.group ? this.list().filter(e => e.group === effect.group) : [effect];
    }

    _newId() {
        return `fx${Date.now().toString(36)}${(this._counter++).toString(36)}`;
    }

    create(drafts, fids, { running = true, direction = 'selection', preset = null } = {}) {
        const group = drafts.length > 1 ? this._newId() : null;
        const slot = this._openPreset(preset);
        const { fids: ordered, slots } = this._order(fids, direction);
        const created = drafts.map(draft => ({
            id: this._newId(),
            group,
            low: 0, high: 1, size: 0.2, phase: 0, spread: 1, duty: 0.5, wings: 1, blocks: 1, groups: 0, bpm: 60, rate: 1, speedGroup: null,
            ...draft,
            fids: ordered,
            slots,
            direction,
            preset: slot,
            running: running && ordered.length > 0
        }));
        this.list().push(...created);
        this._changed();
        return created;
    }

    copyPreset(from, to) {
        const lead = this.preset(from);
        const drafts = this.presetEffects(from).map(({ id, group, fids, slots, running, preset, direction, ...def }) => ({
            ...JSON.parse(JSON.stringify(def)), name: PoolsCore.copyName(def.name)
        }));
        return this.create(drafts, [], { running: false, direction: lead.direction || 'selection', preset: to });
    }

    update(id, changes) {
        const effect = this.get(id);
        if (!effect) return;
        const groupChanges = {};
        const own = {};
        Object.entries(changes).forEach(([k, v]) => {
            if (EffectsStore.GROUP_FIELDS.includes(k)) groupChanges[k] = v; else own[k] = v;
        });
        Object.assign(effect, own);
        if (Object.keys(groupChanges).length) {
            this.groupOf(effect).forEach(e => {
                Object.entries(groupChanges).forEach(([k, v]) => { e[k] = Array.isArray(v) ? JSON.parse(JSON.stringify(v)) : v; });
            });
        }
        this._changed();
    }

    _order(fids, direction) {
        if (typeof FixtureGrid === 'undefined') return { fids: [...fids], slots: null };
        return FixtureGrid.order(fids, direction);
    }

    setFixtures(id, fids, direction = null) {
        const effect = this.get(id);
        if (!effect) return;
        const dir = direction || effect.direction || 'selection';
        const { fids: ordered, slots } = this._order(fids, dir);
        this.update(id, { fids: ordered, slots, direction: dir });
    }

    reorderFromGrid() {
        let changed = false;
        const seen = new Set();
        this.list().forEach(e => {
            if (!e.direction || e.direction === 'selection') return;
            const key = e.group || e.id;
            if (seen.has(key)) return;
            seen.add(key);
            const { fids, slots } = this._order(e.fids, e.direction);
            this.groupOf(e).forEach(g => { g.fids = [...fids]; g.slots = slots ? [...slots] : null; });
            changed = true;
        });
        if (changed) this._changed();
    }

    remove(id) {
        const effect = this.get(id);
        if (!effect) return;
        const ids = new Set(this.groupOf(effect).map(e => e.id));
        const list = this.list();
        for (let i = list.length - 1; i >= 0; i--) if (ids.has(list[i].id)) list.splice(i, 1);
        this._changed();
    }

    toggle(id) {
        const effect = this.get(id);
        if (effect) this.update(id, { running: !effect.running });
    }

    releaseAll() {
        let released = 0;
        this.list().forEach(e => {
            if (!e.running && !e.fids.length) return;
            e.running = false;
            e.fids = [];
            e.slots = null;
            released++;
        });
        if (released) this._changed();
        return released;
    }

    releaseFixtures(refs, featureGroups = null) {
        let released = 0;
        const seen = new Set();
        const inGroups = (e) => e.fids.some(ref => featureGroups.includes(PatchManager.getTarget(ref)?.type.attributes[e.attribute]?.featureGroup))
            || (e.attribute === EffectsStore.RAINBOW && featureGroups.includes('Color'));
        this.list().forEach(e => {
            const key = e.group || e.id;
            if (seen.has(key) || !e.fids.length) return;
            if (featureGroups && !inGroups(e)) return;
            seen.add(key);
            const left = refs ? PatchManager.combineRefs(e.fids, refs, 'remove') : [];
            if (left.length === e.fids.length && left.every((ref, i) => ref === e.fids[i])) return;
            released++;
            this.setFixtures(e.id, left);
            if (!left.length) this.update(e.id, { running: false });
        });
        return released;
    }

    hasApplied() {
        return this.list().some(e => e.fids.length > 0);
    }

    stopAll() {
        this.list().forEach(e => { e.running = false; });
        this._changed();
    }

    isRunningOn(fid, attribute = null) {
        return this.list().some(e => e.running && e.fids.includes(fid) && (!attribute || e.attribute === attribute));
    }

    _changed() {
        this._emit('effects', {});
    }

    notify() {
        this._emit('effects', { reason: 'server' });
    }

    on(callback) {
        this._listeners.push(callback);
        return () => { this._listeners = this._listeners.filter(l => l !== callback); };
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('Effects listener error:', e); }
        });
    }
}

const Effects = new EffectsStore();
if (globalThis.CONSOLE_AUTHORITY && typeof FixtureGrid !== 'undefined') FixtureGrid.on(() => Effects.reorderFromGrid());
globalThis.Effects = Effects;
globalThis.EffectsStore = EffectsStore;
if (typeof module !== 'undefined') module.exports = Effects;
