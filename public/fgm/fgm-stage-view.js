/*
 * FGMStageView: builds the scene for HCW3DViewerField. Every patched light
 * stands where the patch puts it, with the parts and the light of its fixture
 * type: pan and tilt turn its axes, dimmer, colour, shutter and zoom make its
 * beams. Metres and degrees, x = right, y = to the back, z = up. A light without
 * rotation hangs and shines down.
 */

class FGMStageView {
    static _scene = null;
    static _plans = new WeakMap();
    /* Places of lights that are being dragged on this screen: Map(fid → stage). */
    static _preview = null;
    /* The same for stage objects: Map(id → stage). */
    static _previewThings = null;
    /* Where lights without a place hang: Map(fid → stage). */
    static _parked = new Map();

    static init() {
        const queue = () => this.queueRedraw();
        Programmer.on(queue);
        PatchManager.on(queue);
        Sequences.on(queue);
        Scenery.on(queue);
        DMXOutput.on((event) => { if (event === 'frame') queue(); });
        setInterval(() => ConsoleLink.wantValues(this.wantedRate()), 250);
        this._animate();
    }

    /* Strobes, turning gobos and prisms. */
    static _animate() {
        if (this._scene && this._scene.moves && this.visible()) HCWRender.queueFrame();
        setTimeout(() => this._animate(), 1000 / Math.max(20, this.wantedRate()));
    }

    static _views() {
        return HCWDB.getWindows().filter(w => !w.getHiddenStatus() && w.getContextField() instanceof HCW3DViewerField).map(w => w.getContextField());
    }

    static visible() {
        return this._views().length > 0;
    }

    /* ---- how often the lights get new values, a setting of every 3D window ---- */

    /* The last one is as fast as DMX can be. */
    static get RATES() { return [10, 20, 30, 44]; }

    /* The fastest view on the page decides. Everything else is fine with the slowest. */
    static wantedRate() {
        const slowest = this.RATES[0];
        return Math.max(slowest, ...(document.hidden ? [] : this._views().map(f => Number(f.updateRate) || slowest)));
    }

    static rateText(rate) {
        const dmx = Number(DMXOutput.getSettings().rate) || 30;
        if (rate === this.RATES.at(-1)) return `Every DMX frame (${dmx} per second)`;
        return `${rate} per second${rate > dmx ? ` (DMX makes ${dmx})` : ''}`;
    }

    static async chooseRate(field) {
        const rate = await FGMModal.choose({
            title: 'New light values in this 3D view',
            options: this.RATES.map(value => ({ label: this.rateText(value), value, selected: value === field.updateRate }))
        });
        if (rate) field.updateRate = rate;
    }

    static queueRedraw() {
        this._scene = null;
        if (typeof HCWRender !== 'undefined' && this.visible()) HCWRender.queueFrame();
    }

    /* { lights, things, unplaced, moves }, kept until something changes. `moves` = strobes, turning gobos and prisms need a new picture all the time. */
    static scene() {
        if (!this._scene) {
            const fixtures = PatchManager.getAllFixtures().slice().sort((a, b) => a.fid - b.fid);
            const waiting = fixtures.filter(f => !f.stage);
            /* One that gets a place leaves a gap, the others do not move up. */
            if (waiting.some(f => !this._parked.has(f.fid))) this._parked = new Map(waiting.map((f, i) => [f.fid, this._parking(i, waiting.length)]));
            const lights = fixtures.map(f => this._light(f, this._preview?.get(f.fid) || f.stage || this._parked.get(f.fid)));
            const moves = lights.some(l => l.beams.some(b => b.level > 0 && (b.strobeHz || b.prism?.spin || b.gobos?.some(g => g.spin))));
            this._scene = { lights, things: Scenery.list().map(t => (this._previewThings?.has(t.id) ? { ...t, ...this._previewThings.get(t.id) } : t)), unplaced: waiting.length, moves };
        }
        return this._scene;
    }

    /* Shows lights somewhere else until `places` is null, nobody but this screen sees it. */
    static preview(places) {
        this._preview = places;
        if (!places || !this._scene) { this.queueRedraw(); return; }
        this._scene.lights = this._scene.lights.map(l => {
            const stage = places.get(l.fid);
            if (!stage) return l;
            const turned = ['rx', 'ry', 'rz'].some(k => stage[k] !== l.stage[k]);
            return turned ? this._light(PatchManager.getFixture(l.fid), stage) : this._shifted(l, stage);
        });
    }

    static previewThings(places) {
        this._previewThings = places;
        if (!places || !this._scene) { this.queueRedraw(); return; }
        this._scene.things = this._scene.things.map(t => (places.has(t.id) ? { ...t, ...places.get(t.id) } : t));
    }

    /* A beam that goes somewhere, not a glowing surface. */
    static isNarrow({ angle, glow }) {
        return angle <= 70 && !glow;
    }

    /* A beam shines to `to`, `side` and this are across it. */
    static otherSide({ to, side }) {
        return [to[1] * side[2] - to[2] * side[1], to[2] * side[0] - to[0] * side[2], to[0] * side[1] - to[1] * side[0]];
    }

    /* What a box of a light is drawn with: a yoke is two arms with a bar. */
    static piecesOf({ place, size: [l, w, h], middle, kind }) {
        if (kind !== 'yoke') return [{ place, at: middle, size: [l, w, h] }];
        const z = middle[2], arm = Math.min(0.05, l * 0.15), bar = Math.min(0.06, h * 0.2);
        return [
            { place, at: [-l / 2 + arm / 2, 0, z], size: [arm, w, h] },
            { place, at: [l / 2 - arm / 2, 0, z], size: [arm, w, h] },
            { place, at: [0, 0, z + h / 2 - bar / 2], size: [l, w, bar] }
        ];
    }

    /* The same light a bit further, much quicker than building it again. */
    static _shifted(light, stage) {
        const way = ['x', 'y', 'z'].map((k, i) => stage[k] - light.place[i]);
        const add = (p) => p.map((v, i) => v + way[i]);
        return {
            ...light, stage, place: add(light.place),
            boxes: light.boxes.map(b => ({ ...b, place: { r: b.place.r, t: add(b.place.t) } })),
            beams: light.beams.map(b => ({ ...b, from: add(b.from) }))
        };
    }

    /* Lights without a place hang in rows of ten, one metre apart. */
    static _parking(index, count) {
        const row = Math.floor(index / 10);
        const inRow = Math.min(10, count - row * 10);
        return { x: (index % 10) - (inRow - 1) / 2, y: row * 1.5, z: 4, rx: 0, ry: 0, rz: 0 };
    }

    /* ---- places: { r: 3 x 3 in rows, t: [x, y, z] } ---- */

    static get HERE() { return { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] }; }

    static turn(r, [x, y, z]) {
        return [r[0] * x + r[1] * y + r[2] * z, r[3] * x + r[4] * y + r[5] * z, r[6] * x + r[7] * y + r[8] * z];
    }

    static at(place, point) {
        const p = this.turn(place.r, point);
        return [p[0] + place.t[0], p[1] + place.t[1], p[2] + place.t[2]];
    }

    static _join(a, b) {
        const r = [];
        for (let i = 0; i < 9; i += 3) for (let c = 0; c < 3; c++) r.push(a.r[i] * b.r[c] + a.r[i + 1] * b.r[c + 3] + a.r[i + 2] * b.r[c + 6]);
        return { r, t: this.at(a, b.t) };
    }

    static _back({ r, t }) {
        const back = [r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]];
        return { r: back, t: this.turn(back, t).map(v => -v) };
    }

    static _rotation(axis, degrees) {
        const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
        const r = axis === 'x' ? [1, 0, 0, 0, c, -s, 0, s, c] : axis === 'y' ? [c, 0, s, 0, 1, 0, -s, 0, c] : [c, -s, 0, s, c, 0, 0, 0, 1];
        return { r, t: [0, 0, 0] };
    }

    static _stagePlace({ x, y, z, rx, ry, rz }) {
        const turned = ['z', 'y', 'x'].reduce((m, axis) => this._join(m, this._rotation(axis, { x: rx, y: ry, z: rz }[axis])), this.HERE);
        return { r: turned.r, t: [x, y, z] };
    }

    /* ---- the parts of a fixture type ---- */

    static get SIZES() { return { base: [0.3, 0.25, 0.1], yoke: [0.34, 0.1, 0.3], head: [0.26, 0.2, 0.36], body: [0.25, 0.25, 0.3] }; }

    /* The parts of a mode: { local, kind, size, middle, pan, tilt, beam, cell, children }, `middle` = where its box sits. */
    static _planOf(fixture) {
        let plan = this._plans.get(fixture.mode);
        if (plan) return plan;
        const root = this._readParts(fixture);
        const moves = fixture.hasAttribute('Pan') || fixture.hasAttribute('Tilt');
        const parts = root ? this._flat(root) : [];
        const own = parts.some(p => (p.pan.length || p.tilt.length)) && !parts.some(p => p.pan.length && p.tilt.length);
        plan = !root || (moves && !own) ? this._usualParts(fixture, moves) : root;
        this._complete(fixture, plan);
        this._plans.set(fixture.mode, plan);
        return plan;
    }

    static _flat(part) {
        return [part, ...part.children.flatMap(c => this._flat(c))];
    }

    static _part(kind, local, more = {}) {
        return { kind, local, size: this.SIZES[kind] || null, middle: [0, 0, 0], pan: [], tilt: [], beam: null, cell: null, children: [], ...more };
    }

    static _down(z) {
        return { ...this.HERE, t: [0, 0, z] };
    }

    /* For types that do not say how they are built. */
    static _usualParts(fixture, moves) {
        const channels = (attribute) => fixture.getChannelsForAttribute(attribute).map(ch => ch.key);
        if (!moves) return this._part('body', this.HERE, { children: [this._part('lens', this._down(-0.15), { beam: {} })] });
        const lens = this._part('lens', this._down(-0.18), { beam: {} });
        const head = this._part('head', this._down(-0.26), { tilt: channels('Tilt'), children: [lens] });
        const yoke = this._part('yoke', this._down(-0.1), { middle: [0, 0, -0.15], pan: channels('Pan'), children: [head] });
        return this._part('base', this.HERE, { middle: [0, 0, -0.05], children: [yoke] });
    }

    static _readParts(fixture) {
        const { type } = fixture;
        const byName = new Map();
        const index = (node) => { if (!byName.has(node.name)) byName.set(node.name, node); (node.children || []).forEach(index); };
        (type.geometry || []).forEach(index);
        const start = byName.get(fixture.mode.geometry) || (type.geometry || [])[0];
        if (!start) return null;

        const place = (node) => ({ r: node.mat || this.HERE.r, t: node.pos || [0, 0, 0] });
        const axis = (attribute, names, instance) => fixture.channels.filter(ch => ch.functions.some(fn => fn.attribute === attribute)
            && (ch.instance ? ch.instance === instance && names.includes(ch.templateGeometry) : names.includes(ch.geometry))).map(ch => ch.key);

        const read = (node, before, instance, cell, depth) => {
            if (depth > 24 || node.type === 'WiringObject' || /pig ?tail/i.test(`${node.name} ${node.model}`)) return null;
            const template = node.type === 'GeometryReference' ? byName.get(node.geometry) : null;
            const inside = template ? node.name : instance;
            const names = [node.name, ...(template ? [template.name] : [])];
            const own = fixture.cells.findIndex(c => c.channels.some(ch => (ch.instance ? ch.instance === inside && template : ch.geometry === node.name)));
            const inCell = own >= 0 ? own : cell;
            const model = type.models?.[node.model] || (template && type.models?.[template.model]) || null;
            const from = template || node;
            const part = this._part('part', this._join(before, place(node)), {
                size: model ? model.size : null, mesh: !model || model.mesh, cell: inCell,
                pan: axis('Pan', names, inside), tilt: axis('Tilt', names, inside), beam: from.beam || null
            });
            part.children = (from.children || []).map(c => read(c, this._back(place(from)), inside, inCell, depth + 1)).filter(Boolean);
            return part;
        };
        return read(start, this.HERE, null, null, 0);
    }

    /* Names the parts, gives sizes to those without, and a lens to a light that has none. */
    static _complete(fixture, root) {
        const parts = this._flat(root);
        const head = parts.find(p => p.tilt.length), yoke = parts.find(p => p.pan.length);
        parts.forEach(p => {
            if (p.kind !== 'part') return;
            p.kind = p.tilt.length ? 'head' : p.pan.length ? 'yoke' : p === root ? (yoke || head ? 'base' : 'body') : p.beam ? 'lens' : 'part';
            if (!p.size && !(p === root && parts.some(q => q.cell !== null))) p.size = this.SIZES[p.kind] || null;
            /* Shapes of their own hang from their origin, simple ones and heads sit around it. */
            if (p.size && p.mesh && (p.kind === 'base' || p.kind === 'yoke')) p.middle = [0, 0, -p.size[2] / 2];
        });
        const shines = ['Dimmer', 'Shutter1', 'Color1', 'Gobo1'].some(a => fixture.hasAttribute(a)) || fixture.attributes.some(a => /^Color(Add|Sub)_/.test(a));
        if (!shines) parts.forEach(p => { p.beam = null; });
        else if (!parts.some(p => p.beam)) {
            const cells = parts.filter(p => p.cell !== null && !p.children.some(c => c.cell === p.cell));
            (cells.length ? cells : [head || root]).forEach(p => {
                p.children.push(this._part('lens', this._down(p.middle[2] - (p.size ? p.size[2] / 2 : 0)), { beam: {}, cell: p.cell }));
            });
        }
        const points = this._sources(root);
        root.pixel = points.length > 1 ? this._pitch(points) : 0.12;
        if (!root.size) this._housing(root, points);
        root.radius = Math.max(0.15, ...parts.map(p => (p.size ? Math.hypot(...p.size) / 2 : 0)));
    }

    /* Where the light comes out, seen from the light. */
    static _sources(root) {
        const points = [];
        const walk = (part, before) => {
            const here = part === root ? this.HERE : this._join(before, part.local);
            if (part.beam) points.push(here.t);
            part.children.forEach(c => walk(c, here));
        };
        walk(root, null);
        return points;
    }

    /* A flat box behind the pixels, for types that do not tell their size. */
    static _housing(root, points) {
        const low = [0, 1, 2].map(k => Math.min(0, ...points.map(p => p[k])));
        const high = [0, 1, 2].map(k => Math.max(0, ...points.map(p => p[k])));
        root.size = [0, 1, 2].map(k => high[k] - low[k] + (k === 2 ? 0.05 : root.pixel));
        root.middle = [0, 1, 2].map(k => (high[k] + low[k]) / 2 + (k === 2 ? 0.03 : 0));
    }

    /* Distance between two light sources of a light, so that pixels touch each other. */
    static _pitch(points) {
        let pitch = Infinity;
        points.slice(0, 40).forEach((a, i) => points.slice(i + 1, 41).forEach(b => {
            const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
            if (d > 0.005) pitch = Math.min(pitch, d);
        }));
        return Number.isFinite(pitch) ? Math.min(0.5, pitch) : 0.12;
    }

    /* ---- one light ---- */

    static _light(fixture, stage) {
        const read = FGMFixtureViewer.reader(fixture);
        const light = FGMFixtureViewer.lightOf(fixture, read);
        const plan = this._planOf(fixture);
        const out = {
            fid: fixture.fid, name: fixture.name, stage, place: [stage.x, stage.y, stage.z], radius: plan.radius, boxes: [], beams: [],
            selected: Programmer.isSelected(fixture.fid) || Programmer.hasSelectedCells(fixture.fid)
        };
        const whole = this._source(fixture, read, light, light.color, light.dimmer);
        if (whole.level > 0 && this._shaped(fixture)) {
            const { gobos, prism, soft, iris } = FGMFixtureViewer.opticsOf(fixture, read);
            Object.assign(whole, { gobos, prism, soft, iris });
        }
        const sources = (light.children || []).map(c => this._source(fixture.getCell(c.index), read, light, c.color, c.level));

        const walk = (part, before) => {
            let here = this._join(before, part.local);
            const pan = this._degrees(fixture, read, 'Pan', part.pan), tilt = this._degrees(fixture, read, 'Tilt', part.tilt);
            if (pan) here = this._join(here, this._rotation('z', pan));
            if (tilt) here = this._join(here, this._rotation('x', tilt));
            if (part.size && part.kind !== 'lens') out.boxes.push({ place: here, size: part.size, middle: part.middle, kind: part.kind });
            if (part.beam) {
                const source = (part.cell !== null && sources[part.cell]) || whole;
                out.beams.push({
                    ...source, from: here.t, to: this.turn(here.r, [0, 0, -1]), side: this.turn(here.r, [1, 0, 0]),
                    angle: (source.angle ?? part.beam.beamAngle ?? 25) * (source.iris ?? 1),
                    radius: part.beam.radius || 0.05,
                    size: part.size && part.size[0] > 0.02 ? part.size : [plan.pixel, plan.pixel],
                    glow: /^(None|Glow)$/.test(part.beam.beamType || '')
                });
            }
            part.children.forEach(c => walk(c, here));
        };
        walk(plan, this._stagePlace(stage));
        return out;
    }

    static _shaped(fixture) {
        return ['Gobo1', 'Gobo2', 'Gobo3', 'Prism1', 'Focus1', 'Frost1', 'Iris'].some(a => fixture.hasAttribute(a));
    }

    /* Where an axis really stands: an inverted one turns the other way. */
    static _degrees(fixture, read, attribute, keys) {
        const channels = keys.map(key => fixture.getChannel(key)).filter(Boolean);
        const a = channels.length ? FGMFixtureViewer._attr(fixture, read, attribute, channels) : null;
        if (!a) return 0;
        const inverted = attribute === 'Pan' ? fixture.invertPan : fixture.invertTilt;
        return inverted ? a.fn.physicalFrom + a.fn.physicalTo - a.phys : a.phys;
    }

    /* Colour at full level and how bright it is. */
    static _source(target, read, { shutter, strobeHz }, hex, dimmer) {
        const rgb = FGMFixtureViewer._hexToRgb(hex);
        const max = Math.max(...rgb);
        const zoom = target.hasAttribute('Zoom') ? FGMFixtureViewer._attr(target, read, 'Zoom') : null;
        const real = zoom && zoom.fn.physicalFrom !== zoom.fn.physicalTo && zoom.phys > 0.5 && zoom.phys <= 180 && Math.max(zoom.fn.physicalFrom, zoom.fn.physicalTo) > 1.5;
        return {
            level: shutter === 'closed' ? 0 : Math.max(0, Math.min(1, dimmer)) * max,
            color: max > 0 ? FGMFixtureViewer._rgbToHex(rgb.map(v => v / max)) : '#000000',
            strobeHz: shutter === 'strobe' ? strobeHz : 0,
            angle: !zoom ? null : real ? zoom.phys : 5 + zoom.norm * 45
        };
    }

    static handle(field, intent, data) {
        const failed = (e) => { console.error('Stage view:', e); Pools.fail(e.message || String(e)); };
        switch (intent) {
            case 'light': ConsoleLink.command(`Select toggle ${data.fid}`); break;
            case 'box': Programmer.select(data.fids, data.mode).catch(failed); break;
            case 'all': Programmer.selectAll().catch(failed); break;
            case 'none': Programmer.clearSelection().catch(failed); break;
            case 'moved': FGMStageEdit.commit().catch(failed); break;
            case 'flip': FGMStageEdit.flip(data.fids).catch(failed); break;
            case 'type': if (data.fids.length) this._editPlace(data.fids[0]).catch(failed); break;
            case 'edit': this._editPlace(data.fid).catch(failed); break;
            case 'things': FGMStageTools.editThings(data.ids).catch(failed); break;
            case 'removeThings': Scenery.remove(data.ids).catch(failed); break;
            /* Something the field does itself and that can fail. */
            case 'work': data.work().catch(failed); break;
        }
    }

    static async _editPlace(fid) {
        const fixture = PatchManager.getFixture(fid);
        if (!fixture) return;
        try { await FGMPatchPanel.editStage(fixture); } finally { FGMShowHandler.setPageCursor(); }
    }
}

globalThis.FGMStageView = FGMStageView;
