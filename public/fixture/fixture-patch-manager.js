/*
 * FixturePatchManager (global `PatchManager`): the fixture type library plus
 * the patch (add / replace types, patch, unpatch, change FID or address).
 */

class FixturePatchManager {
    constructor() {
        this._types = {};
        this._fixtures = new Map();
        this._listeners = [];
        /* (before, after) => done: moves the data of a light to its new type or mode. */
        this.onSwap = null;
    }

    static typeKeyFor(type) {
        return `${type.manufacturer}_${type.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    }

    addType(type) {
        const key = FixturePatchManager.typeKeyFor(type);
        const replacing = !!this._types[key];
        this._types[key] = type;

        if (replacing) {
            this._fixtures.forEach((f, fid) => {
                if (f.typeKey === key) this._fixtures.set(fid, this._createPatch({ ...f.toJSON() }));
            });
        }

        this._emit('typesChanged', { key });
        if (replacing) this._emit('patchChanged', {});
        return key;
    }

    getType(key) {
        return this._types[key] || null;
    }

    getTypes() {
        return Object.entries(this._types).map(([key, type]) => ({ key, type }));
    }

    removeType(key) {
        if ([...this._fixtures.values()].some(f => f.typeKey === key)) return false;
        delete this._types[key];
        this._emit('typesChanged', { key });
        return true;
    }

    isTypeUsed(key) {
        return [...this._fixtures.values()].some(f => f.typeKey === key);
    }

    _createPatch({ typeKey, ...entry }) {
        const type = this._types[typeKey];
        if (!type) throw new Error(`Unknown fixture type "${typeKey}"`);
        return new FixturePatch({ ...entry, typeKey, type });
    }

    patch({ typeKey, modeName, count = 1, fid = null, universe = null, address = null, name = null }) {
        const type = this._types[typeKey];
        if (!type) return { fixtures: [], errors: [`Unknown fixture type "${typeKey}"`] };
        const mode = type.modes.find(m => m.name === modeName) || type.modes[0];
        if (!mode) return { fixtures: [], errors: ['Fixture type has no DMX modes'] };

        const footprint = Math.max(1, mode.footprint);
        let nextFid = fid ?? this.nextFreeFid();
        let pos = (universe && address) ? { universe, address } : this.nextFreeAddress(footprint);

        const fixtures = [];
        const errors = [];
        const baseName = (name || type.shortName || type.name).trim();
        const numbered = !name || count > 1;
        const firstNumber = numbered ? this._highestNameNumber(baseName) + 1 : 1;

        for (let i = 0; i < count; i++) {
            while (this._fixtures.has(nextFid)) nextFid++;
            if (pos.address + footprint - 1 > 512) pos = { universe: pos.universe + 1, address: 1 };

            const patch = this._createPatch({
                fid: nextFid,
                name: numbered ? `${baseName} ${firstNumber + i}` : baseName,
                typeKey,
                modeName: mode.name,
                universe: pos.universe,
                address: pos.address
            });

            const clash = this.findCollisions(patch);
            if (clash.length) errors.push(`FID ${nextFid} @ ${patch.addressString} overlaps ${clash.map(c => c.fid).join(', ')}`);

            this._fixtures.set(nextFid, patch);
            fixtures.push(patch);

            nextFid++;
            pos = { universe: pos.universe, address: pos.address + footprint };
        }

        this._sort();
        this._emit('patchChanged', { added: fixtures.map(f => f.fid) });
        return { fixtures, errors };
    }

    _highestNameNumber(baseName) {
        let highest = 0;
        this._fixtures.forEach(f => {
            if (!String(f.name).startsWith(`${baseName} `)) return;
            const rest = f.name.slice(baseName.length + 1);
            if (/^\d+$/.test(rest)) highest = Math.max(highest, Number(rest));
        });
        return highest;
    }

    /*
     * Many lights at once, told as one change: new ones and other data for patched
     * ones. A light without an address keeps its own or gets the next free one.
     * With `only` all other lights are unpatched.
     */
    place(entries, { only = false } = {}) {
        const wanted = new Set(entries.map(e => e.fid));
        const removed = only ? [...this._fixtures.keys()].filter(fid => !wanted.has(fid)) : [];
        removed.forEach(fid => this._fixtures.delete(fid));

        let done = null;
        const waiting = [];
        const put = (entry) => {
            const current = this._fixtures.get(entry.fid);
            const patch = this._createPatch(entry);
            if (current && this.onSwap && (patch.typeKey !== current.typeKey || patch.modeName !== current.modeName)) done = this.onSwap(current, patch);
            this._fixtures.set(patch.fid, patch);
        };
        entries.forEach(entry => {
            const next = { ...(this._fixtures.get(entry.fid)?.toJSON() || {}), ...entry };
            if (next.universe && next.address) put(next); else waiting.push(next);
        });
        let at = waiting.length ? this.nextFreeAddress() : null;
        waiting.forEach(entry => {
            const size = Math.max(1, this._createPatch({ ...entry, universe: 1, address: 1 }).footprint);
            if (at.address + size - 1 > 512) at = { universe: at.universe + 1, address: 1 };
            put({ ...entry, ...at });
            at = { universe: at.universe, address: at.address + size };
        });

        this._sort();
        this._emit('patchChanged', { added: [...wanted] });
        if (done) done();
        return { removed, unpatched: waiting.map(e => e.fid) };
    }

    updateFixture(fid, changes) {
        const current = this._fixtures.get(fid);
        if (!current) return null;
        const next = { ...current.toJSON(), ...changes };

        if (next.fid !== fid && this._fixtures.has(next.fid)) throw new Error(`FID ${next.fid} is already used`);

        const patch = this._createPatch(next);
        const swapped = patch.typeKey !== current.typeKey || patch.modeName !== current.modeName;
        const done = swapped && this.onSwap ? this.onSwap(current, patch) : null;
        this._fixtures.delete(fid);
        this._fixtures.set(patch.fid, patch);
        this._sort();

        this._emit('patchChanged', { updated: patch.fid, previousFid: fid });
        if (done) done();
        return patch;
    }

    removeFixture(fid) {
        if (!this._fixtures.delete(fid)) return;
        this._emit('patchChanged', { removed: fid });
    }

    clearPatch() {
        this._fixtures.clear();
        this._emit('patchChanged', {});
    }

    getFixture(fid) {
        return this._fixtures.get(Number(fid)) || null;
    }

    getAllFixtures() {
        return [...this._fixtures.values()];
    }

    /* A fixture (101) or one of its cells ("101.3"). */
    getTarget(ref) {
        const r = FixturePatch.parseRef(ref);
        const fixture = r && this._fixtures.get(r.fid);
        if (!fixture) return null;
        return r.cell === null ? fixture : fixture.getCell(r.cell);
    }

    /* Every fixture split into its cells, fixtures without cells as they are. */
    getAllUnits() {
        return this.getAllFixtures().flatMap(f => (f.cells.length ? f.cells : [f]));
    }

    /* Is this fixture / cell in the list: itself, through its fixture or with all of its cells? */
    refsCover(refs, target) {
        return refs.includes(target.ref)
            || (!!target.parent && refs.includes(target.parent.ref))
            || (target.cells.length > 0 && target.cells.every(c => refs.includes(c.ref)));
    }

    /*
     * Changes a list of refs ('replace' | 'add' | 'remove' | 'toggle'). A fixture
     * and its cells are never in the list together: adding the fixture replaces
     * its cells, taking one cell out of a fixture leaves the other cells.
     */
    combineRefs(current, refs, mode = 'replace') {
        let next = mode === 'replace' ? [] : [...current];
        (Array.isArray(refs) ? refs : [refs]).forEach(ref => {
            const target = this.getTarget(ref);
            if (!target) return;
            const whole = target.parent ? next.indexOf(target.parent.ref) : -1;
            const isIn = this.refsCover(next, target);
            const cellRefs = new Set(target.cells.map(c => c.ref));

            if (mode === 'remove' || (mode === 'toggle' && isIn)) {
                if (whole > -1) next.splice(whole, 1, ...target.parent.cells.map(c => c.ref).filter(r => r !== target.ref));
                else next = next.filter(r => r !== target.ref && !cellRefs.has(r));
            } else if (!isIn) {
                next = next.filter(r => !cellRefs.has(r));
                next.push(target.ref);
            }
        });
        return next;
    }

    get count() {
        return this._fixtures.size;
    }

    _sort() {
        this._fixtures = new Map([...this._fixtures.entries()].sort((a, b) => a[0] - b[0]));
    }

    nextFreeFid() {
        let fid = 1;
        this._fixtures.forEach((_, k) => { if (k >= fid) fid = k + 1; });
        return fid;
    }

    nextFreeAddress(footprint = 1) {
        let universe = 1;
        let address = 1;
        this._fixtures.forEach(f => {
            f.getOccupiedAddresses().forEach(a => {
                if (a.universe > universe || (a.universe === universe && a.address + 1 > address)) {
                    universe = a.universe;
                    address = a.address + 1;
                }
            });
        });
        if (address + footprint - 1 > 512) return { universe: universe + 1, address: 1 };
        return { universe, address };
    }

    findCollisions(patch) {
        const mine = new Set(patch.getOccupiedAddresses().map(a => `${a.universe}.${a.address}`));
        return this.getAllFixtures().filter(f => f.fid !== patch.fid &&
            f.getOccupiedAddresses().some(a => mine.has(`${a.universe}.${a.address}`)));
    }

    /* Every light that shares an address with another one. */
    overlappingFids() {
        const owner = new Map();
        const out = new Set();
        this._fixtures.forEach(f => f.getOccupiedAddresses().forEach(a => {
            const key = a.universe * 1000 + a.address;
            const other = owner.get(key);
            if (other === undefined) owner.set(key, f.fid);
            else if (other !== f.fid) out.add(other).add(f.fid);
        }));
        return out;
    }

    typesToJSON() {
        return JSON.parse(JSON.stringify(this._types));
    }

    toJSON() {
        return this.getAllFixtures().map(f => f.toJSON());
    }

    loadFromShow(showFile) {
        this._types = {};
        this._fixtures = new Map();

        Object.entries(showFile.fixtureTypes || {}).forEach(([key, type]) => {
            if (type && type.modelVersion === GDTFParser.MODEL_VERSION) this._types[key] = type;
            else console.warn(`PatchManager: fixture type "${key}" was saved by an older parser — re-import the .gdtf`);
        });

        (showFile.patch || []).forEach(entry => {
            try {
                const p = this._createPatch(entry);
                this._fixtures.set(p.fid, p);
            } catch (e) {
                console.warn(`PatchManager: could not restore FID ${entry.fid}: ${e.message}`);
            }
        });
        this._sort();

        this._emit('typesChanged', {});
        this._emit('patchChanged', {});
    }

    hydrate({ types = null, patch = null } = {}) {
        if (types) {
            this._types = types;
            this._emit('typesChanged', {});
        }
        if (patch || types) {
            const entries = patch || this.toJSON();
            this._fixtures = new Map();
            entries.forEach(entry => {
                try {
                    const p = this._createPatch(entry);
                    this._fixtures.set(p.fid, p);
                } catch (e) {
                    console.warn(`PatchManager: could not restore FID ${entry.fid}: ${e.message}`);
                }
            });
            this._sort();
            this._emit('patchChanged', {});
        }
    }

    /* Undo / Redo of the patch, the fixture types stay as they are. */
    restorePatch(entries) {
        this.hydrate({ patch: entries });
    }

    on(callback) {
        this._listeners.push(callback);
        return () => { this._listeners = this._listeners.filter(l => l !== callback); };
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('PatchManager listener error:', e); }
        });
    }
}

const PatchManager = new FixturePatchManager();
globalThis.PatchManager = PatchManager;
globalThis.FixturePatchManager = FixturePatchManager;
if (typeof module !== 'undefined') module.exports = PatchManager;
