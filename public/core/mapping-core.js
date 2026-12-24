/*
 * MappingCore (global `Mapping`): stores what every control on the surface
 * (fader, encoder, XY pad, colour map, preset group) is assigned to and
 * executes control commands on the console server. Shared by server and
 * webpage.
 */

class MappingCore {
    constructor() {
        this._listeners = [];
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
            GRAND_MASTER: 'grandMaster'
        };
    }

    get TYPES() { return MappingCore.TYPES; }

    static get PROGRAMMER_KEYS() {
        return [
            { key: 'store', label: 'Store', color: '#6b1a1a' },
            { key: 'make', label: 'Make', color: '#352a5a' },
            { key: 'delete', label: 'Delete', color: '#3d2a2a' },
            { key: 'label', label: 'Label', color: '#2a2a3d' },
            { key: 'move', label: 'Move', color: '#2a3d3a' },
            { key: 'inside', label: 'Inside', color: '#1f3a55' },
            { key: 'selectAll', label: 'Select All' },
            { key: 'clearSelection', label: 'Clear Selection' },
            { key: 'clear', label: 'Clear Programmer' },
            { key: 'highlight', label: 'Highlight' },
            { key: 'prev', label: '< Prev' },
            { key: 'next', label: 'Next >' },
            { key: 'undo', label: 'Undo', color: '#3d3420' },
            { key: 'redo', label: 'Redo', color: '#3d3420' },
            { key: 'blackout', label: 'Blackout', color: '#4a1212' }
        ];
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
        Object.values(this._controls()).forEach(a => {
            if (a.type !== MappingCore.TYPES.EXECUTOR) return;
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
        if (!a) return false;
        const T = MappingCore.TYPES;
        const clamp = (v) => Math.max(0, Math.min(1, Number(v) || 0));

        switch (a.type) {
            case T.ATTRIBUTE:
                if (values.value === undefined) return false;
                Programmer.setAttribute(a.attribute, clamp(values.value), a.fids && a.fids.length ? a.fids : null);
                return true;
            case T.EXECUTOR:
                if (values.value === undefined) return false;
                Masters.setSequence(a.slot, clamp(values.value));
                return true;
            case T.GRAND_MASTER:
                if (values.value === undefined) return false;
                Masters.setGrandMaster(clamp(values.value));
                return true;
            case T.WHEEL:
                if (values.value === undefined) return false;
                Programmer.setAttribute(a.attribute, clamp(values.value));
                return true;
            case T.POSITION:
                if (values.pan !== undefined) Programmer.setAttribute('Pan', clamp(values.pan));
                if (values.tilt !== undefined) Programmer.setAttribute('Tilt', clamp(values.tilt));
                return true;
            case T.COLOR:
                this._applyColor(values, this.controlValues()[String(locationId)].v);
                return true;
            default:
                return false;
        }
    }

    /*
     * Only the channels in `c` are written, e.g. { w } leaves red, green and blue
     * alone. A colour wheel needs the whole colour (`full`) to find the nearest slot.
     */
    _applyColor(c, full = c) {
        const norm = (v) => Math.max(0, Math.min(255, Number(v) || 0)) / 255;
        const hasRgb = c.r !== undefined || c.g !== undefined || c.b !== undefined;

        Programmer.getSelectedFixtures().forEach(f => {
            const fids = [f.ref];
            if (f.hasAttribute('ColorAdd_R') || f.hasAttribute('ColorAdd_G') || f.hasAttribute('ColorAdd_B')) {
                [['ColorAdd_R', c.r], ['ColorAdd_G', c.g], ['ColorAdd_B', c.b], ['ColorAdd_W', c.w], ['ColorAdd_A', c.a], ['ColorAdd_UV', c.u]]
                    .forEach(([attribute, v]) => { if (v !== undefined) Programmer.setAttribute(attribute, norm(v), fids); });
                return;
            }
            if (f.hasAttribute('ColorSub_C') || f.hasAttribute('ColorSub_M') || f.hasAttribute('ColorSub_Y')) {
                [['ColorSub_C', c.r], ['ColorSub_M', c.g], ['ColorSub_Y', c.b]]
                    .forEach(([attribute, v]) => { if (v !== undefined) Programmer.setAttribute(attribute, 1 - norm(v), fids); });
                return;
            }
            if (!hasRgb) return;
            const wheelPick = this._nearestWheelSet(f, { r: full.r || 0, g: full.g || 0, b: full.b || 0 });
            if (wheelPick) Programmer.setChannelSet(wheelPick.attribute, wheelPick.set, fids);
        });
    }

    _nearestWheelSet(fixture, c) {
        const hexToRgb = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
        let best = null;
        ['Color1', 'Color2', 'Color3'].forEach(attribute => {
            fixture.getChannelsForAttribute(attribute).forEach(ch => {
                ch.functions.filter(fn => fn.attribute === attribute && fn.wheel).forEach(fn => {
                    const wheel = fixture.type.wheels[fn.wheel];
                    fn.sets.forEach(set => {
                        const slot = set.wheelSlotIndex ? wheel?.slots[set.wheelSlotIndex - 1] : null;
                        if (!set.name || !slot || !slot.hex) return;
                        if (set.physicalFrom && set.physicalFrom !== 0) return;
                        const [r, g, b] = hexToRgb(slot.hex);
                        const d = (r - c.r) ** 2 + (g - c.g) ** 2 + (b - c.b) ** 2;
                        if (!best || d < best.d) best = { d, attribute, set: set.name };
                    });
                });
            });
        });
        return best;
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
            case 'highlight': Programmer.toggleHighlight(); break;
            case 'blackout': Masters.setBlackout(); break;
            case 'next': Programmer.step(1); break;
            case 'prev': Programmer.step(-1); break;
            case 'store':
            case 'make':
            case 'delete':
            case 'label':
            case 'move':
            case 'inside':
                Pools.arm(key);
                break;
            default:
                return false;
        }
        return true;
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
