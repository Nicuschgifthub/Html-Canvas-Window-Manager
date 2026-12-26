class ConsoleLinkClient {
    static get WATCH_MS() { return 1000; }
    static get SILENT_MS() { return 4500; }
    static get TRY_MS() { return 8000; }

    constructor() {
        this.ws = null;
        this.connected = false;
        this.ready = false;
        this.clientId = null;
        this._retryMs = 1000;
        this._retryTimer = null;
        this._listeners = [];
        this._calls = new Map();
        this._nextCallId = 1;
        this._started = false;
        this.lostAt = null;
        this.nextRetryAt = null;
        this._types = new Map();
        this._waiting = null;
        this._viewRate = null;
        this._heardAt = 0;
        this._watchedAt = 0;
    }

    retryNow() {
        if (this.connected) return;
        this._retryMs = 1000;
        this._drop();
        this.connect();
    }

    _drop() {
        const { ws } = this;
        if (!ws) return;
        this._lost(ws);
        ws.close();
    }

    _watch(now = performance.now()) {
        const late = now - this._watchedAt > ConsoleLinkClient.WATCH_MS * 2.5;
        this._watchedAt = now;
        if (late) this._heardAt = now;
        const silent = now - this._heardAt;
        if (this.ws && silent > (this.connected ? ConsoleLinkClient.SILENT_MS : ConsoleLinkClient.TRY_MS)) this._drop();
    }

    get url() {
        const proto = location.protocol === 'https:' ? 'wss' : 'ws';
        return `${proto}://${location.host}/ws`;
    }

    start() {
        if (this._started) return;
        this._started = true;
        this.installRemoteMethods();
        if (typeof ConnectionOverlay !== 'undefined') ConnectionOverlay.start();
        this.connect();
        setInterval(() => this._watch(), ConsoleLinkClient.WATCH_MS);
    }

    connect() {
        clearTimeout(this._retryTimer);
        this._heardAt = performance.now();
        let ws;
        try {
            ws = new WebSocket(this.url);
        } catch (e) {
            this._scheduleRetry();
            return;
        }
        ws.binaryType = 'arraybuffer';
        this.ws = ws;

        ws.onopen = () => {
            if (this.ws !== ws) return;
            this._heardAt = performance.now();
            this.connected = true;
            this._viewRate = null;
            this._retryMs = 1000;
            console.log('%c Console server connected ', 'background:#00ff95;color:#000');
            this._emit('connection', { connected: true });
        };
        ws.onclose = () => this._lost(ws);
        ws.onerror = () => {   };
        ws.onmessage = (e) => {
            if (this.ws !== ws) return;
            this._heardAt = performance.now();
            this._receive(e.data);
        };
    }

    _lost(ws) {
        if (this.ws !== ws) return;
        const was = this.connected;
        this.connected = false;
        this.ws = null;
        this._waiting = null;
        this._calls.forEach(({ reject }) => reject(new Error('Console server disconnected')));
        this._calls.clear();
        if (was) {
            this.lostAt = Date.now();
            console.warn('Console server disconnected — retrying');
            this._emit('connection', { connected: false });
        }
        this._scheduleRetry();
    }

    _scheduleRetry() {
        clearTimeout(this._retryTimer);
        this.nextRetryAt = Date.now() + this._retryMs;
        this._retryTimer = setTimeout(() => this.connect(), this._retryMs);
        this._retryMs = Math.min(5000, this._retryMs * 1.5);
    }

    send(msg) {
        if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
        this.ws.send(JSON.stringify(msg));
        return true;
    }

    command(line) {
        if (!this.send({ type: 'cmd', line })) console.warn(`Not connected — "${line}" dropped`);
    }

    wantValues(rate) {
        if (rate !== this._viewRate && this.send({ type: 'view', rate })) this._viewRate = rate;
    }

    call(target, method, args = []) {
        return new Promise((resolve, reject) => {
            const id = this._nextCallId++;
            if (!this.send({ type: 'call', id, target, method, args })) {
                reject(new Error('Console server not connected'));
                return;
            }
            this._calls.set(id, { resolve, reject });
        });
    }

    installRemoteMethods() {
        const objects = { PatchManager, PatchTools, Programmer, Effects, FixtureGrid, Mapping, Pools, Sequences, Speed, Scenery, Park };
        Object.entries(REMOTE_API).forEach(([target, methods]) => {
            const obj = objects[target];
            if (!obj) return;
            methods.forEach(method => {
                obj[method] = (...args) => this.call(target, method, args).catch(e => {
                    console.error(`${target}.${method}:`, e.message);
                    throw e;
                });
            });
        });
        ['Show', 'ArtNetNodes', 'Inputs', 'Console'].forEach(target => {
            this[target] = {};
            (REMOTE_API[target] || []).forEach(method => {
                this[target][method] = (...args) => this.call(target, method, args);
            });
        });
    }

    _receive(data) {
        if (data instanceof ArrayBuffer) {
            const view = new Uint8Array(data);
            if ((view[0] === 0x44 || view[0] === 0x50) && typeof DMXOutput !== 'undefined') DMXOutput._onFrame(data, view[0] === 0x50);
            return;
        }
        let msg;
        try { msg = JSON.parse(data); } catch (e) { return; }
        if (this._waiting) this._waiting.push(msg); else this._handle(msg);
    }

    async _loadTypes(msg) {
        const waiting = this._waiting = [];
        const known = new Map();
        await Promise.all(Object.values(msg.typeRefs).map(async (hash) => {
            const type = this._types.get(hash) || await this._fetchType(hash);
            if (type) known.set(hash, type);
        }));
        if (this._waiting !== waiting) return;
        this._waiting = null;
        this._types = known;
        const { typeRefs, ...rest } = msg;
        this._handle({ ...rest, types: Object.fromEntries(Object.entries(typeRefs).filter(([, hash]) => known.has(hash)).map(([key, hash]) => [key, known.get(hash)])) });
        while (waiting.length && !this._waiting) this._handle(waiting.shift());
        if (waiting.length) this._waiting.unshift(...waiting);
    }

    async _fetchType(hash) {
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                const res = await fetch(`/api/types/${hash}`);
                if (res.ok) return await res.json();
            } catch (e) { }
            await new Promise(done => setTimeout(done, 300));
        }
        console.error(`Fixture type ${hash} did not arrive from the server`);
        return null;
    }

    _handle(msg) {
        if (msg.typeRefs) { this._loadTypes(msg); return; }

        switch (msg.type) {
            case 'hello':
                this.clientId = msg.client;
                break;
            case 'state':
                try {
                    this._applyState(msg);
                } catch (e) {
                    console.error('Applying console state failed:', e);
                }
                break;
            case 'reply': {
                const pending = this._calls.get(msg.id);
                if (!pending) break;
                this._calls.delete(msg.id);
                if (msg.ok) pending.resolve(msg.result);
                else pending.reject(Object.assign(new Error(msg.error || 'failed'), { fromConsole: true }));
                break;
            }
            case 'ui':
                this._emit('ui', msg.request);
                break;
            case 'midi':
                FGMMidi.send(msg.device, msg.data);
                break;
            case 'status':
                if (typeof DMXOutput !== 'undefined') DMXOutput._onStatus(msg);
                break;
        }
        this._emit('message', msg);
    }

    _applyState(msg) {
        const show = FGMShowHandler.getShowFile();

        if (msg.full) {
            FGMShowHandler.setShowData(msg.show);
            this.file = msg.file || null;
        } else {
            if (msg.show) Object.assign(show, msg.show);
            if (msg.memory) Object.assign(show.memory, msg.memory);
            if (msg.cues) Sequences.hydrateCues(msg.cues);
            if (msg.file) this.file = msg.file;
        }

        if (msg.types || msg.patch) PatchManager.hydrate({ types: msg.types || null, patch: msg.patch || null });
        if (msg.programmer) Programmer.hydrate(msg.programmer);
        if (msg.runtime) Pools.hydrateRuntime(msg.runtime);
        if (msg.playback) Sequences.hydrateRuntime(msg.playback);
        if (msg.playbackValues) Sequences.hydrateValues(msg.playbackValues);
        if (msg.masters || (msg.memory && msg.memory.executor)) Masters.hydrate(msg.masters);

        const mem = msg.full ? null : (msg.memory || {});
        if (msg.full || 'effects' in mem) Effects.notify();
        if (msg.full || 'speedGroups' in mem) Speed.notify();
        if (msg.full || 'fixtureGrid' in mem) FixtureGrid.notify();
        if (msg.full || 'scenery' in mem) Scenery.notify();
        if (msg.full || 'parked' in mem) Park.notify();
        if (msg.full || 'mapping' in mem) Mapping.notify('mapping');
        else if ('controlValues' in mem) Mapping.notify('values');
        if (msg.full || 'pools' in mem) Pools._emit('changed', { reason: 'server' });
        if (msg.full || msg.cues) Sequences.notify();

        if (msg.full) FGMShowHandler.applyLayout(FGMShowHandler.getPages(), true);
        else if (msg.pages || msg.layouts) FGMShowHandler.layoutsChanged(msg);

        if (msg.show && !msg.full && msg.show.hcwSettings) FGMShowHandler.getHCWClass().setGrid(FGMShowHandler.getHCWSettings());
        if (msg.show && 'pageNames' in msg.show) FGMShowHandler.applyPageNames();
        if (msg.show && msg.show.settings && typeof DMXOutput !== 'undefined') DMXOutput._emit('settings', DMXOutput.getSettings());
        if (msg.show && msg.show.settings) FGMFixtureSheet.queueRefresh();

        if (msg.full) {
            const first = !this.ready;
            this.ready = true;
            this._emit('full', { first });
        }
        this._emit('state', msg);
    }

    on(callback) {
        this._listeners.push(callback);
        return () => { this._listeners = this._listeners.filter(l => l !== callback); };
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('ConsoleLink listener error:', e); }
        });
    }
}

const ConsoleLink = new ConsoleLinkClient();
globalThis.ConsoleLink = ConsoleLink;
