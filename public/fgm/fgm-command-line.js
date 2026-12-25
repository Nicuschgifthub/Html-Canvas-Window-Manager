/*
 * FGMCommandLine: the line being typed on this webpage and what was typed
 * before. Fed by the keys of the Command Line window and by the keyboard, Enter
 * sends the line to the console server (see server/command-line.js).
 */

class FGMCommandLine {
    static text = '';
    static cursor = 0;
    static history = [];
    static _browse = null;
    static _queue = Promise.resolve();

    static get MAX_HISTORY() { return 100; }

    /* Sits on the line itself: empties the line, on an empty line clears the programmer. */
    static get CLEAR_KEY() { return { label: 'Clear', kind: 'history', act: 'clear' }; }

    /* Rows of the on-screen keys. `add` is typed, `run` is sent at once, `go` only when nothing is typed. */
    static get KEYS() {
        const word = (label, kind, add = label) => ({ label, kind, add: ` ${add} ` });
        const digit = (label) => ({ label, kind: 'number', add: label });
        return [
            [word('Fixture', 'object'), word('Group', 'object'), word('Store', 'action'), { label: 'Undo', kind: 'history', run: 'Undo' },
                digit('7'), digit('8'), digit('9'), word('Thru', 'key'), { label: '⌫', kind: 'key', act: 'back' }],
            [word('Color', 'object'), word('Position', 'object'), word('Delete', 'action'), { label: 'Redo', kind: 'history', run: 'Redo' },
                digit('4'), digit('5'), digit('6'), word('+', 'key'), word('Full', 'key')],
            [word('Dimmer', 'object'), word('Seq', 'object'), word('Cue', 'object'), word('GM', 'object'),
                digit('1'), digit('2'), digit('3'), { label: '−', kind: 'key', add: ' -' }, word('At', 'key')],
            [{ label: 'Go', kind: 'playback', go: 'Go' }, { label: 'Back', kind: 'playback', go: 'Back' }, { label: 'Pause', kind: 'playback', go: 'Pause' }, { label: 'Off', kind: 'playback', go: 'Off' },
                digit('.'), digit('0'), { label: '%', kind: 'number', add: '%' }, { label: 'Enter', kind: 'enter', act: 'enter', span: 2 }]
        ];
    }

    static _changed() {
        if (typeof HCWRender !== 'undefined') HCWRender.updateFrame();
    }

    static setText(text) {
        this.text = String(text);
        this.cursor = this.text.length;
        this._changed();
    }

    static insert(add) {
        const before = this.text.slice(0, this.cursor);
        let piece = add;
        if (/^\s/.test(piece) && (!before || /\s$/.test(before))) piece = piece.trimStart();
        this.text = before + piece + this.text.slice(this.cursor);
        this.cursor = before.length + piece.length;
        this._browse = null;
        this._changed();
    }

    static backspace() {
        if (!this.cursor) return;
        const before = this.text.slice(0, this.cursor);
        /* A word that a key typed goes away as a whole. */
        const word = /(?:^|\s)[A-Za-z]+\s$/.exec(before);
        const n = word ? word[0].trimStart().length : 1;
        this.text = before.slice(0, -n) + this.text.slice(this.cursor);
        this.cursor -= n;
        this._changed();
    }

    static press(key) {
        if (key.run) this.run(key.run);
        else if (key.go) { if (this.text.trim()) this.insert(` ${key.go} `); else this.run(key.go); }
        else if (key.act === 'back') this.backspace();
        else if (key.act === 'enter') this.enter();
        else if (key.act === 'clear') { if (this.text) this.setText(''); else this.run('Clear'); }
        else if (key.add) this.insert(key.add);
    }

    static enter() {
        const line = this.text.trim();
        if (line) this.run(line, true);
    }

    /* Lines run one after the other, the input is free for the next one at once. */
    static run(line, typed = false) {
        if (typed) this.setText('');
        this._queue = this._queue.then(() => this._send(line, typed));
        return this._queue;
    }

    static async _send(line, typed) {
        let result;
        try {
            const page = /^page\s+(\d+)$/i.exec(line);
            if (page) {
                FGMShowHandler.setPageCursor(Number(page[1]));
                result = { ok: true, message: `Page ${page[1]}` };
            } else {
                result = await ConsoleLink.Console.run(line);
            }
        } catch (e) {
            result = { ok: false, error: e.message };
        }
        this.history.push({ line, ok: result.ok, message: result.ok ? result.message || '' : result.error });
        if (this.history.length > this.MAX_HISTORY) this.history.shift();
        this._browse = null;
        /* A line with a mistake comes back to be corrected, but not over a new one. */
        if (typed && !result.ok && !this.text) this.setText(line);
        else this._changed();
    }

    static browse(step) {
        const lines = this.history.map(h => h.line);
        if (!lines.length) return;
        const at = this._browse === null ? lines.length : this._browse;
        const next = Math.max(0, Math.min(lines.length, at + step));
        this.setText(next === lines.length ? '' : lines[next]);
        this._browse = next;
    }

    static isVisible() {
        return HCWDB.getWindows().some(w => !w.getHiddenStatus() && w.getContextField() instanceof HCWCommandLineField);
    }

    /* Something is open over the page, or the chosen field reads the keys itself. */
    static _keysTaken(focused) {
        if (FGMShowHandler.isModalOpen()) return true;
        const reads = focused instanceof HCWKeyboardField || focused instanceof HCWNumberField;
        return reads && HCWDB.getWindows().some(w => !w.getHiddenStatus() && w.getContextField() === focused);
    }

    /* The keyboard types here while a Command Line window is on the page. */
    static takesKeys(focused) {
        return this.isVisible() && !this._keysTaken(focused);
    }

    /* Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y, on every page. Returns whether the key was used. */
    static shortcut(e, focused) {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
        const k = String(e.key).toLowerCase();
        if ((k !== 'z' && k !== 'y') || this._keysTaken(focused)) return false;
        this.run(k === 'y' || e.shiftKey ? 'Redo' : 'Undo');
        return true;
    }

    /* Returns whether the key was used. */
    static keyPressed(e) {
        const key = e.key;
        if ((e.ctrlKey || e.metaKey) && !e.altKey) return false;
        switch (key) {
            case 'Enter': this.enter(); return true;
            case 'Escape': this.setText(''); return true;
            case 'ArrowUp': this.browse(-1); return true;
            case 'ArrowDown': this.browse(1); return true;
            case 'ArrowLeft': this.cursor = Math.max(0, this.cursor - 1); this._changed(); return true;
            case 'ArrowRight': this.cursor = Math.min(this.text.length, this.cursor + 1); this._changed(); return true;
            case 'Home': this.cursor = 0; this._changed(); return true;
            case 'End': this.cursor = this.text.length; this._changed(); return true;
            case 'Delete':
                this.text = this.text.slice(0, this.cursor) + this.text.slice(this.cursor + 1);
                this._changed();
                return true;
            case 'Backspace':
                if (this.cursor) {
                    this.text = this.text.slice(0, this.cursor - 1) + this.text.slice(this.cursor);
                    this.cursor--;
                    this._changed();
                }
                return true;
        }
        if (key.length !== 1) return false;
        this.text = this.text.slice(0, this.cursor) + key + this.text.slice(this.cursor);
        this.cursor++;
        this._browse = null;
        this._changed();
        return true;
    }
}

globalThis.FGMCommandLine = FGMCommandLine;
