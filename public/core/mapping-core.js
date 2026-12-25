/*
 * MappingCore (global `Mapping`): stores what every control on the surface
 * (fader, encoder, XY pad, colour map, preset group) is assigned to and
 * executes control commands on the console server. Shared by server and
 * webpage.
 */

class MappingCore {
    constructor() {
        this._listeners = [];
        this._gestures = new Map();
    }

    static get TYPES() {
        return {
            NONE: 'none',
            ATTRIBUTE: 'attribute',
            POSITION: 'position',
            COLOR: 'color',
            WHEEL: 'wheel',
            FIXTURES: 'fixtures',
            PROGRAMMER_KEYS: 'programmerKeys',
            POOL: 'pool',
            CHANNEL_SETS: 'channelSets',
            EXECUTOR: 'executor',
            GRAND_MASTER: 'grandMaster',
            PROGRAMMER_TIME: 'programmerTime',
            SPEED: 'speed'
        };
    }

    get TYPES() { return MappingCore.TYPES; }

    /* How a fader, encoder or XY pad changes several lights. */
    static get MODES() {
        return [
            { key: 'absolute', label: 'Same value for all lights', short: '' },
            { key: 'relative', label: 'Relative: move all, keep the differences', short: 'relative' },
            { key: 'fan', label: 'Fan: first and last light go apart', short: 'fan' },
            { key: 'fanFirst', label: 'Fan from the first light', short: 'fan from first' },
            { key: 'fanMiddle', label: 'Fan from the middle to both ends', short: 'fan from middle' }
        ];
    }

    static modeOf(assignment) {
        return MappingCore.MODES.find(m => m.key === assignment?.mode) || MappingCore.MODES[0];
    }

    static get KEY_SETS() {
        return [
            { key: 'main', label: 'Programmer Keys' },
            { key: 'selection', label: 'Selection Keys' },
            { key: 'off', label: 'Off Keys (per attribute)' },
            { key: 'speed', label: 'Speed Keys (tap tempo)' }
        ];
    }

    static get PROGRAMMER_KEYS() {
        return [
            { key: 'store', label: 'Store', color: '#6b1a1a', arms: true },
            { key: 'update', label: 'Update', color: '#6b3a1a' },
            { key: 'make', label: 'Make', color: '#352a5a', arms: true },
            { key: 'delete', label: 'Delete', color: '#3d2a2a', arms: true },
            { key: 'label', label: 'Label', color: '#2a2a3d', arms: true },
            { key: 'move', label: 'Move', color: '#2a3d3a', arms: true },
            { key: 'copy', label: 'Copy', color: '#2a3d3a', arms: true },
            { key: 'color', label: 'Slot Color', color: '#46304a', arms: true },
            { key: 'inside', label: 'Inside', color: '#1f3a55', arms: true },
            { key: 'storeOptions', label: 'Store Options', color: '#4a2020' },
            { key: 'selectAll', label: 'Select All' },
            { key: 'clearSelection', label: 'Clear Selection' },
            { key: 'clear', label: 'Clear Programmer' },
            { key: 'knockOut', label: 'Knock Out', color: '#3d2a2a' },
            { key: 'highlight', label: 'Highlight' },
            { key: 'prev', label: '< Prev' },
            { key: 'next', label: 'Next >' },
            { key: 'undo', label: 'Undo', color: '#3d3420' },
            { key: 'redo', label: 'Redo', color: '#3d3420' },
            { key: 'blind', label: 'Blind', color: '#1d3a63' },
            { key: 'blackout', label: 'Blackout', color: '#4a1212' },
            { key: 'park', label: 'Park', color: '#4d2150' },
            { key: 'unpark', label: 'Unpark', color: '#4d2150' }
        ];
    }

    static get SELECTION_KEYS() {
        return [
            { key: 'prev', label: '< Prev' },
            { key: 'stepAll', label: 'Group Again' },
            { key: 'next', label: 'Next >' },
            { key: 'odd', label: 'Odd' },
            { key: 'even', label: 'Even' },
            { key: 'reverse', label: 'Reverse' },
            { key: 'shuffle', label: 'Shuffle' },
            { key: 'invert', label: 'Invert' },
            { key: 'selectAll', label: 'Select All' },
            { key: 'clearSelection', label: 'Clear Selection' },
            { key: 'highlight', label: 'Highlight' },
            { key: 'lowlight', label: 'Lowlight' },
            { key: 'solo', label: 'Solo' }
        ];
    }

    /* "Off" of an attribute group: the preset pools say which attributes belong together. */
    static get OFF_KEYS() {
        return PoolsCore.TYPES.filter(t => t.featureGroups)
            .map(t => ({ key: `off${t.short}`, label: `${t.short} Off`, color: t.color, featureGroups: t.featureGroups }));
    }

    /* Tap, half, double and stop for every speed group. */
    static get SPEED_KEYS() {
        const colors = { A: '#5a4800', B: '#1d3a63', C: '#5b1f4f', D: '#2d4a22' };
        return SpeedGroups.KEYS.flatMap(k => [
            { key: `tap${k}`, label: `Tap ${k}`, color: colors[k], speed: k },
            { key: `half${k}`, label: `${k} ÷ 2`, color: colors[k] },
            { key: `double${k}`, label: `${k} × 2`, color: colors[k] },
            { key: `audio${k}`, label: `${k} from Audio`, color: colors[k] }
        ]);
    }

    static keysOf(set) {
        if (set === 'speed') return MappingCore.SPEED_KEYS;
        if (set === 'selection') return MappingCore.SELECTION_KEYS;
        if (set === 'off') return [...MappingCore.OFF_KEYS, ...MappingCore.PROGRAMMER_KEYS.filter(k => k.key === 'knockOut' || k.key === 'clear')];
        return MappingCore.PROGRAMMER_KEYS;
    }

    _memory() {
        const show = FGMShowHandler.getShowFile();
        show.memory = show.memory || {};
        return show.memory;
    }

    _controls() {
        const memory = this._memory();
        const mapping = memory.mapping = memory.mapping || {};
        if (!mapping.controls) mapping.controls = {};
        return mapping.controls;
    }

    controlValues() {
        const memory = this._memory();
        if (!memory.controlValues || typeof memory.controlValues !== 'object') memory.controlValues = {};
        return memory.controlValues;
    }

    get(locationId) {
        if (!locationId) return null;
        const a = this._controls()[String(locationId)];
        return a && a.type !== MappingCore.TYPES.NONE ? a : null;
    }

    set(locationId, assignment) {
        const controls = this._controls();
        if (!assignment || assignment.type === MappingCore.TYPES.NONE) delete controls[String(locationId)];
        else controls[String(locationId)] = assignment;
        this._emit('mapping', { locationId });
    }

    moveLocation(oldId, newId) {
        if (!oldId || !newId || oldId === newId) return;
        [this._controls(), this.controlValues()].forEach(store => {
            if (store[oldId]) {
                store[newId] = store[oldId];
                delete store[oldId];
            }
        });
        this._emit('mapping', { locationId: newId });
    }

    remove(locationId) {
        delete this._controls()[String(locationId)];
        delete this.controlValues()[String(locationId)];
        this._emit('mapping', { locationId });
    }

    /* A sequence got another slot: its executor faders go with it. */
    relinkSequence(swap) {
        let changed = false;
        [...Object.values(this._controls()), ...Object.values(this._memory().inputs || {})].forEach(a => {
            if (a.type !== MappingCore.TYPES.EXECUTOR && a.type !== 'executorKey') return;
            const next = swap(a.slot);
            if (next !== a.slot) { a.slot = next; changed = true; }
        });
        if (changed) this._emit('mapping', {});
    }

    applyControl(keyword, locationId, values) {
        if (!locationId) return false;
        const before = this.controlValues()[String(locationId)];
        this.controlValues()[String(locationId)] = { k: keyword, v: before && before.k === keyword ? { ...before.v, ...values } : values };

        const a = this.get(locationId);
        return a ? Programmer.live(() => this._applyValues(locationId, a, values)) : false;
    }

    _applyValues(locationId, a, values) {
        const T = MappingCore.TYPES;
        const clamp = (v) => Math.max(0, Math.min(1, Number(v) || 0));

        switch (a.type) {
            case T.ATTRIBUTE:
                if (values.value === undefined) return false;
                this._setAttribute(locationId, a, MappingCore.attributeOf(a), clamp(values.value), a.fids && a.fids.length ? a.fids : null);
                return true;
            case T.EXECUTOR:
                if (values.value === undefined) return false;
                Masters.setSequence(a.slot, clamp(values.value));
                return true;
            case T.GRAND_MASTER:
                if (values.value === undefined) return false;
                Masters.setGrandMaster(clamp(values.value));
                return true;
            case T.PROGRAMMER_TIME:
                if (values.value === undefined) return false;
                Masters.setProgrammerTime(clamp(values.value) * MastersCore.MAX_PROGRAMMER_TIME);
                return true;
            case T.SPEED:
                if (values.value === undefined) return false;
                return Speed.set(a.group, Math.round(clamp(values.value) * SpeedGroups.FADER_BPM));
            case T.WHEEL:
                if (values.value === undefined) return false;
                Programmer.setAttribute(a.attribute, clamp(values.value));
                return true;
            case T.POSITION:
                if (values.pan !== undefined) this._setAttribute(locationId, a, 'Pan', clamp(values.pan));
                if (values.tilt !== undefined) this._setAttribute(locationId, a, 'Tilt', clamp(values.tilt));
                return true;
            case T.COLOR:
                this._applyColor(values, this.controlValues()[String(locationId)].v);
                return true;
            default:
                return false;
        }
    }

    /* Attribute of a control: its own, or the one tapped in the fixture sheet. */
    static get CHOSEN() { return '*'; }

    static attributeOf(assignment) {
        return assignment.attribute === MappingCore.CHOSEN ? Programmer.attribute : assignment.attribute;
    }

    static get GESTURE_PAUSE_MS() { return 1500; }

    /* How far a light is moved by a fan: 0 = stays, first and last are always 2 apart. */
    static _weight(mode, index, count) {
        if (count < 2) return 0;
        const t = index / (count - 1);
        if (mode === 'fanFirst') return 2 * t;
        if (mode === 'fanMiddle') return 2 * Math.abs(2 * t - 1);
        return mode === 'fan' ? 2 * t - 1 : 0;
    }

    /* The straight line through the values of all lights: { slope, base }. */
    static _line(points) {
        const mean = (key) => points.reduce((n, p) => n + p[key], 0) / points.length;
        const w = mean('weight'), v = mean('norm');
        const spread = points.reduce((n, p) => n + (p.weight - w) ** 2, 0);
        const slope = spread > 0 ? points.reduce((n, p) => n + (p.weight - w) * (p.norm - v), 0) / spread : 0;
        return { slope, base: v - slope * w };
    }

    static _points(attribute, fids, mode, read) {
        return Programmer.channelsFor(attribute, fids).map(({ fixture, channel, fn, index, count }) => ({
            key: `${fixture.fid}\t${channel.key}`,
            norm: FixtureProgrammer.normIn(fn, read(fixture, channel)),
            weight: MappingCore._weight(mode, index, count)
        }));
    }

    /*
     * Where a control has to stand for the values on stage, null without lights. A
     * fan control stands in the middle when all lights have the same value.
     */
    static controlNorm(assignment, attribute, read) {
        const mode = MappingCore.modeOf(assignment).key;
        const points = MappingCore._points(attribute, assignment.fids && assignment.fids.length ? assignment.fids : null, mode, read);
        if (!points.length) return null;
        const { slope, base } = MappingCore._line(points);
        return Math.max(0, Math.min(1, mode.startsWith('fan') ? 0.5 + slope : base));
    }

    /*
     * Relative and fan start from the values the lights had when the control was
     * grabbed. So a light that reached its limit finds back to its old distance
     * when the control goes back.
     */
    _setAttribute(locationId, assignment, attribute, value, fids = null) {
        const mode = MappingCore.modeOf(assignment).key;
        if (mode === 'absolute') return Programmer.setAttribute(attribute, value, fids);

        const id = `${locationId}|${attribute}`;
        const now = Date.now();
        const read = Programmer.stageReader();
        const points = MappingCore._points(attribute, fids, mode, read);
        if (!points.length) return 0;
        const old = this._gestures.get(id);
        const goesOn = !!old && old.mode === mode && now - old.at < MappingCore.GESTURE_PAUSE_MS
            && old.points.length === points.length
            && points.every((p, i) => p.key === old.points[i].key && Math.abs(p.norm - old.written.get(p.key)) < 0.005);
        const gesture = goesOn ? old : { mode, points, line: MappingCore._line(points), written: new Map() };
        gesture.at = now;
        this._gestures.set(id, gesture);

        const { line } = gesture;
        const wanted = new Map(gesture.points.map(p => [p.key, mode === 'relative'
            ? p.norm + (value - line.base)
            : line.base + p.weight * (value - 0.5)]));
        return Programmer.setComputed(attribute, fids, (fixture, ch, fn) => {
            const norm = Math.max(0, Math.min(1, wanted.get(`${fixture.fid}\t${ch.key}`) ?? 0));
            gesture.written.set(`${fixture.fid}\t${ch.key}`, norm);
            return FixturePatch.normToRaw(fn, norm);
        });
    }

    /*
     * Only the channels in `c` are written, e.g. { w } leaves red, green and blue
     * alone. A colour wheel and lights that mix with white need the whole colour
     * (`full`).
     */
    _applyColor(c, full = c) {
        const norm = (v) => Math.max(0, Math.min(255, Number(v) || 0)) / 255;
        const mode = FGMShowHandler.getShowFile().settings?.colorMix || 'direct';
        const extra = [[['ColorAdd_W'], c.w], [['ColorAdd_A', 'ColorAdd_RY'], c.a], [['ColorAdd_UV'], c.u]];
        const own = { r: c.r, g: c.g, b: c.b };
        const hasRgb = Object.values(own).some(v => v !== undefined);
        const whole = { r: norm(full.r), g: norm(full.g), b: norm(full.b) };

        Programmer.getSelectedFixtures().forEach(f => {
            const fids = [f.ref];
            const set = (attribute, level) => Programmer.setAttribute(attribute, level, fids);
            extra.forEach(([attributes, v]) => {
                const attribute = v !== undefined && attributes.find(a => f.hasAttribute(a));
                if (attribute) set(attribute, norm(v));
            });
            if (!hasRgb) return;
            const levels = ColorMix.levels(f, whole, mode);
            if (levels.wheel) { Programmer.setChannelSet(levels.wheel.attribute, levels.wheel.set, fids); return; }
            const direct = mode === 'direct' || ColorMix.systemOf(f) === 'sub';
            const untouched = new Set(!direct ? [] : Object.entries(own).filter(([, v]) => v === undefined)
                .flatMap(([k]) => [...ColorMix.ADDITIVE[k], ColorMix.SUBTRACTIVE[k]]));
            Object.entries(levels).forEach(([attribute, level]) => { if (!untouched.has(attribute)) set(attribute, level); });
        });
    }

    programmerKey(key) {
        switch (key) {
            case 'selectAll': Programmer.selectAll(); break;
            case 'clearSelection': Programmer.clearSelection(); break;
            case 'clear': {
                const released = Effects.releaseAll();
                if (released && !Programmer.hasValues()) break;
                Programmer.clear();
                break;
            }
            case 'knockOut': {
                const refs = Programmer.knockOut();
                if (!refs.length) Pools.fail('Knock Out: select lights first');
                else Effects.releaseFixtures(refs);
                break;
            }
            case 'highlight': Programmer.toggleHighlight(); break;
            case 'lowlight': Programmer.toggleIsolate('low'); break;
            case 'solo': Programmer.toggleIsolate('solo'); break;
            case 'blackout':
                Masters.setBlackout();
                if (Masters.blackout && Park.note()) Pools.info(`Blackout: ${Park.note()}`);
                break;
            case 'park':
            case 'unpark': this.park(key === 'park'); break;
            case 'blind': this.blind(); break;
            case 'update': {
                const result = ProgrammerUpdate.run();
                if (result.error) Pools.fail(result.error); else Pools.info(result.message);
                break;
            }
            case 'next': Programmer.step(1); break;
            case 'prev': Programmer.step(-1); break;
            case 'stepAll': if (!Programmer.stepAll()) Pools.fail('Group Again: nobody stepped through a group with Next / Prev'); break;
            case 'storeOptions': Pools.askStoreOptions(); break;
            case 'store':
            case 'make':
            case 'delete':
            case 'label':
            case 'move':
            case 'copy':
            case 'color':
            case 'inside':
                Pools.arm(key);
                break;
            default: {
                if (FixtureProgrammer.PATTERNS.includes(key)) return Programmer.selectPattern(key);
                const speed = /^(tap|half|double)([A-D])$/.exec(key);
                if (speed) return speed[1] === 'tap' ? Speed.tap(speed[2]) !== null : Speed.scale(speed[2], speed[1] === 'half' ? 0.5 : 2);
                const off = MappingCore.OFF_KEYS.find(k => k.key.toLowerCase() === String(key).toLowerCase());
                if (!off) return false;
                this.attributesOff(off.featureGroups);
            }
        }
        return true;
    }

    /* Does the light of a programmer key burn? */
    keyIsOn(key) {
        switch (key) {
            case 'highlight': return Programmer.highlight;
            case 'lowlight': return Programmer.isolate === 'low';
            case 'solo': return Programmer.isolate === 'solo';
            case 'storeOptions': return Pools.hasStoreOptions();
            case 'blackout': return Masters.blackout;
            case 'blind': return !!Programmer.blind;
            case 'park': return Park.fids.length > 0;
            default: return !!Pools.armed && Pools.armed.action === key;
        }
    }

    /* The keys Park and Unpark: for the selected lights. When nothing is selected they show what is parked. */
    park(on) {
        const refs = Programmer.selection;
        if (!refs.length) {
            if (Park.fids.length) Pools.askParked(); else Pools.fail(on ? 'Park: select lights first' : 'Nothing is parked');
            return;
        }
        const count = on ? Park.hold(refs) : Park.release(refs);
        if (!count) { Pools.fail('The selected lights are not parked'); return; }
        const lights = `${count} light${count === 1 ? '' : 's'}`;
        Pools.info(on ? `${lights} parked${Masters.blackout ? ' dark, Blackout is on' : ''}` : `${lights} not parked any more`);
    }

    /* Blind on / off / the other way round. Leaving it puts the programmer on stage, so that is said. */
    blind(on = !Programmer.blind, slot = null, no = null) {
        Programmer.setBlind(on, slot, no);
        const cue = Programmer.blindCue;
        const text = cue ? `Blind: cue ${cue.no} of sequence ${cue.slot}` : on ? 'Blind on: the programmer is not on stage' : `Blind off${Programmer.hasValues() ? ': the programmer is on stage' : ''}`;
        Pools.info(text);
        return text;
    }

    /* Takes attribute groups out of the programmer, values and running effects. */
    attributesOff(featureGroups) {
        const refs = Programmer.selection.length ? [...Programmer.selection] : null;
        const removed = Programmer.clearFeature(featureGroups);
        return Effects.releaseFixtures(refs, featureGroups) + removed;
    }

    channelSet(attribute, setName) {
        if (!Programmer.selection.length) {
            Pools.fail(`${setName}: select fixtures first`);
            return false;
        }
        return Programmer.setChannelSet(attribute, setName) > 0;
    }

    notify(kind = 'mapping') {
        this._emit(kind, { reason: 'server' });
    }

    on(callback) {
        this._listeners.push(callback);
        return () => { this._listeners = this._listeners.filter(l => l !== callback); };
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('Mapping listener error:', e); }
        });
    }
}

const Mapping = new MappingCore();
globalThis.Mapping = Mapping;
globalThis.MappingCore = MappingCore;
if (typeof module !== 'undefined') module.exports = Mapping;
