class FGMMessages {
    static get SHOW_MS() { return 4000; }

    static _el = null;
    static _note = null;
    static _timer = null;
    static _shown = '';

    static init() {
        const css = document.createElement('style');
        css.textContent = `
            #fgm-message { position: fixed; top: 10px; left: 50%; transform: translateX(-50%); z-index: 9999; display: none;
                box-sizing: border-box; width: max-content; max-width: min(720px, calc(100vw - 20px)); padding: 9px 16px;
                background: ${GS.MESSAGE.BACKGROUND}; color: ${GS.TEXT.PRIMARY}; border: 1px solid ${GS.MESSAGE.BORDER}; border-bottom: 3px solid;
                font: bold 14px/18px Arial, sans-serif; text-align: center; overflow-wrap: anywhere; pointer-events: none; user-select: none; }
        `;
        document.head.appendChild(css);
        this._el = document.createElement('div');
        this._el.id = 'fgm-message';
        this._el.setAttribute('role', 'status');
        document.body.appendChild(this._el);
        window.addEventListener('unhandledrejection', (e) => { if (e.reason?.fromConsole) this.failed(e.reason); });
    }

    static say(text, { ok = true, until = Date.now() + this.SHOW_MS } = {}) {
        if (this._note && this._note.until > Math.max(until, Date.now())) return;
        this._note = { text: String(text), ok, until };
        this.update();
    }

    static failed(error, about = '') {
        const text = `${about ? `${about}: ` : ''}${error?.message || error}`;
        console.warn(text);
        if (ConsoleLink.connected) this.say(text, { ok: false });
    }

    static _hint() {
        const text = FGMPools.armedText();
        const seen = text && HCWDB.getWindows().some(w => !w.getHiddenStatus() && w.getContextField()?.getTag()?.text === text);
        return seen ? null : text;
    }

    static update() {
        if (!this._el) return;
        const left = this._note ? this._note.until - Date.now() : 0;
        if (left <= 0) this._note = null;
        clearTimeout(this._timer);
        if (this._note) this._timer = setTimeout(() => this.update(), left + 10);
        const text = this._note ? this._note.text : this._hint() || '';
        const color = !this._note ? GS.MESSAGE.HINT : this._note.ok ? GS.MESSAGE.GOOD : GS.MESSAGE.ERROR;
        if (this._shown === text + color) return;
        this._shown = text + color;
        this._el.textContent = text;
        this._el.style.borderBottomColor = color;
        this._el.style.display = text ? 'block' : 'none';
    }
}

globalThis.FGMMessages = FGMMessages;
