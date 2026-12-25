/*
 * FGMStageParts: what the objects of the stage (see Scenery) are made of:
 * boxes, tubes and balls for the 3D view.
 *
 * A piece is { shape: 'box' | 'tube' | 'ball', place, at, size, look }: `at` its
 * middle and `size` in the axes of `place`. A tube stands upright, `turned` lays
 * it down. `fine` marks what a simple drawing can leave out.
 */

class FGMStageParts {
    static _known = new WeakMap();

    /* Place of an object: its lower edge is at z. */
    static placeOf({ x, y, z, rz }) {
        return FGMStageView._stagePlace({ x, y, z, rx: 0, ry: 0, rz });
    }

    /* `thing` = an object of the scene, its pieces stay as long as it is not changed. */
    static piecesOf(thing) {
        let list = this._known.get(thing);
        if (!list) {
            const place = this.placeOf(thing);
            list = this[`_${thing.kind}`]?.(thing) || this._box(thing);
            list = list.map(p => ({ shape: 'box', ...p, place: p.turned ? FGMStageView._join({ r: place.r, t: FGMStageView.at(place, p.at) }, p.turned) : place, at: p.turned ? [0, 0, 0] : p.at }));
            this._known.set(thing, list);
        }
        return list;
    }

    /* How much of the light a surface gives back, and its own grey in the dark. */
    static get LOOKS() {
        return {
            metal: { back: 0.55, grey: 0.24 }, deck: { back: 0.5, grey: 0.15 }, side: { back: 0.25, grey: 0.1 },
            cloth: { back: 0.8, grey: 0.17 }, skin: { back: 0.7, grey: 0.34 }, clothes: { back: 0.4, grey: 0.22 }
        };
    }

    static _box({ l, w, h }) {
        return [{ at: [0, 0, h / 2], size: [l, w, h], look: 'side' }];
    }

    static _wall({ l, w, h }) {
        return [{ at: [0, 0, h / 2], size: [l, w, h], look: 'cloth' }];
    }

    static _stage({ l, w, h }) {
        const top = Math.min(0.06, h);
        return [{ at: [0, 0, h - top / 2], size: [l, w, top], look: 'deck' }, ...(h > top ? [{ at: [0, 0, (h - top) / 2], size: [l - 0.06, w - 0.06, h - top], look: 'side' }] : [])];
    }

    /* Four tubes with bars across, along x. */
    static _truss({ l, w, h }) {
        return this._girder(l, w, h).map(({ from, to, thick, fine }) => this._bar(from, to, thick, fine));
    }

    static _tower({ l, w, h }) {
        /* The same standing up. */
        const up = ([x, y, z]) => [z - l / 2, y, x + h / 2];
        const base = { at: [0, 0, 0.01], size: [Math.max(0.6, l * 2), Math.max(0.6, w * 2), 0.02], look: 'metal' };
        return [base, ...this._girder(h, w, l).map(({ from, to, thick, fine }) => this._bar(up(from), up(to), thick, fine))];
    }

    static _girder(length, w, h) {
        const thick = Math.min(0.05, w / 4, h / 4);
        const [y, z] = [w / 2 - thick / 2, h / 2 - thick / 2];
        const corners = [[-y, -z], [y, -z], [y, z], [-y, z]].map(([a, b]) => [a, b + h / 2]);
        const bars = corners.map(([a, b]) => ({ from: [-length / 2, a, b], to: [length / 2, a, b], thick }));
        const fields = Math.max(1, Math.min(40, Math.round(length / Math.max(0.3, Math.max(w, h) * 1.4))));
        for (let i = 0; i <= fields; i++) corners.forEach((c, k) => {
            const next = corners[(k + 1) % 4], x = -length / 2 + thick / 2 + i / fields * (length - thick);
            if (i === 0 || i === fields) bars.push({ from: [x, ...c], to: [x, ...next], thick: thick * 0.6 });
            if (i < fields) {
                const x2 = -length / 2 + thick / 2 + (i + 1) / fields * (length - thick);
                bars.push(i % 2 ? { from: [x, ...next], to: [x2, ...c], thick: thick * 0.45, fine: true } : { from: [x, ...c], to: [x2, ...next], thick: thick * 0.45, fine: true });
            }
        });
        return bars;
    }

    /* A tube between two points. */
    static _bar(from, to, thick, fine = false) {
        const way = to.map((v, k) => v - from[k]), length = Math.hypot(...way), up = way.map(v => v / length);
        const help = Math.abs(up[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        const side = FGMStageEdit._unit(FGMStageEdit._cross(help, up)), other = FGMStageEdit._cross(up, side);
        return {
            shape: 'tube', look: 'metal', at: from.map((v, k) => (v + to[k]) / 2), size: [thick, thick, length], fine,
            turned: { r: [side[0], other[0], up[0], side[1], other[1], up[1], side[2], other[2], up[2]], t: [0, 0, 0] }
        };
    }

    static _person({ l, w, h }) {
        const s = h / 1.75, a = l / 0.5, d = w / 0.3;
        const tube = (x, z, thick, high, look = 'clothes') => ({ shape: 'tube', at: [x * a, 0, z * s], size: [thick * a, thick * d, high * s], look });
        return [
            tube(-0.09, 0.43, 0.14, 0.86), tube(0.09, 0.43, 0.14, 0.86),
            { shape: 'ball', at: [0, 0, 1.14 * s], size: [0.38 * a, 0.24 * d, 0.68 * s], look: 'clothes' },
            tube(-0.21, 1.1, 0.085, 0.6), tube(0.21, 1.1, 0.085, 0.6),
            tube(0, 1.47, 0.1, 0.1, 'skin'),
            { shape: 'ball', at: [0, 0, 1.63 * s], size: [0.17 * a, 0.2 * d, 0.24 * s], look: 'skin' }
        ];
    }

    /* The eight corners around an object. */
    /* How far a line of sight { from, dir } goes until it hits an object from outside, null = misses it. */
    static distanceTo({ x, y, z, rz, l, w, h }, { from, dir }) {
        const a = rz * Math.PI / 180, [c, s] = [Math.cos(a), Math.sin(a)];
        const turned = ([u, v, up]) => [u * c + v * s, v * c - u * s, up];
        const [p, d] = [turned([from[0] - x, from[1] - y, from[2] - z - h / 2]), turned(dir)];
        let [near, far] = [-Infinity, Infinity];
        for (const [k, size] of [l, w, h].entries()) {
            if (Math.abs(d[k]) < 1e-9) { if (Math.abs(p[k]) > size / 2) return null; continue; }
            const ends = [-1, 1].map(side => (side * size / 2 - p[k]) / d[k]);
            [near, far] = [Math.max(near, Math.min(...ends)), Math.min(far, Math.max(...ends))];
        }
        return near <= far && near > 0 ? near : null;
    }

    static cornersOf(thing) {
        const place = this.placeOf(thing);
        return Array.from({ length: 8 }, (_, i) => FGMStageView.at(place, [((i & 1) - 0.5) * thing.l, (((i >> 1) & 1) - 0.5) * thing.w, ((i >> 2) & 1) * thing.h]));
    }
}

globalThis.FGMStageParts = FGMStageParts;
