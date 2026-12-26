const { assert } = require('./bench.js');
const ConsoleServer = require('../server/console-server.js');
const vm = require('node:vm');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { EventEmitter } = require('node:events');

const showsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shows-'));
process.on('exit', () => fs.rmSync(showsDir, { recursive: true, force: true }));
const server = new ConsoleServer({ showsDir });
const nap = (ms = 30) => new Promise(done => setTimeout(done, ms));

const PUBLIC = path.join(__dirname, '../public');
const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
const compiled = new Map();
const scriptOf = (src) => {
    const file = path.join(PUBLIC, src);
    if (!compiled.has(file)) compiled.set(file, new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file }));
    return compiled.get(file);
};

class FakeCtx {
    constructor(canvas, stats) {
        const own = { canvas, font: '10px Arial', fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1, lineWidth: 1, textAlign: 'left', textBaseline: 'alphabetic' };
        const gradient = { addColorStop() { } };
        const fns = {
            measureText: (t) => {
                const px = Number(/(\d+(?:\.\d+)?)px/.exec(own.font)?.[1]) || 10;
                return { width: String(t).length * px * 0.55, actualBoundingBoxAscent: px * 0.7, actualBoundingBoxDescent: px * 0.2 };
            },
            createLinearGradient: () => gradient, createRadialGradient: () => gradient, createConicGradient: () => gradient, createPattern: () => ({}),
            getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
            createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
            getLineDash: () => [], isPointInPath: () => false,
            drawImage: (img) => {
                stats.calls++;
                if (img && img.broken) { const e = new Error("Failed to execute 'drawImage' on 'CanvasRenderingContext2D': The HTMLImageElement provided is in the 'broken' state."); e.name = 'InvalidStateError'; throw e; }
            },
            fillText: (t, x, y, w) => { stats.calls++; if (stats.texts) stats.texts.push({ t: String(t), x, y, w, font: own.font, align: own.textAlign }); },
            fillRect: (x, y, w, h) => { stats.calls++; if (stats.rects) stats.rects.push({ x, y, w, h, c: own.fillStyle }); }
        };
        return new Proxy(own, {
            get: (o, k) => (k in o ? o[k] : fns[k] || (typeof k === 'string' ? (fns[k] = () => { stats.calls++; }) : undefined)),
            set: (o, k, v) => { o[k] = v; return true; }
        });
    }
}

class Screen {
    constructor({ width = 1280, height = 800, latency = 0, session = {}, local = {} } = {}) {
        this.errors = [];
        this.warnings = [];
        this.listeners = { window: {}, canvas: {} };
        this.stats = { calls: 0, texts: null, rects: null };
        this.sockets = [];
        this.latency = latency;
        const self = this;
        class HTMLCanvasElement {
            constructor() { this.width = 300; this.height = 150; this.style = {}; this.list = {}; }
            getContext(kind) { return kind === '2d' ? (this._ctx = this._ctx || new FakeCtx(this, self.stats)) : null; }
            addEventListener(t, f) { (this.list[t] = this.list[t] || []).push(f); }
            removeEventListener() { }
            getBoundingClientRect() { return { left: 0, top: 0, width: this.width, height: this.height }; }
            toDataURL() { return 'data:image/png;base64,'; }
        }
        this.canvas = new HTMLCanvasElement();
        this.canvas.list = this.listeners.canvas;
        const el = (tag) => {
            const classes = new Set(), kids = new Map(), attrs = {};
            return {
                tagName: tag, style: {}, children: [], textContent: '', innerHTML: '',
                classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
                querySelector(q) { if (!kids.has(q)) kids.set(q, el('x')); return kids.get(q); },
                addEventListener() { }, removeEventListener() { }, appendChild(c) { this.children.push(c); }, removeChild() { }, remove() { }, setAttribute(k, v) { attrs[k] = v; }, getAttribute(k) { return attrs[k] ?? null; }, click() { self.clicked = this; }
            };
        };
        const store = (o) => ({ getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); }, removeItem: (k) => { delete o[k]; } });
        const sandbox = {
            innerWidth: width, innerHeight: height, HTMLCanvasElement,
            console: { log() { }, info() { }, debug() { }, warn: (...a) => this.warnings.push(a.map(String).join(' ')), error: (...a) => this.errors.push(a.map(x => (x && x.stack) || String(x)).join(' ')) },
            setTimeout: (f, ms, ...a) => setTimeout(this._guard(f), ms, ...a), clearTimeout, setInterval: (f, ms, ...a) => setInterval(this._guard(f), ms, ...a), clearInterval, setImmediate, queueMicrotask,
            requestAnimationFrame: (f) => setTimeout(this._guard(() => f(performance.now())), 16), cancelAnimationFrame: clearTimeout,
            performance, URL, Blob, TextEncoder, TextDecoder, AbortController, structuredClone, atob, btoa,
            ArrayBuffer, Uint8Array, Uint8ClampedArray, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Float64Array, DataView,
            sessionStorage: store(session), localStorage: store(local),
            location: { protocol: 'http:', host: 'localhost:6598', hostname: 'localhost', href: 'http://localhost:6598/', reload() { self.reloaded = true; } },
            navigator: { userAgent: 'node', platform: 'Linux', maxTouchPoints: 5, clipboard: { readText: async () => '', writeText: async () => { } } },
            Image: class { set src(v) { this._src = v; } get src() { return this._src; } get complete() { return true; } get naturalWidth() { return this.broken ? 0 : 64; } get naturalHeight() { return this.broken ? 0 : 64; } addEventListener() { } },
            fetch: async (url) => {
                const hash = /^\/api\/types\/(.+)$/.exec(url)?.[1];
                const data = hash && server.store.types.zipped(hash);
                if (data) return { ok: true, status: 200, json: async () => vm.runInContext('JSON.parse', this.ctx)(zlib.gunzipSync(data).toString()) };
                if (url === '/api/gdtf') return { ok: true, status: 200, json: async () => ({ files: [] }) };
                return { ok: false, status: 404, json: async () => ({}) };
            },
            addEventListener: (t, f) => { (this.listeners.window[t] = this.listeners.window[t] || []).push(f); },
            removeEventListener() { }
        };
        sandbox.window = sandbox;
        sandbox.self = sandbox;
        sandbox.document = {
            hidden: false, title: '', body: el('body'), documentElement: el('html'),
            createElement: (tag) => (tag === 'canvas' ? new HTMLCanvasElement() : el(tag)),
            getElementById: (id) => (id === 'hcw-canvas' ? this.canvas : null),
            querySelector: () => null, addEventListener() { }, removeEventListener() { }, hasFocus: () => true,
            head: { appendChild: (s) => {
                if (s.tagName !== 'script') return;
                try { scriptOf(s.src).runInContext(this.ctx); setImmediate(() => s.onload && s.onload()); }
                catch (e) { this.errors.push(e.stack); setImmediate(() => s.onerror && s.onerror(e)); }
            } }
        };
        const later = (f) => (this.latency ? setTimeout(f, this.latency) : setImmediate(f));
        sandbox.WebSocket = class WebSocket {
            static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
            constructor() {
                this.readyState = 0;
                self.sockets.push(this);
                const back = this.back = new EventEmitter();
                Object.assign(back, { readyState: 1, bufferedAmount: 0, close: () => this.drop() });
                back.send = (data) => {
                    if (self.offline) return;
                    const d = Buffer.isBuffer(data) ? data.buffer.slice(data.byteOffset, data.byteOffset + data.length) : String(data);
                    later(() => { if (this.readyState === 1) self._guard(() => this.onmessage({ data: d }))(); });
                };
                setTimeout(() => {
                    if (self.offline) { this.readyState = 3; this.onclose && this.onclose({}); return; }
                    this.readyState = 1; this.onopen({}); server.attach(back);
                }, 1);
            }
            send(data) { if (self.sent) self.sent.push(JSON.parse(data)); later(() => { if (this.readyState === 1) this.back.emit('message', Buffer.from(data), false); }); }
            drop() { if (this.readyState === 3) return; this.readyState = 3; this.back.readyState = 3; this.back.emit('close'); self._guard(() => this.onclose({}))(); }
            close() { this.drop(); }
        };
        this.sandbox = sandbox;
        this.ctx = vm.createContext(sandbox);
        scripts.forEach(src => scriptOf(src).runInContext(this.ctx));
    }

    _guard(f) { return (...a) => { try { return f(...a); } catch (e) { this.errors.push('UNCAUGHT ' + e.stack); this.uncaught = (this.uncaught || 0) + 1; } }; }

    get(name) { return vm.runInContext(name, this.ctx); }
    run(code) { return vm.runInContext(code, this.ctx); }

    async ready() {
        for (let i = 0; i < 400; i++) {
            await nap(10);
            if (this.run('typeof ConsoleLink !== "undefined" && ConsoleLink.ready')) { await nap(40); return this; }
        }
        throw new Error('page did not start: ' + this.errors.join('\n'));
    }

    fire(where, type, e = {}) {
        const ev = { preventDefault() { this.prevented = true; }, stopPropagation() { }, stopImmediatePropagation() { }, target: where === 'canvas' ? this.canvas : this.sandbox, button: 0, buttons: 0, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...e };
        (this.listeners[where][type] || []).slice().forEach(f => this._guard(f)(ev));
        return ev;
    }

    touch(type, ...points) {
        return this.fire('canvas', type, { changedTouches: points.map(([identifier, clientX, clientY]) => ({ identifier, clientX, clientY })) });
    }
    down(id, x, y) { this._at = this._at || {}; this._at[id] = [x, y]; this.touch('touchstart', [id, x, y]); }
    move(id, x, y) { this._at[id] = [x, y]; this.touch('touchmove', [id, x, y]); }
    up(id) { this.touch('touchend', [id, ...this._at[id]]); }
    cancel(id) { this.touch('touchcancel', [id, ...this._at[id]]); }
    tap(x, y, id = 1) { this.down(id, x, y); this.up(id); }
    drag(x1, y1, x2, y2, id = 1, steps = 4) {
        this.down(id, x1, y1);
        for (let i = 1; i <= steps; i++) this.move(id, x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps);
        this.up(id);
    }
    mouse(type, x, y, e = {}) { return this.fire(type === 'mouseup' ? 'window' : 'canvas', type, { clientX: x, clientY: y, target: this.canvas, ...e }); }
    wheel(x, y, deltaY, e = {}) { return this.fire('canvas', 'wheel', { clientX: x, clientY: y, deltaY, deltaX: 0, deltaMode: 0, ...e }); }
    key(key, e = {}) { const ev = { key, code: '', keyCode: 0, ...e }; const r = this.fire('window', 'keydown', ev); this.fire('window', 'keyup', ev); return r; }

    windows(all = false) {
        return this.run('HCW.windows').filter(w => all || !w.hidden).map(w => ({ id: w.id, page: w.pageId, x: w.x, y: w.y, sx: w.sx, sy: w.sy, hidden: w.hidden, field: w.contextfield && w.contextfield.className, label: w.contextfield && w.contextfield.label, loc: w.contextfield && w.contextfield.address && w.contextfield.address.locationId }));
    }
    win(id) { return this.run('HCW.windows').find(w => w.id === id); }
    byLoc(loc) { return this.run('HCW.windows').find(w => w.contextfield && w.contextfield.address && w.contextfield.address.locationId === loc); }
    frame() { this.run('HCWRender.updateFrame()'); }
    page(n) { this.run(`FGMShowHandler.setPageCursor(${n})`); this.frame(); }
    setLayout(pages) { return this.run('(p) => ConsoleLink.Show.setLayout(p)')(this.run('JSON.parse')(JSON.stringify(pages))); }
    call(target, method, ...args) { return this.run('(t, m, a) => ConsoleLink.call(t, m, JSON.parse(a))')(target, method, JSON.stringify(args)); }
}

let universe = 1;
const patch = (name, mode, fid, count = 1) => {
    const typeKey = PatchManager.addType(GenericTypes.create(name));
    return PatchManager.patch({ typeKey, modeName: mode, fid, count, universe: universe++, address: 1 }).fixtures;
};

Screen.prototype.addWindow = async function (key, x, y, sx, sy) {
    this.drag(x + 3, y + 3, x + sx - 1, y + sy - 1, 77);
    await nap(5);
    const menu = this.byLoc('0.003');
    if (!menu) throw new Error('no add menu');
    const field = menu.contextfield;
    const preset = field.presets.find(p => p.getData()._contextAdd === key);
    this.run('(f, p) => FGMEvents.onAction(GLOBAL_TYPES.ACTIONS.PRESET_PRESS, { fieldClass: f, preset: p, presetData: p.getData() })')(field, preset);
    await nap(5);
    const list = this.run('HCW.windows');
    const w = list[list.length - 1];
    const byPlace = list.filter(o => !o.hidden && o.x === x && o.y === y).at(-1) || w;
    return byPlace;
};
Screen.prototype.sync = async function () { this.run('FGMShowHandler.checkLayout()'); await nap(40 + this.latency * 2); };
Screen.prototype.assign = async function (loc, a) { await this.call('Mapping', 'set', loc, a); await nap(40); };
Screen.prototype.tile = function (loc, test) {
    const w = this.byLoc(loc), f = w.contextfield;
    const p = f.presets.find(test);
    return { w, f, p };
};

const beat = () => new Promise(done => setImmediate(done));
Screen.prototype.type = async function (text, { clear = false, enter = false } = {}) {
    if (clear) { this.key('Backspace'); await beat(); }
    for (const c of text) { this.key(c); await beat(); }
    if (enter) { this.key('Enter'); await beat(); }
    await nap(5);
};
Screen.prototype.settings = async function (w) {
    this.tap(w.x + 50, w.y + 4);
    await nap(5);
    return this.byLoc('0.004');
};
Screen.prototype.row = async function (label) {
    const t = this.byLoc('0.004'), f = t.contextfield;
    this.frame();
    const row = f.rows.findIndex(r => r[0] === label);
    if (row < 0) throw new Error('no row ' + label + ' in ' + JSON.stringify(f.rows));
    const cell = () => f.renderProps.cells.find(c => c.rowIndex === row && c.colIndex === 1);
    if (!cell() || cell().y + 30 > t.y + t.sy) { f.scrollY = -Math.max(0, row * 35 - 40); this.frame(); }
    const c = cell();
    this.tap(c.x + c.w / 2, c.y + c.h / 2);
    await nap(5);
};
Screen.prototype.away = async function () { this.tap(3, this.sandbox.innerHeight - 3); await nap(5); };

module.exports = { Screen, server, nap, beat, patch, assert };
