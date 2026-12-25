/*
 * FGMStageEdit: what the 3D view does with lights: slides and turns the
 * selected ones and points moving heads at a place on the stage. While
 * something is dragged only this screen shows it, letting go sends it to the
 * console once.
 */

class FGMStageEdit {
    /* The lights (or with `things` the stage objects) that are being dragged: { from: Map(fid → place), to: Map, anchor, middle, things }, null = none. */
    static drag = null;
    /* Lights the last aim did not reach. */
    static missed = [];
    static _aim = null;
    static _busy = false;
    static _next = null;

    static get AXES() { return { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }; }

    /* ---- lines of sight: { from, dir } ---- */

    static _dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

    static _cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

    static _unit(a) { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }

    /* Where a line of sight goes through a plane, null when it never does. */
    static onPlane({ from, dir }, point, normal) {
        const slope = this._dot(dir, normal);
        if (Math.abs(slope) < 1e-4) return null;
        const t = this._dot(point.map((v, k) => v - from[k]), normal) / slope;
        return t > 0 && t < 500 ? from.map((v, k) => v + dir[k] * t) : null;
    }

    /* How far along an axis through `point` a line of sight comes closest to it, null when it looks along the axis. */
    static alongAxis({ from, dir }, point, axis) {
        const d = this._unit(dir), w = point.map((v, k) => v - from[k]);
        const b = this._dot(axis, d), rest = 1 - b * b;
        return rest < 0.003 ? null : (b * this._dot(d, w) - this._dot(axis, w)) / rest;
    }

    /* ---- slide and turn ---- */

    /* The places keep the order of `fids`. */
    static begin(fids, anchorFid = null, things = false) {
        const scene = FGMStageView.scene();
        const known = new Map(things ? scene.things.map(({ id, x, y, z, rz }) => [id, { x, y, z, rx: 0, ry: 0, rz }]) : scene.lights.map(l => [l.fid, l.stage]));
        const from = new Map(fids.filter(fid => known.has(fid)).map(fid => [fid, known.get(fid)]));
        if (!from.size) return false;
        const places = [...from.values()];
        const middle = ['x', 'y', 'z'].map(k => places.reduce((n, s) => n + s[k], 0) / places.length);
        this.drag = { from, to: from, anchor: from.get(anchorFid) || places[0], middle, things };
        return true;
    }

    /* `way` in metres. The light that was grabbed lands on the raster, the others keep their distance to it. */
    static slide(way, step = 0) {
        const { from, anchor } = this.drag;
        const [dx, dy, dz] = ['x', 'y', 'z'].map((k, i) => {
            if (!step) return Math.round(way[i] * 100) / 100;
            if (Math.abs(way[i]) < step / 2) return 0;
            return Math.round((anchor[k] + way[i]) / step) * step - anchor[k];
        });
        this._show(new Map([...from].map(([fid, s]) => [fid, this._clean({ ...s, x: s.x + dx, y: s.y + dy, z: s.z + dz })])));
        return [dx, dy, dz];
    }

    /* Turns the lights as a group, with `each` every light where it hangs. */
    static turn(axis, degrees, step = 0, each = false) {
        const { from, middle } = this.drag;
        const by = step ? Math.round(degrees / step) * step : Math.round(degrees);
        const turned = FGMStageView._rotation(axis, by);
        this._show(new Map([...from].map(([fid, s]) => {
            const { r } = FGMStageView._join(turned, { r: FGMStageView._stagePlace(s).r, t: [0, 0, 0] });
            const at = [s.x, s.y, s.z];
            const [x, y, z] = each ? at : FGMStageView.at(turned, at.map((v, k) => v - middle[k])).map((v, k) => v + middle[k]);
            return [fid, this._clean({ x, y, z, ...this.anglesOf(r) })];
        })));
        return by;
    }

    /* Hanging lights stand, standing ones hang. */
    static async flip(fids) {
        if (!this.begin(fids)) return;
        this._show(new Map([...this.drag.from].map(([fid, s]) => [fid, this._clean({ ...s, rx: s.rx + (s.rx > 0 ? -180 : 180) })])));
        await this.commit();
    }

    /* The three angles of a rotation, made of turns around x, then y, then z. */
    static anglesOf(m) {
        const angle = (a) => a * 180 / Math.PI;
        const flat = Math.abs(m[6]) < 0.99999;
        return {
            rx: angle(flat ? Math.atan2(m[7], m[8]) : Math.atan2(-m[6] * m[1], m[4])),
            ry: angle(Math.asin(Math.max(-1, Math.min(1, -m[6])))),
            rz: angle(flat ? Math.atan2(m[3], m[0]) : 0)
        };
    }

    static _clean(stage) {
        const round = (v) => Math.round(v * 1000) / 1000 || 0;
        const angle = (v) => { const a = round(((v % 360) + 540) % 360 - 180); return a === -180 ? 180 : a; };
        return { x: round(stage.x), y: round(stage.y), z: round(stage.z), rx: angle(stage.rx), ry: angle(stage.ry), rz: angle(stage.rz) };
    }

    static _show(to) {
        this.drag.to = to;
        this._preview(this.drag.things, to);
    }

    static _preview(things, places) {
        if (things) FGMStageView.previewThings(places); else FGMStageView.preview(places);
    }

    static cancel() {
        const { things } = this.drag || {};
        this.drag = null;
        this._preview(things, null);
    }

    static async commit() {
        const { from, to, things } = this.drag || {};
        this.drag = null;
        const moved = to ? [...to].filter(([fid, s]) => JSON.stringify(s) !== JSON.stringify(from.get(fid))) : [];
        try {
            if (moved.length && things) await Scenery.change(moved.map(([id, { x, y, z, rz }]) => ({ id, x, y, z, rz })));
            else if (moved.length) await PatchTools.setPlaces(moved.map(([fid, stage]) => ({ fid, stage })));
        } finally {
            /* Somebody can already drag again. */
            if (!this.drag) this._preview(things, null);
        }
    }

    /* ---- point moving heads at something ---- */

    /*
     * The heads of a light: { pan, tilt, path }, pan / tilt = part that turns or null,
     * path = the parts from the light to where the head shines.
     */
    static _heads(fixture) {
        const whole = Programmer.isSelected(fixture.fid);
        const found = new Map();
        const walk = (part, before) => {
            const path = [...before, part];
            if (part.beam && (whole || part.cell === null || Programmer.isSelected(fixture.getCell(part.cell + 1)?.ref))) {
                const pan = path.findLast(p => p.pan.length) || null, tilt = path.findLast(p => p.tilt.length) || null;
                if (pan || tilt) {
                    const key = tilt || pan;
                    if (!found.has(key)) found.set(key, { pan, tilt, paths: [] });
                    found.get(key).paths.push(path);
                }
            }
            part.children.forEach(c => walk(c, path));
        };
        walk(FGMStageView._planOf(fixture), []);
        /* Of many pixels in a head the middle one points. */
        return [...found.values()].map(({ pan, tilt, paths }) => ({ pan, tilt, path: paths[Math.floor(paths.length / 2)] }));
    }

    /* Where the head is and shines with these angles. */
    static _beamAt(head, place, pan, tilt) {
        let here = place;
        head.path.forEach(part => {
            here = FGMStageView._join(here, part.local);
            if (part === head.pan) here = FGMStageView._join(here, FGMStageView._rotation('z', pan));
            if (part === head.tilt) here = FGMStageView._join(here, FGMStageView._rotation('x', tilt));
        });
        return { from: here.t, to: FGMStageView.turn(here.r, [0, 0, -1]) };
    }

    /* The function a pan or tilt channel uses now and the angles it can reach on the stage. */
    static _axis(fixture, read, attribute, part) {
        const channel = part && part[attribute.toLowerCase()].map(key => fixture.getChannel(key)).find(Boolean);
        const fn = channel && fixture.pickFunction(channel, attribute, read);
        if (!fn) return null;
        const [a, b] = [fn.physicalFrom, fn.physicalTo];
        return {
            low: Math.min(a, b), high: Math.max(a, b), attribute, keys: part[attribute.toLowerCase()],
            now: FGMStageView._degrees(fixture, read, attribute, part[attribute.toLowerCase()]),
            physical: (angle) => ((attribute === 'Pan' ? fixture.invertPan : fixture.invertTilt) ? a + b - angle : angle)
        };
    }

    /* Moves the angles in small steps until the head points at the target: { pan, tilt, off } (off in degrees). */
    static _refine(head, place, target, pan, tilt) {
        const q = [pan, tilt];
        const miss = (p, t) => {
            const { from, to } = this._beamAt(head, place, p, t);
            const want = this._unit(target.map((v, k) => v - from[k]));
            return to.map((v, k) => v - want[k]);
        };
        let e = miss(...q);
        for (let i = 0; i < 12 && Math.hypot(...e) > 1e-5; i++) {
            const h = 0.02;
            const jp = head.pan ? miss(q[0] + h, q[1]).map((v, k) => (v - e[k]) / h) : [0, 0, 0];
            const jt = head.tilt ? miss(q[0], q[1] + h).map((v, k) => (v - e[k]) / h) : [0, 0, 0];
            const [a, b, d] = [this._dot(jp, jp) + 1e-8, this._dot(jp, jt), this._dot(jt, jt) + 1e-8];
            const [x, y] = [-this._dot(jp, e), -this._dot(jt, e)];
            const det = a * d - b * b;
            const step = [(d * x - b * y) / det, (a * y - b * x) / det].map(v => Math.max(-40, Math.min(40, v)));
            const next = [q[0] + (head.pan ? step[0] : 0), q[1] + (head.tilt ? step[1] : 0)];
            const after = miss(...next);
            if (Math.hypot(...after) > Math.hypot(...e)) break;
            [q[0], q[1], e] = [next[0], next[1], after];
        }
        return { pan: q[0], tilt: q[1], off: 2 * Math.asin(Math.min(1, Math.hypot(...e) / 2)) * 180 / Math.PI };
    }

    /*
     * The angles that point a head at a target, the shortest way from where it is
     * now. When it cannot get there it goes as near as it can: `reached` false.
     */
    static solve(head, place, target, pan, tilt) {
        const [p0, t0] = [pan ? pan.now : 0, tilt ? tilt.now : 0];
        const starts = [[p0, t0]];
        if (pan && tilt) {
            /* The place before pan turns it: the usual head has two ways to look at a point. */
            let here = place;
            for (const part of head.path) { here = FGMStageView._join(here, part.local); if (part === head.pan) break; }
            const v = this._unit(FGMStageView.at(FGMStageView._back(here), target));
            const lean = Math.acos(Math.max(-1, Math.min(1, -v[2]))) * 180 / Math.PI;
            const side = Math.hypot(v[0], v[1]) > 0.02 ? Math.atan2(-v[0], v[1]) * 180 / Math.PI : p0;
            starts.unshift([side, lean], [side + 180, -lean]);
        }
        const around = [0, 90, 180, 270].flatMap(p => (tilt ? [-60, 60, 150] : [0]).map(t => [pan ? p0 + p : 0, t]));
        const limit = (axis, v) => (axis ? Math.max(axis.low, Math.min(axis.high, v)) : 0);

        let best = null;
        const attempt = ([p, t]) => {
            const r = this._refine(head, place, target, p, t);
            /* A turn more or less looks the same, one of them is the shortest way. */
            const turns = pan ? [-2, -1, 0, 1, 2].map(n => r.pan + n * 360) : [0];
            const tilts = tilt ? [-1, 0, 1].map(n => r.tilt + n * 360) : [0];
            turns.forEach(a => tilts.forEach(b => {
                const at = { pan: limit(pan, a), tilt: limit(tilt, b) };
                const cut = Math.abs(at.pan - a) + Math.abs(at.tilt - b);
                const off = cut > 0.01 ? this._offBy(head, place, target, at) : r.off;
                const cost = (off > 0.02 ? off * 10000 : 0) + Math.abs(at.pan - p0) + Math.abs(at.tilt - t0);
                if (!best || cost < best.cost) best = { ...at, reached: off <= 0.5, cost };
            }));
        };
        starts.forEach(attempt);
        if (!best.reached) around.forEach(attempt);
        return best;
    }

    static _offBy(head, place, target, { pan, tilt }) {
        const { from, to } = this._beamAt(head, place, pan, tilt);
        return Math.acos(Math.max(-1, Math.min(1, this._dot(to, this._unit(target.map((v, k) => v - from[k])))))) * 180 / Math.PI;
    }

    /* Collects the selected moving heads and where they point now, at `height` over the floor. */
    static beginAim(height = 0) {
        this.missed = [];
        const scene = FGMStageView.scene().lights;
        const heads = FixturePatch.fidsOf(Programmer.selection).flatMap(fid => {
            const fixture = PatchManager.getFixture(fid), light = scene.find(l => l.fid === fid);
            if (!fixture || !light) return [];
            const read = FGMFixtureViewer.reader(fixture), place = FGMStageView._stagePlace(light.stage);
            return this._heads(fixture).map(head => {
                const pan = this._axis(fixture, read, 'Pan', head.pan), tilt = this._axis(fixture, read, 'Tilt', head.tilt);
                const { from, to } = this._beamAt(head, place, pan ? pan.now : 0, tilt ? tilt.now : 0);
                const hit = this.onPlane({ from, dir: to }, [0, 0, height], [0, 0, 1]);
                return { fid, head, place, pan, tilt, hit: hit && Math.hypot(hit[0] - from[0], hit[1] - from[1]) < 60 ? hit : from.map((v, k) => v + to[k] * 10) };
            }).filter(h => h.pan || h.tilt);
        });
        this._aim = heads.length ? { heads, middle: [0, 1, 2].map(k => heads.reduce((n, h) => n + h.hit[k], 0) / heads.length) } : null;
        return !!this._aim;
    }

    /* All heads to one point, or with `way` every head that far from where it pointed. */
    static aim(point, way = null) {
        if (!this._aim) return;
        const missed = new Set(), entries = [];
        this._aim.heads.forEach(h => {
            const target = way ? h.hit.map((v, k) => v + way[k]) : point;
            const at = this.solve(h.head, h.place, target, h.pan, h.tilt);
            if (!at.reached) missed.add(h.fid);
            [[h.pan, at.pan], [h.tilt, at.tilt]].forEach(([axis, angle]) => {
                if (!axis) return;
                axis.now = angle;
                axis.keys.forEach(channelKey => entries.push({ fid: h.fid, channelKey, attribute: axis.attribute, physical: Math.round(axis.physical(angle) * 1000) / 1000 }));
            });
        });
        this.missed = [...missed].sort((a, b) => a - b);
        this._send(entries);
    }

    /* The middle of the places the heads pointed at when the aim began. */
    static get middle() {
        return this._aim.middle;
    }

    static endAim() {
        this._aim = null;
    }

    /* One message at a time, of those that pile up only the newest. */
    static _send(entries) {
        if (this._busy) { this._next = entries; return; }
        this._busy = true;
        Promise.resolve(Programmer.setPhysicals(entries)).catch(() => { }).finally(() => {
            this._busy = false;
            const next = this._next;
            this._next = null;
            if (next) this._send(next);
        });
    }
}

globalThis.FGMStageEdit = FGMStageEdit;
