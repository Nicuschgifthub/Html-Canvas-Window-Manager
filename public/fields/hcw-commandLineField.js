/*
 * HCWCommandLineField: the Command Line window. Shows the last commands with
 * their result, the line being typed and keys to type it on a touch screen.
 */

class HCWCommandLineField extends HCWBaseField {
    constructor(label = 'Command Line') {
        super(label);
        this.className = 'HCWCommandLineField';
        this._insertClassKeyword();
        this._pressed = null;
        this.renderProps = { startX: null, keys: [], lines: [] };
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.COMMAND_LINE;
    }

    getExcludedJSONKeys() {
        return [...super.getExcludedJSONKeys(), '_pressed', 'renderProps'];
    }

    static _hit(list, x, y) {
        return list.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) || null;
    }

    _interaction({ type, mouseX, mouseY }) {
        if (type === 'mousedown') {
            this._pressed = HCWCommandLineField._hit(this.renderProps.keys, mouseX, mouseY) || HCWCommandLineField._hit(this.renderProps.lines, mouseX, mouseY);
            this.updateFrame();
        } else if (type === 'mouseup') {
            const hit = this._pressed;
            this._pressed = null;
            if (hit && hit.key) FGMCommandLine.press(hit.key);
            else if (hit) FGMCommandLine.setText(hit.line);
            this.updateFrame();
        }
    }

    render(w) {
        const ctx = HCW.ctx;
        if (!ctx) return;
        const { x, y, sx, sy } = w;
        const S = GS.FIELDS.COMMAND_LINE;

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, sx, sy);
        ctx.clip();
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = S.BACKGROUND;
        ctx.fillRect(x, y, sx, sy);

        const title = sy >= 200 ? 24 : 0;
        /* A tap on the title opens the window settings, everything below is ours. */
        this.renderProps = { startX: x, startY: y + title, endX: x + sx, endY: y + sy, keys: [], lines: [] };
        if (title) {
            ctx.fillStyle = S.TITLE_BG;
            ctx.fillRect(x, y, sx, title);
            ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
            ctx.font = GS.FONTS.TITLE;
            ctx.fillText(this._fit(ctx, this.getLabel(), sx - 20), x + 10, y + title / 2 + 1);
        }

        const rows = FGMCommandLine.KEYS.map(row => (sx >= 420 ? row : row.slice(row.findIndex(k => k.kind === 'number'))));
        const inputH = 32;
        const room = sy - title - inputH - 12;
        const rowH = Math.min(46, Math.max(28, room * 0.62 / rows.length));
        const keysH = room >= rows.length * 28 ? rows.length * rowH : 0;
        const inputY = y + sy - keysH - inputH - 6;

        this._drawHistory(ctx, S, { x: x + 6, y: y + title + 4, w: sx - 12, h: inputY - y - title - 8 });
        const clearW = Math.min(72, sx * 0.25);
        this._drawInput(ctx, S, { x: x + 6, y: inputY, w: sx - 16 - clearW, h: inputH });
        this._drawKey(ctx, S, { x: x + sx - 6 - clearW, y: inputY, w: clearW, h: inputH }, FGMCommandLine.CLEAR_KEY);
        if (keysH) this._drawKeys(ctx, S, rows, { x: x + 6, y: inputY + inputH + 4, w: sx - 12, rowH });
        ctx.restore();
    }

    _drawHistory(ctx, S, area) {
        const lineH = 19;
        const count = Math.max(0, Math.floor(area.h / lineH));
        const list = FGMCommandLine.history.slice(-count || FGMCommandLine.history.length);
        if (!count) return;
        if (!list.length) {
            ctx.fillStyle = S.HINT;
            ctx.font = GS.FONTS.SMALL;
            ['101 Thru 110 At 50', 'Group 3 At 0 Thru 100', 'Pan At -45', 'Store Color 3 "Blue"', 'Go   Cue 3   GM At 50   Undo']
                .slice(0, count).forEach((t, i) => ctx.fillText(this._fit(ctx, t, area.w), area.x + 4, area.y + i * lineH + lineH / 2));
            return;
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(area.x, area.y, area.w, area.h);
        ctx.clip();
        list.forEach((h, i) => {
            const rowY = area.y + area.h - (list.length - i) * lineH;
            ctx.font = GS.FONTS.MONO_READOUT;
            ctx.fillStyle = S.TEXT;
            const line = this._fit(ctx, h.line, area.w * 0.55);
            ctx.fillText(line, area.x + 4, rowY + lineH / 2);
            const used = ctx.measureText(line).width + 16;
            ctx.font = GS.FONTS.SMALL;
            ctx.fillStyle = h.ok ? S.RESULT : S.ERROR;
            ctx.fillText(this._fit(ctx, h.message, area.w - used - 6), area.x + 4 + used, rowY + lineH / 2);
            this.renderProps.lines.push({ x: area.x, y: rowY, w: area.w, h: lineH, line: h.line });
        });
        ctx.restore();
    }

    _drawInput(ctx, S, r) {
        ctx.fillStyle = S.INPUT_BG;
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = S.INPUT_BORDER;
        ctx.lineWidth = 1;
        ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);

        ctx.save();
        ctx.beginPath();
        ctx.rect(r.x + 2, r.y, r.w - 4, r.h);
        ctx.clip();
        ctx.font = 'bold 15px Monospace, monospace';
        const { text, cursor } = FGMCommandLine;
        const before = ctx.measureText(text.slice(0, cursor)).width;
        const left = r.x + 10 - Math.max(0, before - (r.w - 24));
        ctx.fillStyle = S.TEXT;
        ctx.fillText(text, left, r.y + r.h / 2 + 1);
        ctx.fillStyle = S.CURSOR;
        ctx.fillRect(left + before, r.y + 7, 2, r.h - 14);
        ctx.restore();
    }

    _drawKeys(ctx, S, rows, { x, y, w, rowH }) {
        const gap = 4;
        rows.forEach((row, r) => {
            const cols = row.reduce((n, k) => n + (k.span || 1), 0);
            const colW = (w - gap * (cols - 1)) / cols;
            let col = 0;
            row.forEach(key => {
                const span = key.span || 1;
                const rect = { x: x + col * (colW + gap), y: y + r * rowH, w: colW * span + gap * (span - 1), h: rowH - gap };
                col += span;
                this._drawKey(ctx, S, rect, key);
            });
        });
    }

    _drawKey(ctx, S, rect, key) {
        const colors = {
            number: S.KEY_NUMBER, object: S.KEY_OBJECT, action: S.KEY_ACTION, history: S.KEY_HISTORY,
            playback: S.KEY_PLAYBACK, enter: S.KEY_ENTER, key: S.KEY
        };
        const down = this._pressed && this._pressed.key && this._pressed.key.label === key.label;
        ctx.fillStyle = down ? GS.UI.BUTTON.PRESSED_BG : colors[key.kind];
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.strokeStyle = S.KEY_BORDER;
        ctx.lineWidth = 1;
        ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1);
        ctx.fillStyle = S.KEY_TEXT;
        ctx.font = key.kind === 'number' ? GS.FONTS.HEADER : GS.FONTS.SMALL_BOLD;
        ctx.textAlign = 'center';
        ctx.fillText(this._fit(ctx, key.label, rect.w - 4), rect.x + rect.w / 2, rect.y + rect.h / 2 + 1);
        ctx.textAlign = 'left';
        this.renderProps.keys.push({ ...rect, key });
    }
}
