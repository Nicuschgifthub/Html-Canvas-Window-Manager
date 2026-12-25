/*
 * SceneryCore (global `Scenery`): what stands on the stage besides the lights:
 * truss, stage decks, people, walls. Only the 3D view shows it. The console
 * server owns the list, it is saved with the show and part of Undo.
 *
 * An object is { id, kind, x, y, z, rz, l, w, h }: x / y = its middle, z = its
 * lower edge over the floor, rz = turned around in degrees, l / w / h = size
 * (left / right, front / back, up) before it is turned. Metres.
 */

class SceneryCore {
    constructor() {
        this._listeners = [];
    }

    static get KINDS() {
        return [
            { key: 'truss', label: 'Truss', l: 3, w: 0.3, h: 0.3, z: 5 },
            { key: 'tower', label: 'Tower', l: 0.3, w: 0.3, h: 4, z: 0 },
            { key: 'stage', label: 'Stage', l: 8, w: 6, h: 0.8, z: 0 },
            { key: 'wall', label: 'Wall / screen', l: 5, w: 0.1, h: 3, z: 0 },
            { key: 'box', label: 'Box', l: 1, w: 1, h: 1, z: 0 },
            { key: 'person', label: 'Person', l: 0.5, w: 0.3, h: 1.75, z: 0 }
        ];
    }

    static kindOf(key) {
        return SceneryCore.KINDS.find(k => k.key === key) || null;
    }

    static get MAX() { return 500; }

    /* Go on without a gap. */
    static get JOINS() { return ['truss', 'stage', 'wall']; }

    _all() {
        const show = FGMShowHandler.getShowFile();
        show.memory = show.memory || {};
        if (!show.memory.scenery || typeof show.memory.scenery !== 'object') show.memory.scenery = {};
        return show.memory.scenery;
    }

    list() {
        return Object.values(this._all()).sort((a, b) => a.id - b.id);
    }

    get(id) {
        return this._all()[String(id)] || null;
    }

    static _clean({ id, kind, ...o }) {
        const number = (v, low, high) => Math.round(Math.max(low, Math.min(high, Number(v) || 0)) * 1000) / 1000;
        const turned = ((number(o.rz, -1e6, 1e6) % 360) + 540) % 360 - 180;
        return {
            id, kind,
            x: number(o.x, -1000, 1000), y: number(o.y, -1000, 1000), z: number(o.z, -100, 1000), rz: Math.round((turned === -180 ? 180 : turned) * 1000) / 1000,
            l: number(o.l, 0.05, 200), w: number(o.w, 0.05, 200), h: number(o.h, 0.05, 200)
        };
    }

    _put(object) {
        const all = this._all();
        if (Object.keys(all).length >= SceneryCore.MAX) throw new Error(`Not more than ${SceneryCore.MAX} stage objects`);
        const id = Object.keys(all).reduce((n, k) => Math.max(n, Number(k)), 0) + 1;
        all[String(id)] = SceneryCore._clean({ ...object, id });
        return id;
    }

    /* `at` = everything that is not as usual for this kind. Returns the id. */
    add(kind, at = {}) {
        const usual = SceneryCore.kindOf(kind);
        if (!usual) throw new Error(`There is no stage object "${kind}"`);
        const { key, label, ...size } = usual;
        const id = this._put({ x: 0, y: 0, rz: 0, ...size, ...(at || {}), kind });
        this._changed();
        return id;
    }

    /* Where a new one goes near x / y: on the stage deck when there is one, beside others of its kind. */
    placeFor(kind, x, y) {
        const usual = SceneryCore.kindOf(kind), same = this.list().filter(o => o.kind === kind);
        for (let other; (other = same.find(o => Math.abs(o.x - x) < 0.05 && Math.abs(o.y - y) < 0.05));) x = other.x + (other.l + usual.l) / 2 + (SceneryCore.JOINS.includes(kind) ? 0 : 0.3);
        const under = (o) => {
            const a = -o.rz * Math.PI / 180, [dx, dy] = [x - o.x, y - o.y];
            return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= o.l / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= o.w / 2;
        };
        const deck = kind === 'stage' || usual.z ? [] : this.list().filter(o => o.kind === 'stage' && under(o));
        return { x, y, z: Math.max(usual.z, ...deck.map(o => o.z + o.h)) };
    }

    /* [{ id, … }], only what is given changes. */
    change(entries) {
        const all = this._all();
        const list = (Array.isArray(entries) ? entries : []).filter(e => e && all[String(e.id)]);
        list.forEach(e => {
            const old = all[String(e.id)];
            all[String(e.id)] = SceneryCore._clean({ ...old, ...e, id: old.id, kind: old.kind });
        });
        if (list.length) this._changed();
        return list.length;
    }

    /* Copies stand beside the originals: truss, stage and walls go on where the original ends. Returns the new ids. */
    copy(ids) {
        const list = [].concat(ids).map(id => this.get(id)).filter(Boolean);
        if (!list.length) return [];
        const turned = (o) => o.rz * Math.PI / 180;
        /* All of them move the same way, over the whole group. */
        const first = list[0], way = [Math.cos(turned(first)), Math.sin(turned(first))];
        const along = (o) => {
            const half = Math.abs(Math.cos(turned(o) - turned(first))) * o.l / 2 + Math.abs(Math.sin(turned(o) - turned(first))) * o.w / 2;
            const at = o.x * way[0] + o.y * way[1];
            return [at - half, at + half];
        };
        const ends = list.map(along);
        const joins = list.every(o => SceneryCore.JOINS.includes(o.kind));
        const step = Math.max(...ends.map(e => e[1])) - Math.min(...ends.map(e => e[0])) + (joins ? 0 : 0.3);
        const made = list.map(o => this._put({ ...o, x: o.x + way[0] * step, y: o.y + way[1] * step }));
        this._changed();
        return made;
    }

    remove(ids) {
        const all = this._all();
        const gone = [].concat(ids).filter(id => all[String(id)]);
        gone.forEach(id => { delete all[String(id)]; });
        if (gone.length) this._changed();
        return gone.length;
    }

    /*
     * A row of truss that hangs end to end, as { from, to, z, h }: the two ends of
     * all pieces that touch `truss` in the same direction and height.
     */
    rowOf(truss) {
        const a = truss.rz * Math.PI / 180, way = [Math.cos(a), Math.sin(a)];
        const along = (o) => (o.x - truss.x) * way[0] + (o.y - truss.y) * way[1];
        const beside = (o) => Math.abs((o.x - truss.x) * way[1] - (o.y - truss.y) * way[0]);
        const same = (o) => o.kind === 'truss' && Math.abs(o.z - truss.z) < 0.05 && beside(o) < 0.05 && Math.abs(Math.sin((o.rz - truss.rz) * Math.PI / 180)) < 0.01;
        let [low, high] = [-truss.l / 2, truss.l / 2];
        const rest = this.list().filter(o => o.id !== truss.id && same(o));
        for (let grown = true; grown;) {
            grown = false;
            rest.forEach(o => {
                const [from, to] = [along(o) - o.l / 2, along(o) + o.l / 2];
                if (from > high + 0.1 || to < low - 0.1 || (from >= low && to <= high)) return;
                [low, high, grown] = [Math.min(low, from), Math.max(high, to), true];
            });
        }
        const at = (d) => [truss.x + way[0] * d, truss.y + way[1] * d];
        return { from: at(low), to: at(high), z: truss.z, h: truss.h };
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
            try { cb(event, data); } catch (e) { console.error('Scenery listener error:', e); }
        });
    }
}

const Scenery = new SceneryCore();
globalThis.Scenery = Scenery;
globalThis.SceneryCore = SceneryCore;
if (typeof module !== 'undefined') module.exports = Scenery;
