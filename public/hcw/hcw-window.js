/*
 * HCWWindow: one window on the canvas (position, size, page, touch zones,
 * context field) with collision resolving. HCWFactory rebuilds windows from
 * JSON.
 */

class HCWWindow {
    constructor(obj = {}) {
        const defaults = {
            x: 100,
            y: 100,
            sx: 100,
            sy: 100,
            type: GLOBAL_TYPES.WINDOW.TYPE,
            id: HCWWindow._newId(),
            minsizex: 0,
            minsizey: 0,
            basecolor: (typeof GS !== 'undefined' && GS.WINDOW) ? GS.WINDOW.BASE_COLOR : '#454545',
            touchzonecolor: (typeof GS !== 'undefined' && GS.WINDOW) ? GS.WINDOW.TOUCH_ZONE_COLOR : '#969696',
            touchzonehighlightcolor: (typeof GS !== 'undefined' && GS.WINDOW) ? GS.WINDOW.TOUCH_ZONE_HIGHLIGHT_COLOR : '#d6d6d6',
            touchzone: 12,
            touchzones: null,
            boundingbox: null,
            contextwindow: null,
            contextfield: null,
            scrollindex: 1,
            scrollindexratio: 1.2,
            hidden: false,
            pageId: null,
            temp: {},
            data: {}
        };

        this.className = 'HCWWindow';

        Object.assign(this, defaults, obj);

        this._init();
    }

    static _lastId = 0;

    /* Its own number also when windows are made in the same millisecond. */
    static _newId() {
        HCWWindow._lastId = Math.max(Date.now(), HCWWindow._lastId + 1);
        return HCWWindow._lastId;
    }

    toJSON() {
        const { temp, _dragStart, touchzones, boundingbox, contextwindow, hidden, ...persistentData } = this;
        return JSON.parse(JSON.stringify(persistentData));
    }

    setPageId(pageId) {
        this.pageId = pageId;
        return this;
    }

    getPageId() {
        return this.pageId;
    }

    getLocationId() {
        return this.contextfield?.getLocationId();
    }

    getContextField() {
        return this.contextfield;
    }

    onPress(callback) {
        this.onPressCallback = callback;
        return this;
    }

    close() {
        const index = HCW.windows.indexOf(this);
        if (index > -1) {
            HCW.windows.splice(index, 1);
            HCWRender.updateFrame();
        }
    }

    setContextField(contextField) {
        if (contextField !== null) {
            this.contextfield = contextField;
        }
        return this;
    }

    setHidden(hide = true, reRender = true) {
        this.hidden = hide;
        if (typeof HCWRender !== 'undefined' && reRender == true) HCWRender.updateFrame();
        return this;
    }

    getHiddenStatus() {
        return this.hidden
    }

    setId(id) {
        this.id = id;
        return this;
    }

    getId() {
        return this.id;
    }

    setTouchZoneColor(hex) {
        this.touchzonecolor = hex;
        return this;
    }

    setBaseColor(hex) {
        this.basecolor = hex;
        return this;
    }

    setTouchZone(pixels) {
        this.touchzone = pixels;
        _calculateTouchZones();
        return this;
    }

    setMinSizes(sx = 0, sy = 0) {
        this.minsizex = sx;
        this.minsizey = sy;
        if (this.sx < this.minsizex) this.sx = this.minsizex;
        if (this.sy < this.minsizey) this.sy = this.minsizey;
        return this;
    }

    setPosition(x, y) {
        this.x = x;
        this.y = y;
        return this;
    }

    setSize(sx, sy) {
        this.sx = Math.max(sx, this.minsizex || 0);
        this.sy = Math.max(sy, this.minsizey || 0);
        return this;
    }

    _init() {
        this._calculateTouchZones();
        this._calculateBoundingBox();
        this._calculateContextWindow();
    }

    _calculateBoundingBox() {
        this.boundingbox = {
            startx: this.x,
            starty: this.y,
            endx: this.x + this.sx,
            endy: this.y + this.sy
        }
    }

    _calculateContextWindow() {
        this.contextwindow = {
            x: this.x + this.touchzone,
            y: this.y + this.touchzone,
            x2: this.x + this.touchzone + (this.sx - (this.touchzone * 2)),
            y2: this.y + this.touchzone + (this.sy - (this.touchzone * 2))
        }

        this.contextwindow.sx = this.contextwindow.x2 - this.contextwindow.x;
        this.contextwindow.sy = this.contextwindow.y2 - this.contextwindow.y;
    }

    getCenter() {
        return {
            x: this.x + (this.sx / 2),
            y: this.y + (this.sy / 2)
        };
    }

    checkOverlap(other) {
        return (this.x < other.x + other.sx &&
            this.x + this.sx > other.x &&
            this.y < other.y + other.sy &&
            this.y + this.sy > other.y);
    }

    static resolveCollisions(activeWindow) {
        if (!activeWindow || activeWindow.hidden) return true;

        if (typeof HCWGridSnap !== 'undefined' && typeof HCWGridSnap.updateWindows === 'function') {
            HCWGridSnap.updateWindows();
        }

        const area = HCWWindow._area();
        const start = activeWindow._dragStart || null;
        activeWindow._dragStart = null;

        HCWWindow._keepOnScreen(activeWindow, area, start && start.kind === 'resize' ? start : null);

        const visible = HCW.windows.filter(w => !w.hidden);
        let result = HCWWindow._placeAround(activeWindow, visible, area);

        if (start && result.failed.some(w => HCWWindow._overlaps(w, activeWindow))) {
            activeWindow.x = start.x; activeWindow.y = start.y;
            activeWindow.sx = start.sx; activeWindow.sy = start.sy;
            HCWWindow._recalc(activeWindow);
            result = HCWWindow._placeAround(activeWindow, visible, area);
        }

        result.plan.forEach((pos, w) => {
            w.x = pos.x;
            w.y = pos.y;
            HCWWindow._recalc(w);
        });
        return result.failed.length === 0;
    }

    static _area() {
        const gx = (typeof HCW !== 'undefined' && HCW.grid && HCW.grid.pointDistanceX) ? HCW.grid.pointDistanceX : 100;
        const gy = (typeof HCW !== 'undefined' && HCW.grid && HCW.grid.pointDistanceY) ? HCW.grid.pointDistanceY : 100;
        const cw = (typeof HCW !== 'undefined' && HCW.canvas && HCW.canvas.width) ? HCW.canvas.width : Infinity;
        const ch = (typeof HCW !== 'undefined' && HCW.canvas && HCW.canvas.height) ? HCW.canvas.height : Infinity;
        return { gx, gy, w: cw, h: ch };
    }

    static _recalc(w) {
        if (typeof w._calculateTouchZones === 'function') w._calculateTouchZones();
        if (typeof w._calculateBoundingBox === 'function') w._calculateBoundingBox();
        if (typeof w._calculateContextWindow === 'function') w._calculateContextWindow();
    }

    static _keepOnScreen(w, area, resizeStart = null) {
        const { gx, gy } = area;
        const minSx = Math.ceil((w.minsizex || 0) / gx) * gx;
        const minSy = Math.ceil((w.minsizey || 0) / gy) * gy;
        if (resizeStart) {
            if (w.x + w.sx > area.w) w.sx = Math.max(minSx, gx, Math.floor((area.w - w.x) / gx) * gx);
            if (w.y + w.sy > area.h) w.sy = Math.max(minSy, gy, Math.floor((area.h - w.y) / gy) * gy);
        }
        const maxX = Math.max(0, Math.floor((area.w - w.sx) / gx) * gx);
        const maxY = Math.max(0, Math.floor((area.h - w.sy) / gy) * gy);
        w.x = Math.min(Math.max(0, w.x), maxX);
        w.y = Math.min(Math.max(0, w.y), maxY);
        HCWWindow._recalc(w);
    }

    static _overlaps(a, b) {
        return a.x < b.x + b.sx && a.x + a.sx > b.x && a.y < b.y + b.sy && a.y + a.sy > b.y;
    }

    static _placeAround(active, windows, area) {
        const rect = (w, x = w.x, y = w.y) => ({ x, y, sx: w.sx, sy: w.sy });
        const fixed = [rect(active)];
        const plan = new Map();
        const failed = [];

        const others = windows.filter(w => w !== active);
        const displaced = [];
        others
            .slice()
            .sort((a, b) => Number(HCWWindow._overlaps(a, active)) - Number(HCWWindow._overlaps(b, active)))
            .forEach(w => {
                if (fixed.some(f => HCWWindow._overlaps(rect(w), f))) displaced.push(w);
                else fixed.push(rect(w));
            });

        displaced.sort((a, b) => (b.sx * b.sy) - (a.sx * a.sy));
        displaced.forEach(w => {
            const best = HCWWindow._freeSpot(w, fixed, area);
            if (!best) { failed.push(w); return; }
            plan.set(w, { x: best.x, y: best.y });
            fixed.push(rect(w, best.x, best.y));
        });

        return { plan, failed };
    }

    /* The place next to where `w` is that none of `taken` covers, null when there is no room. */
    static _freeSpot(w, taken, { gx, gy, w: width, h: height }) {
        const maxX = Math.floor((width - w.sx) / gx) * gx;
        const maxY = Math.floor((height - w.sy) / gy) * gy;
        let best = null;
        for (let x = 0; x <= maxX; x += gx) {
            for (let y = 0; y <= maxY; y += gy) {
                if (taken.some(t => HCWWindow._overlaps({ x, y, sx: w.sx, sy: w.sy }, t))) continue;
                const score = Math.hypot(x - w.x, (y - w.y) * 1.1);
                if (!best || score < best.score) best = { x, y, score };
            }
        }
        return best;
    }

    /* Moves a window to a page, next to the windows that are there already. */
    static putOnPage(w, page) {
        const always = GLOBAL_CORE.DEFS.PAGES.SHOW_ALWAYS;
        w.setPageId(page);
        const there = HCW.windows.filter(o => o !== w && (o.getPageId() === page || o.getPageId() === always || page === always) && o.getPageId() >= always);
        const taken = there.filter(o => HCWWindow._overlaps(o, w)).length ? HCWWindow._freeSpot(w, there, HCWWindow._area()) : null;
        if (taken) w.setPosition(taken.x, taken.y);
        HCWWindow._recalc(w);
        return w;
    }

    _calculateTouchZones() {
        this.touchzones = {
            top: {
                starty: this.y,
                startx: this.x,
                endy: this.y + this.touchzone,
                endx: this.x + this.sx
            },
            bottom: {
                starty: (this.y + this.sy) - this.touchzone,
                startx: this.x,
                endy: this.y + this.sy,
                endx: this.x + this.sx
            },
            left: {
                starty: this.y,
                startx: this.x,
                endy: this.y + this.sy,
                endx: this.x + this.touchzone
            },
            right: {
                starty: this.y,
                startx: (this.x + this.sx) - this.touchzone,
                endy: this.y + this.sy,
                endx: this.x + this.sx
            }
        }
    }
}

var HCWFactory = {
    classList: {
        HCWWindow, HCWBaseField, HCWFaderField, HCWPresetField,
        HCWPreset, HCWEncoderField, HCWKeyboardField, HCWNumberField,
        HCWColorMapField, HCWTableField, HCWCustomEncoderField,
        HCWSearchField, HCWSearchResult, HCWXYPadField, HCW3DViewerField,
        HCWSettingsField, HCWFixtureSheetField, HCWCurveEditorField, HCWEffectEngineField,
        HCWSequenceEditorField, HCWFixtureViewerField, HCWPanelField, HCWNetworkField, HCWShowField,
        HCWCommandLineField
    },

    serialize(data) {
        return JSON.stringify(data);
    },

    reconstruct(json) {
        let data = json;
        if (typeof json === 'string') {
            try { data = JSON.parse(json); } catch (e) { return json; }
        }

        if (Array.isArray(data)) {
            return data.map(item => this.reconstruct(item));
        }

        if (!data || typeof data !== 'object' || !data.className) {
            return data;
        }

        const TargetClass = this.classList[data.className];
        if (!TargetClass) {
            console.warn(`Class ${data.className} missing from Factory.`);
            return data;
        }
        const instance = new TargetClass();

        for (let key in data) {
            const value = data[key];

            if (key !== "_CLASS_REBUILD_NONE_OVERWRITES") {
                if (value && typeof value === 'object') {
                    if (value.className || Array.isArray(value)) {
                        instance[key] = this.reconstruct(value);
                    } else {
                        instance[key] = value;
                    }
                } else {
                    instance[key] = value;
                }
            }
        }

        this._postLink(instance);

        return instance;
    },

    _postLink(instance) {
        if (instance instanceof HCWWindow) {
            instance._init();
            const field = instance.contextfield || instance.contextField;
            if (field && typeof field === 'object') {
                instance.setContextField(field);
                if (field.setParentWindow) field.setParentWindow(instance);
            }
        }

        if (instance instanceof HCWPresetField && instance.presets) {
            instance.presets.forEach(p => {
                if (p.setParentField) p.setParentField(instance);
            });
        }
    }
};

globalThis.HCWFactory = HCWFactory;