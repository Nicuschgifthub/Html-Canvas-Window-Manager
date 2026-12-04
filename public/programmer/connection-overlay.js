/**
 * ConnectionOverlay — shows on every remote when the console server is gone.
 *
 * While the WebSocket to the server is down nothing the user does here
 * reaches the console (commands are dropped, calls fail), so the whole
 * screen is dimmed and blocked with a box that says so: since when, and when
 * the next reconnect attempt runs ("Retry now" tries at once). When the
 * server is back the overlay goes away and a short "Reconnected" note shows;
 * the server then sends the full state again (ConsoleLink).
 *
 * On page load the box only appears when the first connect takes longer
 * than a moment ("Connecting to the console server …").
 *
 * Plain DOM on top of the canvas, so it shows even when nothing redraws.
 */
class ConnectionOverlay {
    static get FIRST_CONNECT_GRACE_MS() { return 1500; }
    static get RECONNECTED_NOTE_MS() { return 2500; }

    static _el = null;
    static _note = null;
    static _timer = null;
    static _noteTimer = null;
    static _wasConnected = false;

    static start() {
        if (this._el || typeof document === 'undefined') return;
        this._build();
        ConsoleLink.on((event, data) => {
            if (event !== 'connection') return;
            if (data.connected) this._connected();
            else this._show();
        });
        // first load: only bother the user when connecting is slow
        setTimeout(() => { if (!ConsoleLink.connected) this._show(); }, this.FIRST_CONNECT_GRACE_MS);

        // keys must not reach the console while it is blocked
        const block = (e) => { if (this._visible()) { e.stopImmediatePropagation(); e.preventDefault(); } };
        window.addEventListener('keydown', block, true);
        window.addEventListener('keyup', block, true);
    }

    static _build() {
        const css = document.createElement('style');
        css.textContent = `
            #vt-conn-overlay { position: fixed; inset: 0; z-index: 10000; display: none;
                background: rgba(0,0,0,0.62); align-items: center; justify-content: center;
                font-family: Arial, sans-serif; color: #fff; touch-action: none; user-select: none; }
            #vt-conn-overlay.on { display: flex; }
            #vt-conn-overlay .box { width: min(460px, calc(100vw - 40px)); background: #141414; border: 1px solid #2a2a2a; }
            #vt-conn-overlay .title { height: 28px; display: flex; align-items: center; padding: 0 10px;
                font: bold 13px Arial, sans-serif; border-bottom: 2px solid #ff4d4d; }
            #vt-conn-overlay .title .dot { width: 9px; height: 9px; border-radius: 50%; background: #ff4d4d;
                margin-right: 8px; animation: vt-conn-blink 1s steps(2, start) infinite; }
            #vt-conn-overlay .body { padding: 16px 20px 18px; }
            #vt-conn-overlay .head { font: bold 17px Arial, sans-serif; margin-bottom: 6px; }
            #vt-conn-overlay .line { font: 12px Arial, sans-serif; color: #b5b5b5; margin-top: 6px; line-height: 17px; }
            #vt-conn-overlay .line b { color: #fff; }
            #vt-conn-overlay .buttons { display: flex; gap: 8px; justify-content: flex-end; margin-top: 18px; }
            #vt-conn-overlay button { height: 36px; min-width: 130px; border: 0; color: #fff; cursor: pointer;
                font: bold 12px Arial, sans-serif; background: #262626; }
            #vt-conn-overlay button.primary { background: #1a4d33; }
            #vt-conn-overlay button:active { background: #3a3a3a; }
            #vt-conn-note { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); z-index: 10001;
                display: none; padding: 8px 16px; background: #141414; border-bottom: 2px solid #00ff95;
                font: bold 12px Arial, sans-serif; color: #00ff95; pointer-events: none; }
            #vt-conn-note.on { display: block; }
            @keyframes vt-conn-blink { to { visibility: hidden; } }
        `;
        document.head.appendChild(css);

        const el = document.createElement('div');
        el.id = 'vt-conn-overlay';
        el.innerHTML = `
            <div class="box">
                <div class="title"><span class="dot"></span><span data-k="title">Console server</span></div>
                <div class="body">
                    <div class="head" data-k="head"></div>
                    <div class="line" data-k="since"></div>
                    <div class="line" data-k="retry"></div>
                    <div class="line">Nothing you do on this screen reaches the console until the connection is back.
                        The console keeps running its show on its own.</div>
                    <div class="buttons">
                        <button data-k="reload">Reload page</button>
                        <button class="primary" data-k="now">Retry now</button>
                    </div>
                </div>
            </div>`;
        // the overlay swallows every touch / click that would reach the canvas
        // (mouseup / touchend still pass: they only end a press that began before)
        ['pointerdown', 'mousedown', 'mousemove', 'touchstart', 'touchmove', 'wheel', 'contextmenu'].forEach(t =>
            el.addEventListener(t, (e) => { if (!e.target.closest('button')) e.preventDefault(); e.stopPropagation(); }, { passive: false }));
        el.querySelector('[data-k="now"]').addEventListener('click', () => { ConsoleLink.retryNow(); this._update(); });
        el.querySelector('[data-k="reload"]').addEventListener('click', () => location.reload());
        document.body.appendChild(el);
        this._el = el;

        const note = document.createElement('div');
        note.id = 'vt-conn-note';
        note.textContent = '✓ Reconnected to the console server';
        document.body.appendChild(note);
        this._note = note;
    }

    static _visible() {
        return !!(this._el && this._el.classList.contains('on'));
    }

    static _show() {
        if (ConsoleLink.connected) return;
        this._el.classList.add('on');
        this._note.classList.remove('on');
        this._update();
        clearInterval(this._timer);
        this._timer = setInterval(() => this._update(), 500);
    }

    static _connected() {
        const wasShown = this._visible();
        clearInterval(this._timer);
        this._el.classList.remove('on');
        if (wasShown && this._wasConnected) {
            this._note.classList.add('on');
            clearTimeout(this._noteTimer);
            this._noteTimer = setTimeout(() => this._note.classList.remove('on'), this.RECONNECTED_NOTE_MS);
        }
        this._wasConnected = true;
    }

    static _ago(ms) {
        const s = Math.max(0, Math.round(ms / 1000));
        if (s < 60) return `${s} s`;
        const m = Math.floor(s / 60);
        if (m < 60) return `${m} min ${s % 60} s`;
        return `${Math.floor(m / 60)} h ${m % 60} min`;
    }

    static _update() {
        const q = (k) => this._el.querySelector(`[data-k="${k}"]`);
        const lost = ConsoleLink.lostAt;
        const first = !this._wasConnected;
        q('title').textContent = first ? 'Console server — connecting' : 'Console server — disconnected';
        q('head').textContent = first ? 'Connecting to the console server …' : 'Connection to the console server lost';
        const p = (n) => String(n).padStart(2, '0');
        if (lost && !first) {
            const d = new Date(lost);
            q('since').innerHTML = `Lost at <b>${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}</b> — <b>${this._ago(Date.now() - lost)}</b> ago`;
        } else {
            q('since').innerHTML = `Server: <b>${location.host}</b>`;
        }
        const ws = ConsoleLink.ws;
        const trying = ws && ws.readyState === WebSocket.CONNECTING;
        const next = ConsoleLink.nextRetryAt ? Math.max(0, Math.ceil((ConsoleLink.nextRetryAt - Date.now()) / 1000)) : 0;
        q('retry').innerHTML = trying || !next ? 'Reconnecting …' : `Reconnecting — next try in <b>${next} s</b>`;
    }
}

globalThis.ConnectionOverlay = ConnectionOverlay;
