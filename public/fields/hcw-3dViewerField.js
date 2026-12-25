/*
 * HCW3DViewerField: shows the stage with all patched lights and their beams in
 * 3D (scene from FGMStageView, drawn by FGMStageGL). The middle mouse button
 * turns the view, with Shift it slides, the wheel zooms. Two fingers slide, zoom
 * and turn. What one finger or the left button does depends on the mode at the
 * bottom: View turns, Select draws a box, Move drags lights, Aim points moving
 * heads and Build puts truss, stage and people there.
 */

class HCW3DViewerField extends HCWBaseField {
    constructor(label = '3D Stage View') {
        super(label);
        this.className = 'HCW3DViewerField';
        this._insertClassKeyword();

        /* { yaw, pitch, distance, x, y, z }: looks at x / y / z, null = everything in view from the front. */
        this.camera = null;
        this.haze = 0.7;
        this.showNumbers = true;
        /* New light values per second, see FGMStageView.RATES. */
        this.updateRate = 10;
        /* Raster in metres and steps in degrees for moved lights, 0 = none. */
        this.snap = 0.1;
        this.turnStep = 15;
        this.turnEach = false;
        this.aimShape = false;
        this.aimHigh = false;

        this.titleHeight = 28;
        this.buttonHeight = 28;

        this._eye = null;
        this._drag = null;
        /* Not saved: a view never comes back in a mode that moves lights. */
        this._mode = 'view';
        /* What Move and Build do: slide, turn or (only lights) arrange. */
        this._tool = 'slide';
        /* Arrange: line or circle can be dragged, the circle is { fids, middle, radius, start, arc, face }. */
        this._figure = null;
        this._circle = null;
        /* Stage objects that are picked in Build, only on this screen. */
        this._things = new Set();
        this._adds = false;
        this._aimed = null;
        this._lastTap = null;
        this._flight = null;
        this._note = null;

        this.renderProps = {
            startX: null, startY: null, endX: null, endY: null, sx: null, sy: null,
            view: null, buttons: [], lights: [], things: [], handles: []
        };
    }

    static get MODES() {
        return [{ key: 'view', label: 'View' }, { key: 'select', label: 'Select' }, { key: 'move', label: 'Move' }, { key: 'aim', label: 'Aim' }, { key: 'build', label: 'Build' }];
    }

    static get HAZE() { return [{ level: 0.7, label: 'Haze' }, { level: 1.3, label: 'Haze: thick' }, { level: 0, label: 'No haze' }, { level: 0.3, label: 'Haze: thin' }]; }

    _buttons() {
        const haze = HCW3DViewerField.HAZE.find(h => h.level === this.haze) || HCW3DViewerField.HAZE[0];
        return [
            { key: 'front', label: 'Front' }, { key: 'top', label: 'Top' }, { key: 'side', label: 'Side' }, { key: 'fit', label: 'Show all', short: 'All' },
            { key: 'haze', label: haze.label, short: 'Haze', on: haze.level > 0 }, { key: 'numbers', label: 'Numbers', short: 'FID' }
        ];
    }

    static get RASTERS() { return [0.1, 0.25, 0.5, 1, 0]; }
    static get TURN_STEPS() { return [15, 45, 90, 1, 5]; }
    /* Parts of a circle in degrees. */
    static get ARCS() { return [360, 180, 90, 270]; }
    static get FACES() { return [{ key: 'keep', label: 'Fronts: as is' }, { key: 'in', label: 'Fronts: in' }, { key: 'out', label: 'Fronts: out' }]; }
    /* Height of a face, for Aim (m). */
    static get FACE() { return 1.7; }
    /* Two taps within this time (ms) are a double tap. */
    static get DOUBLE_TAP() { return 350; }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.VIEWER_3D;
    }

    getExcludedJSONKeys() {
        return [...super.getExcludedJSONKeys(), 'titleHeight', 'buttonHeight'];
    }

    fromJSON(json) {
        super.fromJSON(json);
        /* Windows of the old demo view. */
        ['yaw', 'pitch', 'zoom', 'autoRotate', 'activePreset', 'headerHeight', 'presetBarHeight', 'presets'].forEach(key => delete this[key]);
        /* There was only on and off before. */
        if (this.showBeams === false) this.haze = 0;
        delete this.showBeams;
        return this;
    }

    get canPinch() { return true; }

    get canLook() { return true; }

    get holdTitleHeight() { return this.titleHeight; }

    /* A finger that rests on a light before it drags it does not open anything. */
    holdAction(x, y, rightClick = false) {
        if (!rightClick && ['move', 'aim', 'build'].includes(this._mode)) return null;
        if (this._mode === 'build') {
            const thing = this._thingAt(x, y);
            return thing ? () => this._report('things', { ids: this._things.has(thing.id) ? this._thingIds() : [thing.id] }) : null;
        }
        const light = this._lightAt(x, y);
        return light ? () => this._report('edit', { fid: light.fid }) : null;
    }

    _report(intent, data = {}) {
        FGMStageView.handle(this, intent, data);
    }

    _say(text) {
        this._note = { text, until: Date.now() + 2500 };
        setTimeout(() => this.updateFrame(), 2550);
    }

    /* ---- camera ---- */

    /* Middle and size of everything there is to see. */
    _bounds({ lights, things }) {
        const low = [-3, -2, 0], high = [3, 2, 3];
        const add = (place, radius) => place.forEach((v, i) => {
            low[i] = Math.min(low[i], v - radius);
            high[i] = Math.max(high[i], v + radius);
        });
        lights.forEach(l => add(l.place, l.radius));
        things.forEach(t => FGMStageParts.cornersOf(t).forEach(corner => add(corner, 0)));
        return { low, high, middle: low.map((v, i) => (v + high[i]) / 2) };
    }

    /* The floor with its raster, a bit larger than what stands on it. */
    _floor({ low, high }) {
        const step = Math.max(high[0] - low[0], high[1] - low[1]) > 40 ? 5 : 1;
        const [x1, y1] = [low[0], low[1]].map(v => Math.floor((v - 1) / step) * step);
        const [x2, y2] = [high[0], high[1]].map(v => Math.ceil((v + 1) / step) * step);
        return { x1, y1, x2, y2, step };
    }

    /* The camera that sees everything from this side. */
    _lookFrom(yaw, pitch) {
        const { low, high, middle } = this._bounds(FGMStageView.scene());
        const { w, h } = this.renderProps.view || { w: 400, h: 300 };
        const eye = { yaw, pitch, distance: 1, x: middle[0], y: middle[1], z: middle[2] };
        const { right, up, forward } = FGMStageLens.axes(eye);
        const focal = FGMStageLens.focalOf({ h });
        const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        let distance = 2;
        for (let i = 0; i < 8; i++) {
            const corner = [0, 1, 2].map(k => ((i >> k) & 1 ? high[k] + (k < 2) : low[k] - (k < 2)) - middle[k]);
            const depth = dot(corner, forward);
            distance = Math.max(distance, Math.abs(dot(corner, right)) * focal / (w * 0.46) - depth, Math.abs(dot(corner, up)) * focal / (h * 0.44) - depth);
        }
        eye.distance = distance;
        return eye;
    }

    /* Moves the camera there in a moment instead of jumping. */
    _flyTo(eye) {
        this._land();
        const from = { ...this._eye }, start = Date.now();
        from.yaw += Math.round((eye.yaw - from.yaw) / (2 * Math.PI)) * 2 * Math.PI;
        const step = () => {
            const t = Math.min(1, (Date.now() - start) / 250), way = 1 - (1 - t) ** 3;
            Object.keys(from).forEach(k => { this._eye[k] = from[k] + (eye[k] - from[k]) * way; });
            this._flight = t < 1 ? setTimeout(step, 16) : null;
            if (!this._flight) this._keepCamera();
            this.updateFrame();
        };
        step();
    }

    _land() {
        clearTimeout(this._flight);
        this._flight = null;
    }

    _turn(dx, dy) {
        this._eye.yaw += dx * 0.006;
        this._eye.pitch = Math.max(-0.4, Math.min(Math.PI / 2, this._eye.pitch + dy * 0.006));
    }

    _shift(dx, dy) {
        const { right, up } = FGMStageLens.axes(this._eye);
        const scale = this._eye.distance / FGMStageLens.focalOf(this.renderProps.view);
        ['x', 'y', 'z'].forEach((k, i) => { this._eye[k] += (up[i] * dy - right[i] * dx) * scale; });
    }

    /* What lies under the pointer stays under it. */
    _zoom(factor, x = null, y = null) {
        const before = this._eye.distance;
        this._eye.distance = Math.max(0.5, Math.min(300, before / factor));
        if (x === null) return;
        const { right, up } = FGMStageLens.axes(this._eye), [a, b] = this._offset(x, y);
        ['x', 'y', 'z'].forEach((k, i) => { this._eye[k] += (right[i] * a + up[i] * b) * (before - this._eye.distance); });
    }

    /* How far a point on the screen is from the middle of the view, one metre in front of the camera. */
    _offset(x, y) {
        const v = this.renderProps.view, focal = FGMStageLens.focalOf(v);
        return [(x - v.x - v.w / 2) / focal, (v.y + v.h / 2 - y) / focal];
    }

    /* The line of sight through a point on the screen. */
    _rayAt(x, y) {
        const eye = this._eye, { forward, right, up } = FGMStageLens.axes(eye), [a, b] = this._offset(x, y);
        return { from: [eye.x, eye.y, eye.z].map((v, k) => v - forward[k] * eye.distance), dir: forward.map((v, k) => v + right[k] * a + up[k] * b) };
    }

    _keepCamera() {
        this.camera = Object.fromEntries(Object.entries(this._eye).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));
    }

    _press(key) {
        const E = HCW3DViewerField, next = (list, now) => list[(list.indexOf(now) + 1) % list.length];
        switch (key) {
            case 'front': this._flyTo(this._lookFrom(0, 0.15)); break;
            case 'top': this._flyTo(this._lookFrom(0, Math.PI / 2)); break;
            case 'side': this._flyTo(this._lookFrom(-Math.PI / 2, 0.1)); break;
            case 'fit': this._flyTo(this._lookFrom(this._eye.yaw, this._eye.pitch)); break;
            case 'haze': this.haze = next(E.HAZE.map(h => h.level), this.haze); break;
            case 'numbers': this.showNumbers = !this.showNumbers; break;
            case 'view': case 'select': case 'move': case 'aim': case 'build':
                this._mode = key;
                if (key === 'build' && this._tool === 'arrange') this._tool = 'slide';
                this._aimed = null;
                this._note = null;
                break;
            case 'all': this._report('all'); break;
            case 'none': this._report('none'); break;
            case 'add': this._adds = !this._adds; break;
            case 'slide': case 'turn': case 'arrange': this._tool = key; break;
            case 'line': case 'circle': case 'gaps': case 'mirror': case 'truss': case 'apart': case 'radius': case 'arc': case 'face':
                this._report('work', { work: () => this._arrange(key) });
                break;
            case 'put': this._report('work', { work: () => this._put() }); break;
            case 'copy': this._report('work', { work: async () => this._pickThings(await Scenery.copy(this._thingIds())) }); break;
            case 'size': this._report('things', { ids: this._thingIds() }); break;
            case 'delete': this._report('removeThings', { ids: this._thingIds() }); break;
            case 'raster': if (this._turns) this.turnStep = next(E.TURN_STEPS, this.turnStep); else this.snap = next(E.RASTERS, this.snap); break;
            case 'each': this.turnEach = !this.turnEach; break;
            case 'flip': case 'type': this._report(key, { fids: this._fids() }); break;
            case 'point': this.aimShape = false; break;
            case 'shape': this.aimShape = true; break;
            case 'high': this.aimHigh = !this.aimHigh; break;
        }
    }

    _isOn(key) {
        return { numbers: this.showNumbers, [this._mode]: true }[key] || false;
    }

    /* The buttons at the top, only for the mode that is on. */
    _tools() {
        if (this._mode === 'select') return [{ key: 'all', label: 'All' }, { key: 'none', label: 'None' }, { key: 'add', label: 'Box adds', short: 'Add', on: this._adds }];
        if (this._mode === 'aim') {
            return [
                { key: 'point', label: 'To one point', short: 'Point', on: !this.aimShape }, { key: 'shape', label: 'Keep the shape', short: 'Shape', on: this.aimShape },
                { key: 'high', label: `At ${HCW3DViewerField.FACE} m`, short: 'Face', on: this.aimHigh }
            ];
        }
        const slide = { key: 'slide', label: 'Slide', on: this._tool === 'slide' }, turn = { key: 'turn', label: 'Turn', on: this._turns };
        const raster = { key: 'raster', label: this._turns ? `${this.turnStep}° steps` : this.snap ? `Raster ${this.snap} m` : 'No raster', short: this._turns ? `${this.turnStep}°` : this.snap ? `${this.snap} m` : 'free' };
        if (this._mode === 'build') {
            const picked = this._thingIds().length > 0;
            return [
                { key: 'put', label: '+ Add', short: '+' }, slide, turn, raster,
                ...(picked ? [{ key: 'copy', label: 'Copy' }, { key: 'size', label: 'Size', short: '123' }, { key: 'delete', label: 'Delete', short: 'Del' }] : [])
            ];
        }
        if (this._mode !== 'move') return [];
        const arrange = { key: 'arrange', label: 'Arrange', short: 'Arr.', on: this._tool === 'arrange' };
        if (this._tool !== 'arrange') {
            return [
                slide, turn, arrange, raster,
                ...(this._turns ? [{ key: 'each', label: 'Each by itself', short: 'Each', on: this.turnEach }] : []),
                { key: 'flip', label: 'Hang / stand', short: 'Flip' }, { key: 'type', label: 'Type numbers', short: '123' }
            ];
        }
        const figure = this._figureNow(), circle = figure === 'circle' ? this._circle : null;
        const more = circle ? [
            { key: 'radius', label: `Radius ${FGMStageTools.metres(circle.radius)}`, short: 'R' }, { key: 'arc', label: circle.arc === 360 ? 'Whole circle' : `${circle.arc}°`, short: `${circle.arc}°` },
            { key: 'face', label: HCW3DViewerField.FACES.find(f => f.key === circle.face).label, short: circle.face }
        ] : figure === 'line' ? [{ key: 'apart', label: 'Distance', short: 'm' }] : [
            { key: 'gaps', label: 'Same gaps', short: 'Gaps' }, { key: 'mirror', label: 'Mirror', short: 'Mirr.' },
            ...(Scenery.list().some(t => t.kind === 'truss') ? [{ key: 'truss', label: 'On truss', short: 'Truss' }] : [])
        ];
        return [slide, turn, arrange, { key: 'line', label: 'Line', on: figure === 'line' }, { key: 'circle', label: 'Circle', short: 'Circ.', on: !!circle }, ...more, ...(figure ? [raster] : [])];
    }

    get _turns() { return this._tool === 'turn'; }

    _selected() {
        return FGMStageView.scene().lights.filter(l => l.selected);
    }

    /* The selected lights in the order they were selected. */
    _fids() {
        const known = new Set(this._selected().map(l => l.fid));
        return FixturePatch.fidsOf(Programmer.selection).filter(fid => known.has(fid));
    }

    _thingIds() {
        return [...this._things].filter(id => Scenery.get(id));
    }

    _pickThings(ids) {
        this._things = new Set(ids);
        this.updateFrame();
    }

    /* The stage object under the pointer: of several the one that looks smallest. */
    _thingAt(x, y) {
        const v = this.renderProps.view;
        if (!v || y < v.y || y > v.y + v.h) return null;
        const inside = ({ outline }) => outline.reduce((is, p, i) => {
            const q = outline[(i + 1) % outline.length];
            return (p.y > y) !== (q.y > y) && x < (q.x - p.x) * (y - p.y) / (q.y - p.y) + p.x ? !is : is;
        }, false);
        /* A thin truss can be missed by a finger. */
        const near = (t) => (t.w < 24 || t.h < 24) && t.outline.some((p, i) => HCW3DViewerField._offLine(x, y, p, t.outline[(i + 1) % t.outline.length]) < 8);
        return this.renderProps.things.filter(t => inside(t) || near(t)).sort((a, b) => a.area - b.area)[0] || null;
    }

    static _offLine(x, y, p, q) {
        const [dx, dy] = [q.x - p.x, q.y - p.y];
        const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(p.x + dx * t - x, p.y + dy * t - y);
    }

    _lightAt(x, y) {
        const v = this.renderProps.view;
        if (!v || y < v.y || y > v.y + v.h) return null;
        return this.renderProps.lights
            .map(l => ({ ...l, off: Math.hypot(l.x - x, l.y - y) }))
            .filter(l => l.off <= Math.max(16, l.r))
            .sort((a, b) => a.off - b.off)[0] || null;
    }

    _handleAt(x, y, within = 14) {
        return this.renderProps.handles
            .map(h => ({ key: h.key, off: Math.min(...h.points.slice(1).map((q, i) => HCW3DViewerField._offLine(x, y, h.points[i], q))) }))
            .filter(h => h.off <= within).sort((a, b) => a.off - b.off)[0]?.key || null;
    }

    _interaction(i) {
        if (!this._eye) return;
        const d = this._drag;
        switch (i.type) {
            case 'mousedown': this._land(); this._grab(i.mouseX, i.mouseY, !!i.shiftKey); break;
            case 'mousemove':
                if (!d) break;
                if (!d.moved && Math.hypot(i.mouseX - d.x, i.mouseY - d.y) > 6) { d.moved = true; if (!d.button) this._startDrag(d); }
                if (d.moved && !d.button) this._dragTo(d, i.mouseX, i.mouseY);
                [d.lastX, d.lastY] = [i.mouseX, i.mouseY];
                break;
            case 'mouseup':
                this._drag = null;
                if (d) this._drop(d);
                break;
            case 'scroll':
                this._land();
                this._zoom(Math.exp(-Math.max(-120, Math.min(120, i.deltaY)) * (i.ctrlKey ? 0.01 : 0.001)), i.mouseX, i.mouseY);
                this._keepCamera();
                break;
            case 'pinch':
                this._land();
                this._zoom(i.ratio, i.midX, i.midY);
                this._shift(i.dx, i.dy);
                this._eye.yaw -= i.turn || 0;
                this._keepCamera();
                break;
            case 'look':
                this._land();
                if (i.how === 'slide') this._shift(i.dx, i.dy);
                else if (i.how === 'zoom') this._zoom(Math.exp(-i.dy * 0.006));
                else this._turn(i.dx, i.dy);
                break;
            case 'lookend': this._keepCamera(); break;
        }
    }

    /* ---- one finger or the left button ---- */

    _grab(x, y, shift) {
        const button = this.renderProps.buttons.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
        const d = this._drag = { x, y, lastX: x, lastY: y, moved: false, shift, button: button ? button.key : null, kind: null, handle: null, light: null, thing: null };
        const view = this.renderProps.view;
        if (button || y < view.y || y > view.y + view.h) return;
        if (this._mode === 'build') {
            d.thing = this._thingAt(x, y);
            d.handle = this._handleAt(x, y) || (d.thing && !this._turns ? 'free' : null);
        } else d.light = this._lightAt(x, y);
        if (this._mode === 'move') {
            /* The arrows start at the lights they move: whichever is nearer to the pointer is meant. */
            const own = d.light && this._tool === 'slide' && this._selected().some(l => l.fid === d.light.fid);
            d.handle = this._handleAt(x, y, own ? Math.min(14, d.light.off) : 14) || (d.light && !this._turns ? 'free' : null);
        }
        d.kind = { view: 'turn', select: 'box', aim: 'aim' }[this._mode] || (d.handle ? 'move' : 'box');
    }

    _startDrag(d) {
        if (d.kind === 'move') this._startMove(d);
        else if (d.kind === 'aim') {
            d.kind = this._startAim() ? 'aim' : null;
            d.start = this._aimAt(d.x, d.y);
        }
    }

    _dragTo(d, x, y) {
        if (d.kind === 'turn') this._turn(x - d.lastX, y - d.lastY);
        else if (d.kind === 'box') d.box = { x: Math.min(d.x, x), y: Math.min(d.y, y), x2: Math.max(d.x, x), y2: Math.max(d.y, y) };
        else if (d.kind === 'move') this._moveTo(d, x, y);
        else if (d.kind === 'aim') {
            this._aimed = this._aimAt(x, y);
            FGMStageEdit.aim(this._aimed, this.aimShape ? this._aimed.map((v, k) => v - d.start[k]) : null);
        }
    }

    _drop(d) {
        if (this._muted) {
            /* A second finger came or the page lost the pointer. */
            if (d.kind === 'move' && d.moved) FGMStageEdit.cancel();
            else if (d.kind === 'aim') FGMStageEdit.endAim();
            else if (d.kind === 'turn') this._keepCamera();
        } else if (d.button) {
            if (!d.moved) this._press(d.button);
        } else if (!d.moved) this._tap(d);
        else if (d.kind === 'turn') this._keepCamera();
        else if (d.kind === 'aim') FGMStageEdit.endAim();
        else if (d.kind === 'move') this._report('moved');
        else if (d.kind === 'box' && d.box) {
            const b = d.box, view = this.renderProps.view;
            const inside = (p) => p.x >= b.x && p.x <= b.x2 && p.y >= Math.max(b.y, view.y) && p.y <= Math.min(b.y2, view.y + view.h);
            if (this._mode === 'build') {
                this._pickThings([...(d.shift ? this._things : []), ...this.renderProps.things.filter(inside).map(t => t.id)]);
                return;
            }
            const fids = this.renderProps.lights.filter(inside).map(l => l.fid);
            if (fids.length) this._report('box', { fids, mode: d.shift || this._adds ? 'add' : 'replace' });
        }
    }

    /* A tap selects a light, two taps fly to it or show everything again. In Aim a tap beside the lights points there. */
    _tap(d) {
        if (!d.kind || (d.handle && d.handle !== 'free')) return;
        const fid = d.light ? d.light.fid : d.thing ? `thing ${d.thing.id}` : null, last = this._lastTap, now = Date.now();
        const twice = last && now - last.at < HCW3DViewerField.DOUBLE_TAP && last.fid === fid && Math.hypot(last.x - d.x, last.y - d.y) < 30;
        this._lastTap = twice ? null : { at: now, x: d.x, y: d.y, fid };
        if (d.thing) {
            const { id } = d.thing;
            if (this._things.has(id)) this._things.delete(id); else this._things.add(id);
            const t = twice && Scenery.get(id);
            if (t) this._flyTo({ ...this._eye, distance: Math.max(4, Math.hypot(t.l, t.w, t.h) * 2), x: t.x, y: t.y, z: t.z + t.h / 2 });
        } else if (fid !== null) {
            this._report('light', { fid });
            const light = twice && FGMStageView.scene().lights.find(l => l.fid === fid);
            if (light) this._flyTo({ ...this._eye, distance: Math.max(3, light.radius * 9), x: light.place[0], y: light.place[1], z: light.place[2] });
        } else if (this._mode === 'aim') {
            if (!this._startAim()) return;
            this._aimed = this._aimAt(d.x, d.y);
            FGMStageEdit.aim(this._aimed, this.aimShape ? this._aimed.map((v, k) => v - FGMStageEdit.middle[k]) : null);
            FGMStageEdit.endAim();
        } else if (twice) this._press('fit');
        else if (this._mode === 'build') this._things.clear();
    }

    /* ---- Move ---- */

    _startMove(d) {
        const build = this._mode === 'build', grabbed = build ? d.thing?.id : d.light?.fid;
        let ids = build ? this._thingIds() : this._fids();
        if (d.handle === 'free' && !ids.includes(grabbed)) {
            ids = [grabbed];
            if (build) this._things = new Set(ids); else this._report('box', { fids: ids, mode: 'replace' });
        }
        if (!FGMStageEdit.begin(ids, grabbed ?? null, build)) { d.kind = null; return; }
        const { forward } = FGMStageLens.axes(this._eye), axes = FGMStageEdit.AXES;
        const { anchor, middle, from } = FGMStageEdit.drag;
        const places = [...from.values()], figure = this._figurePoint(d.handle, places);
        d.point = figure || (d.handle === 'free' ? FGMStageTools.at(anchor) : build ? this._topOf(ids.map(id => Scenery.get(id))) : middle);
        if (d.handle === 'free' || figure) {
            /* On the floor plan when seen from above, else upright across the view. Stage objects and circles always keep their height. */
            d.level = build || ['figure-middle', 'figure-rim'].includes(d.handle);
            const steep = d.level ? Math.abs(FGMStageEdit._unit(this._rayAt(d.x, d.y).dir)[2]) > 0.2 : Math.abs(forward[2]) > 0.55;
            d.axis = steep ? axes.z : Math.abs(forward[1]) >= Math.abs(forward[0]) ? axes.y : axes.x;
        } else d.axis = axes[d.handle.slice(-1)];
        d.turned = 0;
        d.start = this._measure(d, d.x, d.y);
    }

    /* Where the pointer is for this handle: a point on the plane, metres along the arrow or degrees around the ring. */
    _measure(d, x, y) {
        const ray = this._rayAt(x, y), E = FGMStageEdit;
        if (d.handle === 'free' || d.handle.startsWith('figure')) return E.onPlane(ray, d.point, d.axis);
        if (d.handle.length === 1) return E.alongAxis(ray, d.point, d.axis);
        const [i, j] = { x: [1, 2], y: [2, 0], z: [0, 1] }[d.handle.slice(-1)];
        const steep = Math.abs(E._dot(E._unit(ray.dir), d.axis)) > 0.2;
        const hit = steep && E.onPlane(ray, d.point, d.axis);
        return hit ? Math.atan2(hit[j] - d.point[j], hit[i] - d.point[i]) * 180 / Math.PI : null;
    }

    _moveTo(d, x, y) {
        const at = this._measure(d, x, y);
        const words = (way) => [[way[0], 'right', 'left'], [way[1], 'back', 'front'], [way[2], 'up', 'down']]
            .filter(([v]) => Math.abs(v) >= 0.005).map(([v, more, less]) => `${Math.round(Math.abs(v) * 100) / 100} m ${v > 0 ? more : less}`).join(' · ') || '0 m';
        if (d.handle.startsWith('turn')) {
            const last = d.last ?? d.start;
            if (at !== null && last !== null) d.turned += ((at - last + 540) % 360) - 180;
            else {
                /* The ring is seen from its edge: along the edge turns it. */
                const { right, up, forward } = FGMStageLens.axes(this._eye), way = FGMStageEdit._cross(d.axis, forward).map(v => -v);
                d.turned += ((x - d.lastX) * FGMStageEdit._dot(way, right) - (y - d.lastY) * FGMStageEdit._dot(way, up)) / this._handleSize() * 180 / Math.PI;
            }
            d.last = at;
            d.text = `${FGMStageEdit.turn(d.handle.slice(-1), d.turned, this.turnStep, this.turnEach)}°`;
            return;
        }
        if (at === null || d.start === null) return;
        if (d.level) at[2] = d.start[2];
        if (d.handle.startsWith('figure')) { this._dragFigure(d, at); return; }
        const way = d.handle === 'free' ? at.map((v, k) => v - d.start[k]) : d.axis.map(v => v * (at - d.start));
        d.text = words(FGMStageEdit.slide(way.map(v => Math.max(-100, Math.min(100, v))), this.snap));
    }

    /* ---- Arrange ---- */

    /* 'line' or 'circle' while the selected lights still are one, null otherwise. */
    _figureNow() {
        if (this._mode !== 'move' || this._tool !== 'arrange' || !this._figure) return null;
        const fids = this._fids();
        if (fids.length < 2) return null;
        if (this._figure === 'line') return 'line';
        const c = this._circle;
        if (!c || c.fids.join(' ') !== fids.join(' ')) return null;
        const drag = FGMStageEdit.drag;
        if (drag) return 'circle';
        const first = FGMStageView.scene().lights.find(l => l.fid === fids[0]).place, a = c.start * Math.PI / 180;
        return Math.hypot(first[0] - c.middle[0] - Math.cos(a) * c.radius, first[1] - c.middle[1] - Math.sin(a) * c.radius) < 0.03 ? 'circle' : null;
    }

    /* Where a round handle is: the ends of the line, the middle of the circle or its first light. null = another handle. */
    _figurePoint(handle, places) {
        switch (handle) {
            case 'figure-first': case 'figure-rim': return FGMStageTools.at(places[0]);
            case 'figure-last': return FGMStageTools.at(places[places.length - 1]);
            case 'figure-middle': return this._circle.middle;
            default: return null;
        }
    }

    _dragFigure(d, at) {
        const places = [...FGMStageEdit.drag.from.values()], n = places.length;
        const snap = (v) => Math.round((this.snap ? Math.round(v / this.snap) * this.snap : v) * 100) / 100;
        const to = d.point.map((v, k) => (Math.abs(at[k] - d.start[k]) < 1e-6 ? v : snap(v + at[k] - d.start[k])));
        if (this._figure === 'line') {
            const [a, b] = [FGMStageTools.at(places[0]), FGMStageTools.at(places[n - 1])];
            const ends = d.handle === 'figure-first' ? [to, b] : [a, to];
            FGMStageTools.line(...ends);
            const length = Math.hypot(...ends[0].map((v, k) => v - ends[1][k]));
            d.text = `${FGMStageTools.metres(length)} long · ${FGMStageTools.metres(length / (n - 1))} apart`;
            return;
        }
        const old = d.circle = d.circle || this._circle;
        if (d.handle === 'figure-middle') this._circle = { ...old, middle: to };
        else {
            const way = [to[0] - old.middle[0], to[1] - old.middle[1]];
            const radius = Math.max(0.1, snap(Math.hypot(...way)));
            this._circle = { ...old, radius, start: Math.round(Math.atan2(way[1], way[0]) * 180 / Math.PI) };
            d.text = `Radius ${FGMStageTools.metres(radius)}`;
        }
        FGMStageTools.circle(this._circle);
    }

    /* A button of Arrange. Everything it does at once is one step for Undo. */
    async _arrange(key) {
        const T = FGMStageTools, fids = this._fids(), next = (list, now) => list[(list.indexOf(now) + 1) % list.length];
        if ((key === 'line' || key === 'circle') && this._figureNow() === key) { this._figure = null; return; }
        if (fids.length < (key === 'truss' || key === 'mirror' ? 1 : 2)) { this._say('Select two lights or more'); return; }
        const places = () => [...FGMStageEdit.drag.from.values()];
        const begin = () => FGMStageEdit.begin(fids);
        const circle = async (more) => {
            const c = { ...this._circle, ...more, fids };
            if (!begin()) return;
            T.circle(c);
            this._circle = c;
            this._figure = 'circle';
            await FGMStageEdit.commit();
        };
        switch (key) {
            case 'line':
                begin();
                T.line(...T.endsOf(places()));
                this._figure = 'line';
                await FGMStageEdit.commit();
                break;
            case 'apart': {
                begin();
                const [a, b] = T.endsOf(places()), length = Math.hypot(...a.map((v, k) => v - b[k]));
                FGMStageEdit.cancel();
                const v = await T.askMetres('Metres from light to light', length / (fids.length - 1));
                if (v === null || !begin()) return;
                const part = v * (fids.length - 1) / length / 2, middle = a.map((p, k) => Math.round((p + b[k]) * 50) / 100);
                T.line(...[-1, 1].map(way => middle.map((m, k) => m + way * (b[k] - a[k]) * part)));
                await FGMStageEdit.commit();
                break;
            }
            case 'circle': begin(); await circle(T.circleFor(places())); break;
            case 'radius': {
                const v = await T.askMetres('Radius of the circle in metres', this._circle.radius, 0.1);
                if (v !== null) await circle({ radius: v });
                break;
            }
            case 'arc': await circle({ arc: next(HCW3DViewerField.ARCS, this._circle.arc) }); break;
            case 'face': await circle({ face: next(HCW3DViewerField.FACES.map(f => f.key), this._circle.face) }); break;
            case 'gaps':
                begin();
                if (!T.gaps()) this._say('These lights are all in the same place');
                await FGMStageEdit.commit();
                break;
            case 'mirror': {
                const choice = await T.askMirror(fids);
                if (!choice || !begin()) return;
                T.mirror(choice.pairs);
                await FGMStageEdit.commit();
                break;
            }
            case 'truss': {
                begin();
                const truss = T.trussFor(places());
                if (truss) T.onTruss(Scenery.rowOf(truss));
                await FGMStageEdit.commit();
                break;
            }
        }
    }

    /* ---- Build ---- */

    /* A new stage object in the middle of what one looks at. */
    async _put() {
        const kind = await FGMStageTools.askKind();
        if (!kind) return;
        const { x, y } = this._eye, step = this.snap || 0.1, on = (v) => Math.round(v / step) * step;
        this._pickThings([await Scenery.add(kind, Scenery.placeFor(kind, on(x), on(y)))]);
        this._tool = 'slide';
    }

    /* ---- Aim ---- */

    _startAim() {
        if (FGMStageEdit.beginAim(this.aimHigh ? HCW3DViewerField.FACE : 0)) return true;
        this._aimed = null;
        this._say(Programmer.selection.length ? 'The selected lights cannot move' : 'Select moving heads first');
        return false;
    }

    /*
     * The place under the pointer: on the floor, a stage deck, a wall or a person,
     * or in the height of a face over floor or deck. Over the horizon far away in the air.
     */
    _aimAt(x, y) {
        const { from, dir: way } = this._rayAt(x, y), ray = { from, dir: FGMStageEdit._unit(way) };
        const high = this.aimHigh ? HCW3DViewerField.FACE : 0, things = this.aimShape ? [] : FGMStageView.scene().things;
        const floor = FGMStageEdit.onPlane(ray, [0, 0, high], [0, 0, 1]);
        const ways = [60, floor ? Math.hypot(...floor.map((v, k) => v - from[k])) : null];
        /* With `high` a deck is a thin plate in the height of the faces of those who stand on it. */
        if (high) things.filter(t => t.kind === 'stage').forEach(t => ways.push(FGMStageParts.distanceTo({ ...t, z: t.z + t.h + high, h: 0.001 }, ray)));
        else things.filter(t => !['truss', 'tower'].includes(t.kind)).forEach(t => ways.push(FGMStageParts.distanceTo(t, ray)));
        const far = Math.min(...ways.filter(v => v !== null));
        return from.map((v, k) => v + ray.dir[k] * far);
    }

    /* ---- drawing ---- */

    /* Where lights and stage objects are on the screen, with the numbers of the lights. */
    _findPlaces(ctx, lens, { lights, things }) {
        const C = GS.FIELDS.VIEWER_3D;
        const numbers = [];
        this.renderProps.lights = [];
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = GS.FONTS.SMALL_BOLD;
        lights.forEach(l => {
            const seen = lens.see(l.place);
            if (seen[2] < FGMStageLens.NEAR) return;
            const p = lens.flat(seen);
            const r = l.radius * lens.scaleAt(seen[2]);
            this.renderProps.lights.push({ fid: l.fid, x: p.x, y: p.y, r });
            if (l.selected) {
                /* A line to the floor shows how high and where it is. */
                ctx.strokeStyle = C.SELECTED;
                ctx.lineWidth = 1;
                ctx.setLineDash([3, 4]);
                ctx.beginPath();
                lens.line(ctx, l.place, [l.place[0], l.place[1], 0]);
                ctx.stroke();
                ctx.setLineDash([]);
            }
            if (this.showNumbers) numbers.push({ text: String(l.fid), selected: l.selected, far: seen[2], x: p.x, y: p.y - Math.min(60, Math.max(10, r * 0.6)) - 8 });
        });
        this._drawNumbers(ctx, numbers);

        this.renderProps.things = this._mode !== 'build' ? [] : things.flatMap(t => {
            const corners = FGMStageParts.cornersOf(t).map(c => lens.see(c)).filter(c => c[2] >= FGMStageLens.NEAR);
            if (corners.length < 3) return [];
            const outline = FGMStageLens.outline(corners.map(c => lens.flat(c)));
            const [xs, ys] = [outline.map(p => p.x), outline.map(p => p.y)];
            const area = Math.abs(outline.reduce((n, p, i) => { const q = outline[(i + 1) % outline.length]; return n + p.x * q.y - q.x * p.y; }, 0)) / 2;
            const span = (list) => Math.max(...list) - Math.min(...list), mean = (list) => (Math.max(...list) + Math.min(...list)) / 2;
            return [{ id: t.id, outline, area, w: span(xs), h: span(ys), x: mean(xs), y: mean(ys) }];
        });
    }

    /* Selected and near lights first, a number that would cover another one is left out. */
    _drawNumbers(ctx, numbers) {
        const C = GS.FIELDS.VIEWER_3D;
        const drawn = [];
        numbers.sort((a, b) => (b.selected - a.selected) || (a.far - b.far)).forEach(n => {
            const w = ctx.measureText(n.text).width + 8;
            const x = n.x - w / 2, y = n.y - 8;
            if (drawn.some(d => x < d.x + d.w && d.x < x + w && Math.abs(y - d.y) < 16)) return;
            drawn.push({ x, y, w });
            ctx.fillStyle = n.selected ? C.SELECTED : C.LABEL_BG;
            ctx.fillRect(x, y, w, 16);
            ctx.fillStyle = n.selected ? C.VIEWPORT_BG : C.TEXT;
            ctx.fillText(n.text, n.x, n.y + 1);
        });
    }

    /* ---- what belongs to the modes ---- */

    _handleSize() {
        const { w, h } = this.renderProps.view;
        return Math.max(45, Math.min(90, Math.min(w, h) * 0.28));
    }

    _drawWork(ctx, view, { lights, things }) {
        const C = GS.FIELDS.VIEWER_3D, d = this._drag;
        this.renderProps.handles = [];
        const selected = lights.filter(l => l.selected), picked = this._mode === 'build' ? things.filter(t => this._things.has(t.id)) : [];
        if (this._mode === 'move' || this._mode === 'build') {
            const figure = this._figureNow();
            if (picked.length) this._drawHandles(ctx, this._topOf(picked));
            else if (figure) this._drawFigure(ctx, figure);
            else if (selected.length && this._mode === 'move' && this._tool !== 'arrange') this._drawHandles(ctx, [0, 1, 2].map(k => selected.reduce((n, l) => n + l.place[k], 0) / selected.length));
            ctx.strokeStyle = GS.STATUS.WARN;
            ctx.lineWidth = 2;
            ctx.strokeRect(view.x + 1, view.y + 1, view.w - 2, view.h - 2);
        }
        if (this._mode === 'aim' && this._aimed) this._drawTarget(ctx, this._aimed);
        if (d && d.box) {
            ctx.fillStyle = C.BOX;
            ctx.fillRect(d.box.x, d.box.y, d.box.x2 - d.box.x, d.box.y2 - d.box.y);
            ctx.strokeStyle = C.SELECTED;
            ctx.lineWidth = 1;
            ctx.strokeRect(d.box.x + 0.5, d.box.y + 0.5, d.box.x2 - d.box.x, d.box.y2 - d.box.y);
        }

        const missed = FGMStageEdit.missed;
        const text = this._note && Date.now() < this._note.until ? this._note.text
            : d && d.text ? d.text
                : this._mode === 'aim' && this._aimed && missed.length ? `${missed.slice(0, 5).join(', ')}${missed.length > 5 ? ' …' : ''} cannot get there`
                    : this._mode === 'build' ? this._buildText(picked, things)
                    : !lights.length || selected.length ? ''
                        : this._mode === 'move' && this._tool === 'arrange' ? 'Select lights, the first and the last one are the ends' : this._mode === 'move' ? 'Drag a light, or a box around some' : this._mode === 'aim' ? 'Tap moving heads, then the floor' : '';
        if (!text) return;
        ctx.font = GS.FONTS.LABEL;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const shown = this._fit(ctx, text, view.w - 24), w = ctx.measureText(shown).width + 16;
        const y = view.y + (this._tools().length ? this.buttonHeight : 0) + 16;
        ctx.fillStyle = C.LABEL_BG;
        ctx.fillRect(view.x + (view.w - w) / 2, y - 11, w, 22);
        ctx.fillStyle = C.TEXT;
        ctx.fillText(shown, view.x + view.w / 2, y + 1);
    }

    _buildText(picked, things) {
        if (!things.length) return 'Truss, stage, people: press + Add';
        if (!picked.length) return 'Tap a stage object, or drag it';
        if (picked.length > 1) return `${picked.length} stage objects`;
        const { kind, l, w, h, z } = picked[0], m = FGMStageTools.metres;
        const size = { truss: m(l), tower: m(h), person: m(h), wall: `${m(l)} × ${m(h)}` }[kind] || `${m(l)} × ${m(w)} × ${m(h)}`;
        return `${SceneryCore.kindOf(kind)?.label || kind} ${size}${z ? ` · ${m(z)} up` : ''}`;
    }

    /* The line or circle the lights are on, with round handles. */
    _drawFigure(ctx, figure) {
        const lens = this._lens, places = this._fids().map(fid => FGMStageView.scene().lights.find(l => l.fid === fid).place);
        const c = this._circle;
        const handles = figure === 'line' ? { 'figure-first': places[0], 'figure-last': places[places.length - 1] } : { 'figure-middle': c.middle, 'figure-rim': places[0] };
        ctx.strokeStyle = GS.STATUS.WARN;
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        if (figure === 'line') lens.line(ctx, places[0], places[places.length - 1]);
        else {
            const at = (i) => { const a = (c.start + c.arc * i / 48) * Math.PI / 180; return [c.middle[0] + Math.cos(a) * c.radius, c.middle[1] + Math.sin(a) * c.radius, c.middle[2]]; };
            for (let i = 0; i < 48; i++) lens.line(ctx, at(i), at(i + 1));
            lens.line(ctx, c.middle, places[0]);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        Object.entries(handles).forEach(([key, place]) => {
            const seen = lens.see(place);
            if (seen[2] < FGMStageLens.NEAR) return;
            const p = lens.flat(seen);
            ctx.beginPath();
            ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
            ctx.fillStyle = GS.FIELDS.VIEWER_3D.BUTTON_MOVE;
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.stroke();
            this.renderProps.handles.push({ key, points: [p, p] });
        });
    }

    /* The arrows of stage objects are over them, inside they would be in the way. */
    _topOf(things) {
        return [t => t.x, t => t.y, t => t.z + t.h].map(of => things.reduce((n, t) => n + of(t), 0) / things.length);
    }

    /* Arrows (or rings) at this place, always the same size on the screen. */
    _drawHandles(ctx, middle) {
        const C = GS.FIELDS.VIEWER_3D, lens = this._lens;
        const drag = this._drag && this._drag.kind === 'move' && this._drag.moved ? this._drag : null;
        const seen = lens.see(middle);
        if (seen[2] < 0.3) return;
        const length = this._handleSize() / lens.scaleAt(seen[2]);
        Object.entries(FGMStageEdit.AXES).forEach(([key, axis], i) => {
            const name = this._turns ? `turn-${key}` : key;
            if ((drag && drag.handle !== name) || (this._turns && this._mode === 'build' && key !== 'z')) return;
            const [u, v] = [1, 2].map(n => FGMStageEdit.AXES['xyz'[(i + n) % 3]]);
            const world = this._turns
                ? Array.from({ length: 41 }, (_, n) => n / 20 * Math.PI).map(a => middle.map((m, k) => m + (u[k] * Math.cos(a) + v[k] * Math.sin(a)) * length))
                : [0.35, 1].map(part => middle.map((m, k) => m + axis[k] * length * part));
            const eyes = world.map(p => lens.see(p));
            if (eyes.some(p => p[2] < FGMStageLens.NEAR)) return;
            const points = eyes.map(p => lens.flat(p));
            const [a, b] = points;
            /* An arrow that points at the camera cannot be dragged. */
            if (!this._turns && Math.hypot(b.x - a.x, b.y - a.y) < 14) return;
            ctx.strokeStyle = ctx.fillStyle = C.AXES[key];
            ctx.lineWidth = drag ? 4 : 3;
            ctx.beginPath();
            points.forEach((p, n) => { if (n) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
            ctx.stroke();
            if (!this._turns) {
                const way = Math.atan2(b.y - a.y, b.x - a.x);
                FGMStageLens.path(ctx, [0, 2.5, -2.5].map(turn => ({ x: b.x + Math.cos(way + turn) * 10, y: b.y + Math.sin(way + turn) * 10 })));
                ctx.fill();
            }
            this.renderProps.handles.push({ key: name, points });
        });
    }

    /* A cross where the heads point, with a line down when it is not on the floor. */
    _drawTarget(ctx, [x, y, z]) {
        const seen = this._lens.see([x, y, z]);
        if (seen[2] < FGMStageLens.NEAR) return;
        const p = this._lens.flat(seen);
        ctx.strokeStyle = GS.STATUS.WARN;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
        [[-15, 0, -4, 0], [4, 0, 15, 0], [0, -15, 0, -4], [0, 4, 0, 15]].forEach(([a, b, c, e]) => { ctx.moveTo(p.x + a, p.y + b); ctx.lineTo(p.x + c, p.y + e); });
        if (z > 0.1 && z < 5) this._lens.line(ctx, [x, y, z], [x, y, 0]);
        ctx.stroke();
    }

    render({ x, y, sx, sy }) {
        const ctx = HCW.ctx;
        if (!ctx) return;
        const C = GS.FIELDS.VIEWER_3D;
        const scene = FGMStageView.scene(), { lights, things, unplaced } = scene;
        const view = this.renderProps.view = { x, y: y + this.titleHeight, w: sx, h: Math.max(20, sy - this.titleHeight - this.buttonHeight * 2) };
        if (!this._eye) this._eye = this.camera ? { ...this.camera } : this._lookFrom(0.35, 0.22);

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, sx, sy);
        ctx.clip();
        ctx.fillStyle = C.BACKGROUND;
        ctx.fillRect(x, y, sx, sy);

        ctx.save();
        ctx.beginPath();
        ctx.rect(view.x, view.y, view.w, view.h);
        ctx.clip();
        const lens = this._lens = new FGMStageLens(this._eye, view);
        const options = { haze: this.haze, floor: this._floor(this._bounds(scene)), picked: this._mode === 'build' ? this._thingIds() : [] };
        if (!FGMStageGL.draw(ctx, lens, scene, options)) FGMStageCanvas.draw(ctx, lens, scene, options);
        this._findPlaces(ctx, lens, scene);
        this._drawWork(ctx, view, scene);
        if (!lights.length && !things.length && this._mode !== 'build') {
            ctx.font = GS.FONTS.SMALL;
            ctx.fillStyle = GS.PALETTE.TEXT_SECONDARY;
            ctx.textAlign = 'center';
            ctx.fillText(this._fit(ctx, 'No fixtures patched — Menu → Patch', sx - 16), x + sx / 2, view.y + 24);
        }
        ctx.restore();

        this._drawFrame(ctx, x, y, sx, sy, !lights.length ? '' : unplaced ? `${unplaced} without a place` : `${lights.length} lights`);
        ctx.restore();
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
    }

    _drawFrame(ctx, x, y, sx, sy, note) {
        const C = GS.FIELDS.VIEWER_3D;
        const blind = FGMFixtureViewer.blindLabel();
        ctx.fillStyle = blind ? GS.HEADER.BLIND_BG : GS.HEADER.BG;
        ctx.fillRect(x, y, sx, this.titleHeight);
        ctx.fillStyle = GS.HEADER.ACCENT_LINE;
        ctx.fillRect(x, y + this.titleHeight - 2, sx, 2);
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.font = GS.FONTS.TITLE;
        ctx.fillStyle = GS.PALETTE.TEXT_PRIMARY;
        const title = this._fit(ctx, `${this.getLabel()}${blind ? ` · ${blind}` : ''}`, sx - 16);
        ctx.fillText(title, x + 8, y + this.titleHeight / 2);
        const left = sx - ctx.measureText(title).width - 28;
        ctx.font = GS.FONTS.SMALL;
        ctx.fillStyle = GS.PALETTE.TEXT_SECONDARY;
        ctx.textAlign = 'right';
        ctx.fillText(this._fit(ctx, note, left), x + sx - 8, y + this.titleHeight / 2);

        const tools = this._tools(), low = y + sy - this.buttonHeight * 2;
        this.renderProps.buttons = [
            ...this._drawButtons(ctx, tools, x, y + this.titleHeight + 2, Math.min(sx, tools.length * 125)),
            ...this._drawButtons(ctx, HCW3DViewerField.MODES, x, low + 2, sx),
            ...this._drawButtons(ctx, this._buttons(), x, low + this.buttonHeight + 2, sx)
        ];
    }

    _drawButtons(ctx, list, x, y, width) {
        const C = GS.FIELDS.VIEWER_3D, gap = 3, h = this.buttonHeight - 4;
        const w = (width - gap * (list.length + 1)) / list.length;
        ctx.font = w < 50 ? GS.FONTS.TINY_BOLD : GS.FONTS.SMALL_BOLD;
        ctx.textAlign = 'center';
        return list.map((b, i) => {
            const rect = { key: b.key, x: x + gap + i * (w + gap), y, w, h };
            const on = b.on ?? this._isOn(b.key);
            const moves = b.key === 'move' || b.key === 'build';
            const color = !on ? GS.PALETTE.TEXT_SECONDARY : moves ? GS.STATUS.WARN : GS.PALETTE.ACCENT_GREEN;
            ctx.fillStyle = !on ? C.BUTTON_BG : moves ? C.BUTTON_MOVE : C.BUTTON_ACTIVE;
            ctx.fillRect(rect.x, rect.y, w, h);
            ctx.strokeStyle = on ? color : C.BUTTON_BORDER;
            ctx.lineWidth = 1;
            ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, w - 1, h - 1);
            ctx.fillStyle = color;
            const label = b.short && ctx.measureText(b.label).width > w - 4 ? b.short : b.label;
            ctx.fillText(this._fit(ctx, label, w - 4), rect.x + w / 2, rect.y + h / 2 + 1);
            return rect;
        });
    }
}

globalThis.HCW3DViewerField = HCW3DViewerField;
