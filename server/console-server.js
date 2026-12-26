const path = require('path');
require('./console-core.js');
const ShowStore = require('./show-store.js');
const ConsoleEngine = require('./console-engine.js');
const CommandEngine = require('./command-engine.js');
const UndoHistory = require('./undo-history.js');
const CueTexts = require('./cue-texts.js');
const WindowBin = require('./window-bin.js');
const Inputs = require('./inputs.js');

const FLUSH_MS = 15;
const PLAYBACK_UPDATE_MS = 100;
const VIEW_RATE = 10;
const MAX_WAITING = 32 * 1024;
const PING_MS = 1000;
const SILENT_MS = 4000;
const GONE_MS = 15000;

class ConsoleServer {
    constructor({ showsDir = path.join(__dirname, '..', 'shows') } = {}) {
        this.clients = new Map();
        this._nextClientId = 1;
        this._current = null;

        this.store = new ShowStore(showsDir);
        globalThis.FGMShowHandler = this.store;

        this.engine = new ConsoleEngine({
            broadcast: (msg) => this._broadcast(msg),
            remoteCount: () => this.clients.size,
            screens: () => [...this.clients].filter(([ws]) => !(ws.bufferedAmount > MAX_WAITING)).map(([ws, { view }]) => ({ view, send: (data) => this._send(ws, data) }))
        });

        this.inputs = new Inputs({
            run: (line, client) => CommandEngine.run(line, { client, history: this.history }),
            begin: (line, action = null) => this._beginAction({ type: 'cmd', line: line || '' }, action),
            changed: () => this._changed(),
            invalidate: () => this.engine.invalidate(),
            toScreen: (client, msg) => {
                const ws = [...this.clients].find(([, c]) => c.id === client)?.[0];
                if (!ws) return false;
                this._send(ws, msg);
                return true;
            }
        });
        this.engine.dmxIn = this.inputs.dmx;
        this.engine.nodes.onDmx = (packet, rinfo, port) => this.inputs.dmx.receive(packet, rinfo, port);

        this.api = {
            PatchManager, PatchTools, Programmer, Effects, FixtureGrid, Mapping, Pools, Sequences, Speed, Scenery, Park,
            Show: this._showApi(),
            ArtNetNodes: this.engine.nodes,
            Inputs: this.inputs,
            Console: { run: (line) => this._run(line) }
        };

        this._typesVersion = 0;
        this.cueTexts = new CueTexts();
        this._last = null;
        this._pagesFrom = null;
        this._pagesUntouched = false;
        this._flushTimer = null;
        this.history = new UndoHistory((step, side) => this._restoreStep(step, side));
        this._action = null;
        this._moves = [];
        this._restoring = false;

        this._wire();
        this.store.startup();
        this._syncEngine();
        this._last = this._snapshot();
    }

    _wire() {
        Pools.init();
        Pools.uiRequest = (request) => {
            if (!this._current) return false;
            this._send(this._current, { type: 'ui', request });
            return true;
        };
        Sequences.uiRequest = Pools.uiRequest;
        Pools.askedBy = () => this.clients.get(this._current)?.id ?? null;

        PatchManager.on((event) => {
            if (event === 'typesChanged') this._typesVersion++;
            if (event === 'patchChanged') FixtureGrid.positions();
            this.engine.invalidate();
            this._changed();
        });
        Programmer.on(() => { this.engine.invalidate(); this._changed(); });
        Effects.on(() => {
            this.engine.setEffects(Effects.list());
            if (this.engine.playback.hasEffects()) this.engine.playback.presetsChanged();
            this._changed();
        });
        Masters.on((event, data) => {
            if (event === 'sequence') this.engine.playback.masterChanged(data.slot, data.before, data.level);
            this.engine.invalidate();
            this._changed();
        });
        Speed.on((event) => {
            if (event !== 'bpm') return;
            this.engine.setEffects(Effects.list());
            if (this.engine.playback.hasEffects()) this.engine.playback.presetsChanged();
            this._changed();
        });
        FixtureGrid.on(() => this._changed());
        Scenery.on(() => this._changed());
        Park.on(() => { this.engine.invalidate(); this._changed(); });
        Mapping.on(() => this._changed());
        Pools.on((event) => {
            if (event === 'presetEdited') {
                if (Effects.list().some(e => e.wave === 'steps')) this.engine.setEffects(Effects.list());
                this.engine.playback.presetsChanged();
                this.engine.invalidate();
            }
            this._changed();
        });
        Sequences.on((event, data) => {
            if (event === 'moved') this._sequencesSwapped(data);
            this.engine.invalidate();
            this._changed();
        });
        this.engine.playback.onChange = () => { this.engine.invalidate(); this._changed(); };
        setInterval(() => { if (this.engine.playback.hasRunning()) this._changed(); }, PLAYBACK_UPDATE_MS);
        setInterval(() => this._checkScreens(), PING_MS);

        this.store.on((event) => {
            if (event === 'dirty') { setImmediate(() => this._changed()); return; }
            if (event === 'saving') { this._flush(); return; }
            if (event !== 'loaded') return;
            this._typesVersion++;
            this.engine.playback.releaseAll();
            this.engine.playback.lastUsed = null;
            this.engine.programmer.reset();
            this.engine.macros.reset();
            this._syncEngine();
            this._pagesFrom = null;
            this.history.clear();
            this._last = this._snapshot();
            this.clients.forEach((_, ws) => this._send(ws, this._fullState()));
            this.engine.monitorDirty();
        });
    }

    _syncEngine() {
        this.engine.setSettings(this.store.getShowFile().settings.artnet);
        this.engine.setSacnSettings(this.store.getShowFile().settings.sacn);
        this.engine.setEffects(Effects.list());
        this.inputs.configure(this.store.getShowFile().settings.input);
    }

    attach(ws, req) {
        const address = req && req.socket ? req.socket.remoteAddress : '?';
        const client = {
            id: this._nextClientId++, name: null, address,
            userAgent: req && req.headers ? String(req.headers['user-agent'] || '') : '',
            connectedAt: Date.now(),
            heardAt: performance.now(),
            view: { rate: VIEW_RATE, seen: null, next: 0 },
            stats: { inMsgs: 0, inBytes: 0, outMsgs: 0, outBytes: 0, cmds: 0, calls: 0, lastIn: null }
        };
        this.clients.set(ws, client);
        console.log(`[Console] remote #${client.id} connected (${address}) — ${this.clients.size} connected`);

        ws.on('pong', () => { client.heardAt = performance.now(); });
        ws.on('message', (data, isBinary) => {
            client.heardAt = performance.now();
            client.stats.inMsgs++;
            client.stats.inBytes += data.length || 0;
            client.stats.lastIn = Date.now();
            if (isBinary) return;
            let msg;
            try { msg = JSON.parse(data.toString()); } catch (e) { return; }
            this._current = ws;
            try {
                this.handle(ws, msg);
            } catch (e) {
                console.error('[Console] message failed:', msg && msg.type, e);
            } finally {
                this._current = null;
            }
        });
        ws.on('error', (e) => console.warn(`[Console] remote #${client.id}: ${e.message}`));
        ws.on('close', () => {
            this.clients.delete(ws);
            if (this._pagesFrom === ws) this._pagesFrom = null;
            this._letGo(client);
            this.inputs.clientGone(client.id);
            console.log(`[Console] remote #${client.id} disconnected — ${this.clients.size} connected, output keeps running`);
        });

        this._flush();
        this._send(ws, { type: 'hello', server: 'vt-dmx-console', client: client.id, effects: EffectCurve.WAVES });
        this._send(ws, this._fullState());
        this.engine.sendStatus();
    }

    _checkScreens(now = performance.now()) {
        const late = now - (this._checkedAt ?? now) > PING_MS * 2;
        this._checkedAt = now;
        this.clients.forEach((client, ws) => {
            if (!ws.ping) return;
            if (late) client.heardAt = now;
            const silent = now - client.heardAt;
            if (silent > GONE_MS) { ws.terminate(); return; }
            if (silent > SILENT_MS) this._letGo(client);
            if (ws.readyState === 1) ws.ping();
        });
    }

    _letGo(client) {
        this.engine.playback.releaseFlashes(client.id);
        this.inputs.releaseScreen(client.id);
        Pools.screenGone(client.id);
    }

    _sequencesSwapped(move) {
        this._moves.push(move);
        this.engine.playback.swapped(move.from, move.to);
        if (WindowBin.swapSequences(this.store.getShowFile(), move.from, move.to)) this._pagesFrom = null;
    }

    _beginAction(msg, action = null) {
        action = action || UndoHistory.actionOf(msg);
        if (this._flushTimer && this._action && this._action.key !== action.key) this._flush();
        this._action = action;
    }

    _run(line) {
        return CommandEngine.run(line, { client: this.clients.get(this._current)?.id, history: this.history });
    }

    _restoreStep(step, side) {
        if (step.window) this._restoreWindow(step, side);
        else this._restoreState(step, side);
        this._restoring = true;
        this._flush();
        this._restoring = false;
    }

    _restoreWindow(step, side) {
        const show = this.store.getShowFile();
        this._pagesFrom = null;
        if (side === 0) {
            const data = WindowBin.put(show, step.window);
            step.window.back = !!data;
            if (data) step.window.data = data;
        } else if (step.window.back) {
            step.window = WindowBin.take(show, step.window.layout, step.window.data.id) || step.window;
        }
    }

    _restoreState(step, side) {
        const show = this.store.getShowFile();
        if (step.patch) PatchManager.restorePatch(JSON.parse(step.patch[side]), step.types);
        Object.entries(step.memory).forEach(([k, pair]) => { show.memory[k] = pair[side] === undefined ? {} : JSON.parse(pair[side]); });
        if (step.cues) CueTexts.restore(step.cues, side);
        UndoHistory.restoreBeside(step, side, show.memory);
        Programmer.restore([...step.values].map(([key, pair]) => [key, pair[side]]), JSON.parse(step.selection[side]));
        if (step.memory.fixtureGrid) FixtureGrid.notify();
        if (step.memory.effects || step.memory.pools) Effects.notify();
        (side ? step.moves : [...step.moves].reverse()).forEach(move => this._sequencesSwapped(move));
        if (step.memory.pools) Pools.notify();
        if (step.memory.parked) Park.notify();
        this.engine.playback.refresh(CueTexts.moved(step.cues, side));
    }

    handle(ws, msg) {
        if (msg.type === 'cmd' || msg.type === 'call') this._beginAction(msg);
        switch (msg.type) {
            case 'cmd': {
                this._count(ws, 'cmds');
                const result = this._run(msg.line);
                if (!result.ok) console.warn(`[Console] "${msg.line}": ${result.error}`);
                this._changed();
                return;
            }
            case 'call': {
                this._count(ws, 'calls');
                let reply;
                try {
                    const result = this._call(msg.target, msg.method, Array.isArray(msg.args) ? msg.args : []);
                    reply = { type: 'reply', id: msg.id, ok: true, result: result === undefined ? null : result };
                } catch (e) {
                    this.cueTexts.forget();
                    console.warn(`[Console] ${msg.target}.${msg.method} failed: ${e.message}`);
                    reply = { type: 'reply', id: msg.id, ok: false, error: e.message };
                }
                this._flush();
                this._send(ws, reply);
                return;
            }
            case 'view': {
                const { view } = this.clients.get(ws) || {};
                if (view) view.rate = Math.max(1, Math.min(44, Number(msg.rate) || VIEW_RATE));
                return;
            }
            case 'midi':
                this.inputs.screenMidi(this.clients.get(ws)?.id, msg.device, msg.data, this.clients.get(ws)?.address);
                return;
            case 'hello': {
                const c = this.clients.get(ws);
                if (c && msg.client) c.name = String(msg.client).slice(0, 60);
                return;
            }
        }
    }

    _call(target, method, args) {
        const allowed = REMOTE_API[target];
        if (!allowed || !allowed.includes(method)) throw new Error(`${target}.${method} is not allowed`);
        const obj = this.api[target];
        const result = obj[method](...args);
        this._changed();
        return result === undefined ? undefined : JSON.parse(JSON.stringify(result));
    }

    _showApi() {
        const store = this.store;
        return {
            changeWindows: (changes, layout = null, untouched = false) => {
                const corrected = WindowBin.change(store.getShowFile(), layout, changes || {});
                this._pagesFrom = this._current;
                this._pagesUntouched = untouched === true;
                return corrected;
            },
            removeWindow: (id, layout = null) => {
                const bin = WindowBin.take(store.getShowFile(), layout, id);
                if (!bin) return false;
                this.history.recordWindow(bin);
                this._pagesFrom = this._current;
                return true;
            },
            addLayout: (name, from = null) => {
                const show = store.getShowFile();
                const clean = String(name || '').trim().slice(0, 40);
                if (!clean || clean === '__proto__') throw new Error('Name is empty');
                if (Object.hasOwn(show.layouts, clean)) throw new Error(`"${clean}" exists already`);
                this._pagesFrom = null;
                show.layouts[clean] = JSON.parse(JSON.stringify((from !== null && show.layouts[from]) || show.pages.content));
                return clean;
            },
            removeLayout: (name) => {
                const show = store.getShowFile();
                if (!Object.hasOwn(show.layouts, name)) return false;
                this._pagesFrom = null;
                this.history.forgetLayout(name);
                delete show.layouts[name];
                return true;
            },
            setGrid: (size) => {
                const n = Number(size);
                if (![25, 50, 100].includes(n)) throw new Error('The grid is 25, 50 or 100');
                const show = store.getShowFile();
                show.hcwSettings = { ...show.hcwSettings, everyPixelX: n, everyPixelY: n };
                return true;
            },
            setArtnet: (changes) => {
                const show = store.getShowFile();
                show.settings.artnet = { ...ShowDefaults.ARTNET, ...show.settings.artnet, ...(changes || {}) };
                show.settings.artnet.routes = OutputRouting.cleanRoutes(show.settings.artnet.routes, 'artnet');
                show.settings.artnet.unrouted = show.settings.artnet.unrouted !== false;
                this.engine.setSettings(show.settings.artnet);
                return show.settings.artnet;
            },
            setSacn: (changes) => {
                const show = store.getShowFile();
                const next = { ...ShowDefaults.SACN, ...show.settings.sacn, ...(changes || {}) };
                next.mode = next.mode === 'unicast' ? 'unicast' : 'multicast';
                next.universeStart = Math.max(1, Math.min(63999, Math.round(Number(next.universeStart) || 1)));
                next.priority = Math.max(0, Math.min(200, Math.round(Number(next.priority) || 0)));
                next.sourceName = String(next.sourceName || '').slice(0, 63) || ShowDefaults.SACN.sourceName;
                next.routes = OutputRouting.cleanRoutes(next.routes, 'sacn');
                next.unrouted = next.unrouted !== false;
                show.settings.sacn = next;
                this.engine.setSacnSettings(next);
                return next;
            },
            setInput: (changes) => {
                const show = store.getShowFile();
                show.settings.input = Inputs.clean({ ...show.settings.input, ...(changes || {}) });
                this.inputs.configure(show.settings.input);
                return show.settings.input;
            },
            setSettings: (changes) => {
                const show = store.getShowFile();
                const { artnet, sacn, input, ...rest } = changes || {};
                Object.assign(show.settings, rest);
                if ('colorMix' in rest) { this.engine.setEffects(Effects.list()); this.engine.playback.presetsChanged(); }
                return show.settings;
            },
            setDescription: (text) => {
                store.getShowFile().description = String(text || '').trim().slice(0, 300);
                return true;
            },
            setName: (name) => {
                const clean = String(name || '').trim();
                if (!clean) throw new Error('Name is empty');
                store.getShowFile().name = clean;
                return store.info();
            },
            setPageName: (page, name) => {
                const n = Number(page);
                if (!Number.isInteger(n) || n < 0) throw new Error('Invalid page');
                const show = store.getShowFile();
                show.pageNames = show.pageNames || {};
                const clean = String(name || '').trim().slice(0, 40);
                if (clean) show.pageNames[n] = clean;
                else delete show.pageNames[n];
                return show.pageNames;
            },
            info: () => store.info(),
            list: () => store.list(),
            save: () => store.save(),
            saveAs: (name) => store.saveAs(name),
            newShow: (name) => store.newShow(name || 'New Show'),
            open: (fileName) => store.open(fileName),
            remove: (fileName) => store.remove(fileName),
            upload: (data) => store.upload(data),
            export: () => store.exportJSON(true)
        };
    }

    _changed() {
        this.inputs.feedback.changed();
        if (this._flushTimer) return;
        this._flushTimer = setTimeout(() => {
            try { this._flush(); } catch (e) { console.error('[Console] update failed:', e); }
        }, FLUSH_MS);
    }

    static get SHOW_KEYS() {
        return ['version', 'name', 'description', 'createdByHCWType', 'info', 'settings', 'hcwSettings', 'media', 'pageNames'];
    }

    _snapshot() {
        const show = this.store.getShowFile();
        const values = new Map();
        Programmer.snapshotValues().forEach((v, k) => values.set(k, v));
        const sigs = {};
        ConsoleServer.SHOW_KEYS.forEach(k => { sigs[k] = JSON.stringify(show[k]); });
        const memory = {};
        Object.keys(show.memory || {}).forEach(k => {
            if (k !== 'programmer' && k !== 'sequences') memory[k] = JSON.stringify(show.memory[k]);
        });
        const rt = Pools.runtimeJSON();
        return {
            types: this._typesVersion,
            typeList: { ...PatchManager._types },
            patch: JSON.stringify(PatchManager.toJSON()),
            values,
            selection: JSON.stringify(Programmer.selection),
            highlight: Programmer.highlight,
            isolate: Programmer.isolate,
            blind: JSON.stringify(Programmer.blind),
            attribute: Programmer.attribute,
            runtime: JSON.stringify({ ...rt, message: Pools.message }),
            playback: JSON.stringify(this.engine.playback.runtimeJSON()),
            masters: JSON.stringify(Masters),
            playbackValues: this.engine.playback.snapshotValues(),
            show: sigs,
            memory,
            cues: this.cueTexts.read(),
            pages: JSON.stringify(show.pages.content),
            layouts: Object.fromEntries(Object.entries(show.layouts).map(([name, pages]) => [name, JSON.stringify(pages)])),
            file: JSON.stringify([this.store.fileName, show.name, this.store.dirty, this.store.savedAt])
        };
    }

    _flush() {
        clearTimeout(this._flushTimer);
        this._flushTimer = null;
        if (!this._last) return;

        const now = this._snapshot();
        const last = this._last;
        const show = this.store.getShowFile();
        const msg = { type: 'state' };
        let persistent = false;

        if (now.types !== last.types) { msg.typeRefs = this.store.types.refs(PatchManager._types); persistent = true; }
        if (now.patch !== last.patch || msg.typeRefs) { msg.patch = PatchManager.toJSON(); persistent = true; }

        const set = [];
        const del = [];
        const changed = [];
        const sig = (v) => `${v[2]}|${v[3]}|${v[4]}|${v[5] ? `${v[5].pool} ${v[5].slot}` : ''}`;
        now.values.forEach((v, k) => {
            const before = last.values.get(k);
            if (before && sig(before) === sig(v)) return;
            set.push(v);
            changed.push([k, before || null, v]);
        });
        last.values.forEach((v, k) => {
            if (now.values.has(k)) return;
            del.push([v[0], v[1]]);
            changed.push([k, v, null]);
        });
        if (!this._restoring) this.history.record(last, now, changed, this._action, this._moves);
        this._moves = [];
        const programmer = {};
        if (set.length) programmer.set = set;
        if (del.length) programmer.del = del;
        if (now.selection !== last.selection) programmer.selection = Programmer.selection;
        if (now.highlight !== last.highlight) programmer.highlight = Programmer.highlight;
        if (now.isolate !== last.isolate) programmer.isolate = Programmer.isolate;
        if (now.blind !== last.blind) programmer.blind = Programmer.blind;
        if (now.attribute !== last.attribute) programmer.attribute = Programmer.attribute;
        if (Object.keys(programmer).length) { msg.programmer = programmer; persistent = true; }

        if (now.runtime !== last.runtime) msg.runtime = Pools.runtimeJSON();
        if (now.playback !== last.playback) msg.playback = JSON.parse(now.playback);
        if (now.masters !== last.masters) msg.masters = Masters.toJSON();

        const pvSet = [];
        const pvDel = [];
        now.playbackValues.forEach((v, k) => {
            const before = last.playbackValues ? last.playbackValues.get(k) : null;
            if (!before || before[4] !== v[4] || before[5] !== v[5] || before[3] !== v[3]) pvSet.push(v);
        });
        if (last.playbackValues) last.playbackValues.forEach((v, k) => { if (!now.playbackValues.has(k)) pvDel.push([v[0], v[1]]); });
        if (pvSet.length || pvDel.length) msg.playbackValues = { set: pvSet, del: pvDel };

        ConsoleServer.SHOW_KEYS.forEach(k => {
            if (now.show[k] !== last.show[k]) { (msg.show = msg.show || {})[k] = show[k]; persistent = true; }
        });
        Object.keys(now.memory).forEach(k => {
            if (now.memory[k] !== last.memory[k]) { (msg.memory = msg.memory || {})[k] = show.memory[k]; persistent = true; }
        });
        const cues = CueTexts.changes(last.cues, now.cues);
        if (cues) { msg.cues = cues; persistent = true; }
        if (now.file !== last.file) msg.file = this.store.info();

        const layout = {};
        if (now.pages !== last.pages) layout.pages = show.pages.content;
        new Set([...Object.keys(now.layouts), ...Object.keys(last.layouts)]).forEach(name => {
            if (now.layouts[name] !== last.layouts[name]) (layout.layouts = layout.layouts || {})[name] = show.layouts[name] || null;
        });
        const pagesChanged = Object.keys(layout).length > 0;
        if (pagesChanged && !this._pagesUntouched) persistent = true;
        this._pagesUntouched = false;

        this._last = now;
        if (persistent) this.store.markDirty();

        const hasState = Object.keys(msg).length > 1;
        if (!hasState && !pagesChanged) return;

        const data = hasState ? JSON.stringify(msg) : null;
        const pagesData = pagesChanged
            ? JSON.stringify({ ...msg, ...layout })
            : null;
        this.clients.forEach((_, ws) => {
            if (pagesData && ws !== this._pagesFrom) this._send(ws, pagesData);
            else if (data) this._send(ws, data);
        });
        if (pagesChanged) this._pagesFrom = null;
    }

    _fullState() {
        const show = this.store.getShowFile();
        const { fixtureTypes, patch, memory, ...rest } = show;
        const { programmer, ...mem } = memory;
        return {
            type: 'state',
            full: true,
            show: { ...rest, memory: mem },
            typeRefs: this.store.types.refs(PatchManager._types),
            patch: PatchManager.toJSON(),
            programmer: {
                full: true,
                set: [...Programmer.snapshotValues().values()],
                selection: Programmer.selection,
                highlight: Programmer.highlight,
                isolate: Programmer.isolate,
                blind: Programmer.blind,
                attribute: Programmer.attribute
            },
            runtime: Pools.runtimeJSON(),
            playback: this.engine.playback.runtimeJSON(),
            masters: Masters.toJSON(),
            playbackValues: { full: true, set: [...this.engine.playback.snapshotValues().values()] },
            file: this.store.info()
        };
    }

    _count(ws, key) {
        const c = this.clients.get(ws);
        if (c) c.stats[key]++;
    }

    _send(ws, msg) {
        if (ws.readyState !== 1) return;
        const data = typeof msg === 'string' || Buffer.isBuffer(msg) ? msg : JSON.stringify(msg);
        const c = this.clients.get(ws);
        if (c) {
            c.stats.outMsgs++;
            c.stats.outBytes += Buffer.isBuffer(data) ? data.length : Buffer.byteLength(data);
        }
        ws.send(data);
    }

    _broadcast(msg) {
        const data = Buffer.isBuffer(msg) ? msg : JSON.stringify(msg);
        this.clients.forEach((_, ws) => this._send(ws, data));
    }
}

module.exports = ConsoleServer;
