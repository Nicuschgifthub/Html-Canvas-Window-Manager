/*
 * ConsoleServer: the console itself. Owns the whole state (show, patch,
 * programmer, pools, mapping, effects, layout), handles remote WebSocket
 * messages and syncs state to every remote.
 */

const path = require('path');
require('./console-core.js');
const ShowStore = require('./show-store.js');
const ConsoleEngine = require('./console-engine.js');
const CommandEngine = require('./command-engine.js');
const UndoHistory = require('./undo-history.js');

const FLUSH_MS = 15;
const PLAYBACK_UPDATE_MS = 100;

class ConsoleServer {
    constructor({ showsDir = path.join(__dirname, '..', 'shows') } = {}) {
        this.clients = new Map();
        this._nextClientId = 1;
        this._current = null;

        this.store = new ShowStore(showsDir);
        globalThis.FGMShowHandler = this.store;

        this.engine = new ConsoleEngine({
            broadcast: (msg) => this._broadcast(msg),
            remoteCount: () => this.clients.size
        });

        this.api = {
            PatchManager, Programmer, Effects, FixtureGrid, Mapping, Pools, Sequences,
            Show: this._showApi(),
            ArtNetNodes: this.engine.nodes,
            Console: { run: (line) => this._run(line) }
        };

        this._typesVersion = 0;
        this._last = null;
        this._pagesFrom = null;
        this._flushTimer = null;
        this.history = new UndoHistory((step, side) => this._restoreStep(step, side));
        this._action = null;
        this._restoring = false;

        this._wire();
        this.store.startup();
        this._syncEngine();
        this._last = this._snapshot();
    }

    _wire() {
        Pools.init();
        Pools.uiRequest = (request) => {
            if (this._current) this._send(this._current, { type: 'ui', request });
        };
        Sequences.uiRequest = Pools.uiRequest;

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
        FixtureGrid.on(() => this._changed());
        Mapping.on(() => this._changed());
        Pools.on((event) => {
            if (event === 'presetEdited') { this.engine.playback.presetsChanged(); this.engine.invalidate(); }
            this._changed();
        });
        Sequences.on(() => { this.engine.invalidate(); this._changed(); });
        this.engine.playback.onChange = () => { this.engine.invalidate(); this._changed(); };
        setInterval(() => { if (this.engine.playback.hasRunning()) this._changed(); }, PLAYBACK_UPDATE_MS);

        this.store.on((event) => {
            if (event === 'dirty') { setImmediate(() => this._changed()); return; }
            if (event !== 'loaded') return;
            this._typesVersion++;
            this.engine.playback.releaseAll();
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
    }

    attach(ws, req) {
        const address = req && req.socket ? req.socket.remoteAddress : '?';
        const client = {
            id: this._nextClientId++, name: null, address,
            userAgent: req && req.headers ? String(req.headers['user-agent'] || '') : '',
            connectedAt: Date.now(),
            stats: { inMsgs: 0, inBytes: 0, outMsgs: 0, outBytes: 0, cmds: 0, calls: 0, lastIn: null }
        };
        this.clients.set(ws, client);
        console.log(`[Console] remote #${client.id} connected (${address}) — ${this.clients.size} connected`);

        ws.on('message', (data, isBinary) => {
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
        ws.on('close', () => {
            this.clients.delete(ws);
            if (this._pagesFrom === ws) this._pagesFrom = null;
            this.engine.playback.releaseFlashes(client.id);
            console.log(`[Console] remote #${client.id} disconnected — ${this.clients.size} connected, output keeps running`);
        });

        this._flush();
        this._send(ws, { type: 'hello', server: 'vt-dmx-console', client: client.id, effects: EffectCurve.WAVES });
        this._send(ws, this._fullState());
        this.engine.monitorDirty();
        this.engine.sendStatus();
    }

    /* Changes are collected for a moment. A new kind of action closes the ones before, so each is a step for Undo. */
    _beginAction(msg) {
        const action = UndoHistory.actionOf(msg);
        if (this._flushTimer && this._action && this._action.key !== action.key) this._flush();
        this._action = action;
    }

    _run(line) {
        return CommandEngine.run(line, { client: this.clients.get(this._current)?.id, history: this.history });
    }

    /* Takes a step back (side 0) or forward again (side 1). */
    _restoreStep(step, side) {
        const show = this.store.getShowFile();
        if (step.patch) PatchManager.restorePatch(JSON.parse(step.patch[side]));
        Object.entries(step.memory).forEach(([k, pair]) => { show.memory[k] = pair[side] === undefined ? {} : JSON.parse(pair[side]); });
        Programmer.restore([...step.values].map(([key, pair]) => [key, pair[side]]), JSON.parse(step.selection[side]));
        if (step.memory.fixtureGrid) FixtureGrid.notify();
        if (step.memory.effects) Effects.notify();
        if (step.memory.pools) Pools.notify();
        if (step.memory.sequences) Sequences.notify();
        this.engine.playback.refresh();
        this._restoring = true;
        this._flush();
        this._restoring = false;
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
                    console.warn(`[Console] ${msg.target}.${msg.method} failed: ${e.message}`);
                    reply = { type: 'reply', id: msg.id, ok: false, error: e.message };
                }
                this._flush();
                this._send(ws, reply);
                return;
            }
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
            setLayout: (pages) => {
                if (!pages || typeof pages !== 'object') throw new Error('No layout');
                store.getShowFile().pages.content = pages;
                this._pagesFrom = this._current;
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
            setSettings: (changes) => {
                const show = store.getShowFile();
                const { artnet, sacn, ...rest } = changes || {};
                Object.assign(show.settings, rest);
                return show.settings;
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
        if (this._flushTimer) return;
        this._flushTimer = setTimeout(() => this._flush(), FLUSH_MS);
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
            if (k !== 'programmer') memory[k] = JSON.stringify(show.memory[k]);
        });
        const rt = Pools.runtimeJSON();
        return {
            types: this._typesVersion,
            patch: JSON.stringify(PatchManager.toJSON()),
            values,
            selection: JSON.stringify(Programmer.selection),
            highlight: Programmer.highlight,
            runtime: JSON.stringify({ armed: rt.armed, lastRecalled: rt.lastRecalled, message: Pools.message }),
            playback: JSON.stringify(this.engine.playback.runtimeJSON()),
            masters: JSON.stringify(Masters),
            playbackValues: this.engine.playback.snapshotValues(),
            show: sigs,
            memory,
            pages: JSON.stringify(show.pages.content),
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

        if (now.types !== last.types) { msg.types = PatchManager._types; persistent = true; }
        if (now.patch !== last.patch || msg.types) { msg.patch = PatchManager.toJSON(); persistent = true; }

        const set = [];
        const del = [];
        const changed = [];
        const sig = (v) => `${v[2]}|${v[3]}|${v[4]}`;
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
        if (!this._restoring) this.history.record(last, now, changed, this._action);
        const programmer = {};
        if (set.length) programmer.set = set;
        if (del.length) programmer.del = del;
        if (now.selection !== last.selection) programmer.selection = Programmer.selection;
        if (now.highlight !== last.highlight) programmer.highlight = Programmer.highlight;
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
        if (now.file !== last.file) msg.file = this.store.info();

        const pagesChanged = now.pages !== last.pages;
        if (pagesChanged) persistent = true;

        this._last = now;
        if (persistent) this.store.markDirty();

        const hasState = Object.keys(msg).length > 1;
        if (!hasState && !pagesChanged) return;

        const data = hasState ? JSON.stringify(msg) : null;
        const pagesData = pagesChanged
            ? JSON.stringify(hasState ? { ...msg, pages: show.pages.content } : { type: 'state', pages: show.pages.content })
            : null;
        this.clients.forEach((_, ws) => {
            if (pagesData && ws !== this._pagesFrom) this._send(ws, pagesData);
            else if (data) this._send(ws, data);
        });
    }

    _fullState() {
        const show = this.store.getShowFile();
        const { fixtureTypes, patch, memory, ...rest } = show;
        const { programmer, ...mem } = memory;
        return {
            type: 'state',
            full: true,
            show: { ...rest, memory: mem },
            types: PatchManager._types,
            patch: PatchManager.toJSON(),
            programmer: {
                full: true,
                set: [...Programmer.snapshotValues().values()],
                selection: Programmer.selection,
                highlight: Programmer.highlight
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
