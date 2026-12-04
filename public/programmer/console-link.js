/**
 * ConsoleLink — the webpage's connection to the console server (ws://<host>/ws).
 *
 * The webpage is a remote. The server owns the show, patch, programmer, pools,
 * mapping, effects and the window layout. This page:
 *   - sends what the user did:   command lines  (ConsoleLink.command("Fader 1.003 At value 0.5"))
 *                                and calls       (Programmer.select([101]) → forwarded, see REMOTE_API)
 *   - keeps copies of the state the server sends, and draws them
 *     (PatchManager, Programmer, Effects, FixtureGrid, Mapping, Pools and the
 *     show file in FGMShowHandler are those copies)
 *
 * The page never pushes its own state. On (re)connect the server sends the
 * full state and the page rebuilds from it, so opening a second browser or
 * reloading never changes or loses anything. Which page (Menu, Page 1 …) is
 * shown is the only thing every browser keeps for itself.
 *
 * server → webpage: see server/console-server.js
 */
class ConsoleLinkClient {
    constructor() {
        this.ws = null;
        this.connected = false;
        this.ready = false;              // first full state received
        this.clientId = null;
        this._retryMs = 1000;
        this._retryTimer = null;
        this._listeners = [];
        this._calls = new Map();         // id → { resolve, reject }
        this._nextCallId = 1;
        this._started = false;
        this.lostAt = null;              // when the connection was lost (ms)
        this.nextRetryAt = null;         // when the next connect attempt runs (ms)
    }

    /** Try to connect right now (instead of waiting for the next retry). */
    retryNow() {
        if (this.connected || (this.ws && this.ws.readyState === WebSocket.CONNECTING)) return;
        this._retryMs = 1000;
        this.connect();
    }

    get url() {
        const proto = location.protocol === 'https:' ? 'wss' : 'ws';
        return `${proto}://${location.host}/ws`;
    }

    // ── connection ───────────────────────────────────────────────────────

    start() {
        if (this._started) return;
        this._started = true;
        this.installRemoteMethods();
        if (typeof ConnectionOverlay !== 'undefined') ConnectionOverlay.start();
        this.connect();
    }

    connect() {
        clearTimeout(this._retryTimer);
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
            this.connected = true;
            this._retryMs = 1000;
            console.log('%c Console server connected ', 'background:#00ff95;color:#000');
            this._emit('connection', { connected: true });
        };
        ws.onclose = () => {
            if (this.ws !== ws) return;
            const was = this.connected;
            this.connected = false;
            this.ws = null;
            // calls in flight will never be answered
            this._calls.forEach(({ reject }) => reject(new Error('Console server disconnected')));
            this._calls.clear();
            if (was) {
                this.lostAt = Date.now();
                console.warn('Console server disconnected — retrying');
                this._emit('connection', { connected: false });
            }
            this._scheduleRetry();
        };
        ws.onerror = () => { /* onclose follows */ };
        ws.onmessage = (e) => this._receive(e.data);
    }

    _scheduleRetry() {
        clearTimeout(this._retryTimer);
        this.nextRetryAt = Date.now() + this._retryMs;     // shown by the connection overlay
        this._retryTimer = setTimeout(() => this.connect(), this._retryMs);
        this._retryMs = Math.min(5000, this._retryMs * 1.5);
    }

    send(msg) {
        if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
        this.ws.send(JSON.stringify(msg));
        return true;
    }

    // ── to the server ────────────────────────────────────────────────────

    /** A command line for the server (control surface input). */
    command(line) {
        if (!this.send({ type: 'cmd', line })) console.warn(`Not connected — "${line}" dropped`);
    }

    /** Run target.method(...args) on the server. Resolves with its result once the state it caused is applied here. */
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

    /**
     * Replace every method in REMOTE_API on the local copies with a call to
     * the server. UI code keeps calling Programmer.select(…) etc. and gets a Promise.
     */
    installRemoteMethods() {
        const objects = { PatchManager, Programmer, Effects, FixtureGrid, Mapping, Pools, Sequences };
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
        // server-only targets (no local copy): ConsoleLink.Show.save(), ConsoleLink.ArtNetNodes.list() …
        ['Show', 'ArtNetNodes'].forEach(target => {
            this[target] = {};
            (REMOTE_API[target] || []).forEach(method => {
                this[target][method] = (...args) => this.call(target, method, args);
            });
        });
    }

    // ── from the server ──────────────────────────────────────────────────

    _receive(data) {
        if (data instanceof ArrayBuffer) {
            const view = new Uint8Array(data);
            if (view[0] === 0x44 && typeof DMXOutput !== 'undefined') DMXOutput._onFrame(data);
            return;
        }
        let msg;
        try { msg = JSON.parse(data); } catch (e) { return; }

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
                else pending.reject(new Error(msg.error || 'failed'));
                break;
            }
            case 'ui':
                this._emit('ui', msg.request);
                break;
            case 'status':
                if (typeof DMXOutput !== 'undefined') DMXOutput._onStatus(msg);
                break;
        }
        this._emit('message', msg);
    }

    /** Put what the server sent into the local copies — they fire their events, the UI redraws. */
    _applyState(msg) {
        const show = FGMShowHandler.getShowFile();

        if (msg.full) {
            FGMShowHandler.setShowData(msg.show);
            this.file = msg.file || null;
        } else {
            if (msg.show) Object.assign(show, msg.show);
            if (msg.memory) Object.assign(show.memory, msg.memory);
            if (msg.file) this.file = msg.file;
        }

        if (msg.types || msg.patch) PatchManager.hydrate({ types: msg.types || null, patch: msg.patch || null });
        if (msg.programmer) Programmer.hydrate(msg.programmer);
        if (msg.runtime) Pools.hydrateRuntime(msg.runtime);
        if (msg.playback) Sequences.hydrateRuntime(msg.playback);
        if (msg.playbackValues) Sequences.hydrateValues(msg.playbackValues);

        const mem = msg.full ? null : (msg.memory || {});
        if (msg.full || 'effects' in mem) Effects.notify();
        if (msg.full || 'fixtureGrid' in mem) FixtureGrid.notify();
        if (msg.full || 'mapping' in mem) Mapping.notify('mapping');
        else if ('controlValues' in mem) Mapping.notify('values');
        if (msg.full || 'pools' in mem) Pools._emit('changed', { reason: 'server' });
        if (msg.full || 'sequences' in mem) Sequences.notify();

        if (msg.full) FGMShowHandler.applyLayout(msg.show.pages ? msg.show.pages.content : {}, true);
        else if (msg.pages) FGMShowHandler.applyLayout(msg.pages, false);

        if (msg.show && 'pageNames' in msg.show) FGMShowHandler.applyPageNames();
        if (msg.show && msg.show.settings && typeof DMXOutput !== 'undefined') DMXOutput._emit('settings', DMXOutput.getSettings());

        if (msg.full) {
            const first = !this.ready;
            this.ready = true;
            this._emit('full', { first });
        }
        this._emit('state', msg);
    }

    // ── events ───────────────────────────────────────────────────────────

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
