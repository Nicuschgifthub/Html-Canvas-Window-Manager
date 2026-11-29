/**
 * HCWSequenceEditorField — the cue list of one sequence.
 *
 * Draws Sequences (the server's copy) and the playback state, and reports
 * touches to FGMSequences, which sends commands / calls to the console server.
 * Nothing is played or stored here.
 *
 *   ┌ Seq 1 · Song A ─────────── [Seq] [⚙] [Store] [◀ Back] [⏸] [Off] [Go ▶] ┐
 *   │ Cue 3/12 · Chorus · fading 45 %  ████████░░░░░░░░                      │
 *   │ No │ Name        │ Trig   │ Time │ Fade │ Delay │ Content              │
 *   │ 1  │ Intro       │ Go     │      │ 2 s  │ 1 s   │ Deep Red, Dim 9 +2   │
 *   │▶3  │ Chorus      │ Follow │ 1 s  │ …                                    │
 *
 * A cue runs left to right: Time (wait) → Fade → Delay (→ next cue if Follow).
 * The running cue fills those three cells as a progress bar.
 *
 * Tap No or Content → cue view (linked presets, values, tracked values).
 * Tap any other cell → edit it. Drag the list to scroll.
 *
 * `sequenceSlot` is saved with the window (which sequence it shows).
 */
class HCWSequenceEditorField extends HCWBaseField {
    constructor(label = 'Sequence') {
        super(label);
        this.className = 'HCWSequenceEditorField';
        this._insertClassKeyword();

        this.sequenceSlot = null;
        this.modal = false;
        this.scrollY = 0;

        this.titleHeight = 30;
        this.statusHeight = 24;
        this.headerHeight = 24;
        this.rowHeight = 28;

        this._drag = null;
        this.renderProps = { buttons: [], rows: [], list: null };
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.SEQUENCE_EDITOR;
    }

    getExcludedJSONKeys() {
        return [...super.getExcludedJSONKeys(), 'modal', '_drag', 'renderProps', 'scrollY'];
    }

    setSequenceSlot(slot) {
        this.sequenceSlot = slot === null || slot === undefined ? null : Number(slot);
        this.scrollY = 0;
        this.updateFrame();
        return this;
    }

    static get COLUMNS() {
        return [
            { key: 'no', label: 'No', w: 56 },
            { key: 'name', label: 'Name', flex: 1.3 },
            { key: 'trig', label: 'Trig', w: 68 },
            { key: 'time', label: 'Time', w: 56 },    // before the fade
            { key: 'fade', label: 'Fade', w: 56 },
            { key: 'delay', label: 'Delay', w: 56 },  // after the fade, before a Follow cue
            { key: 'content', label: 'Content', flex: 1.7 }
        ];
    }

    _report(intent, data = {}) {
        if (typeof FGMSequences !== 'undefined') FGMSequences.handle(this, intent, data);
    }

    // ── interaction ──────────────────────────────────────────────────────

    _hit(list, x, y) {
        return list.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) || null;
    }

    _interaction(interaction) {
        const { type, mouseX: x, mouseY: y } = interaction;

        if (type === 'mousedown') {
            this._drag = { x, y, lastY: y, moved: false, button: this._hit(this.renderProps.buttons, x, y) };
            this.updateFrame();
        } else if (type === 'mousemove' && this._drag) {
            if (Math.abs(y - this._drag.y) > 6 || Math.abs(x - this._drag.x) > 6) this._drag.moved = true;
            const l = this.renderProps.list;
            if (this._drag.moved && !this._drag.button && l) {
                this.scrollY = this._clampScroll(this.scrollY + (y - this._drag.lastY));
                this.updateFrame();
            }
            this._drag.lastY = y;
        } else if (type === 'mouseup' && this._drag) {
            const d = this._drag;
            this._drag = null;
            if (!d.moved) {
                const btn = this._hit(this.renderProps.buttons, d.x, d.y);
                if (btn && d.button && btn.key === d.button.key) {
                    this._report('button', { key: btn.key });
                } else if (!d.button) {
                    const cell = this._hit(this.renderProps.rows, d.x, d.y);
                    if (cell) this._report('cell', { no: cell.no, col: cell.col });
                }
            }
            this.updateFrame();
        } else if (type === 'scroll') {
            this.scrollY = this._clampScroll(this.scrollY - interaction.deltaY);
            this.updateFrame();
        }
    }

    _clampScroll(v) {
        const l = this.renderProps.list;
        if (!l) return 0;
        const seq = this.sequenceSlot ? Sequences.get(this.sequenceSlot) : null;
        const content = (seq ? seq.cues.length : 0) * this.rowHeight;
        return Math.min(0, Math.max(Math.min(0, l.h - content), v));
    }

    // ── drawing ──────────────────────────────────────────────────────────

    _fit(ctx, text, maxWidth) {
        text = String(text ?? '');
        if (maxWidth <= 4) return '';
        if (ctx.measureText(text).width <= maxWidth) return text;
        while (text.length > 1 && ctx.measureText(text + '…').width > maxWidth) text = text.slice(0, -1);
        return text + '…';
    }

    _button(ctx, b) {
        const S = GS.FIELDS.SEQUENCE_EDITOR;
        const pressed = this._drag && this._drag.button && this._drag.button.key === b.key;
        ctx.fillStyle = pressed ? GS.UI.BUTTON.PRESSED_BG : (b.active ? GS.UI.BUTTON.ACTIVE_BG : (b.bg || GS.UI.BUTTON.BG));
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.fillStyle = b.disabled ? GS.UI.BUTTON.TEXT_DISABLED : GS.UI.BUTTON.TEXT;
        ctx.font = GS.FONTS.SMALL_BOLD;
        ctx.textAlign = 'center';
        ctx.fillText(this._fit(ctx, b.label, b.w - 6), b.x + b.w / 2, b.y + b.h / 2 + 1);
        if (!b.disabled) this.renderProps.buttons.push(b);
        return S;
    }

    render(w) {
        const ctx = HCW.ctx;
        if (!ctx) return;
        const { x, y, sx, sy } = w;
        const S = GS.FIELDS.SEQUENCE_EDITOR;
        const ctl = typeof FGMSequences !== 'undefined' ? FGMSequences : null;
        const slot = this.sequenceSlot;
        const seq = slot ? Sequences.get(slot) : null;
        const run = slot ? Sequences.playbackOf(slot) : null;

        this.renderProps.buttons = [];
        this.renderProps.rows = [];
        this.renderProps.list = null;

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, sx, sy);
        ctx.clip();
        ctx.textBaseline = 'middle';
        ctx.fillStyle = S.BACKGROUND;
        ctx.fillRect(x, y, sx, sy);

        // ── title bar + buttons
        ctx.fillStyle = S.TITLE_BG;
        ctx.fillRect(x, y, sx, this.titleHeight);
        ctx.fillStyle = GS.UI.TITLE_BAR_LINE;
        ctx.fillRect(x, y + this.titleHeight - 2, sx, 2);

        const buttons = ctl ? ctl.titleButtons(this, seq, run, sx) : [];
        let bx = x + sx - 4;
        const bh = this.titleHeight - 8;
        [...buttons].reverse().forEach(b => {
            bx -= b.w;
            this._button(ctx, { ...b, x: bx, y: y + 3, h: bh });
            bx -= 4;
        });
        ctx.font = GS.FONTS.TITLE;
        ctx.textAlign = 'left';
        ctx.fillStyle = GS.PALETTE.TEXT_PRIMARY;
        const title = seq ? `Seq ${slot} · ${seq.name}` : this.getLabel();
        ctx.fillText(this._fit(ctx, title, bx - x - 12), x + 8, y + this.titleHeight / 2);

        // ── status line: current cue + fade progress
        const stY = y + this.titleHeight;
        ctx.fillStyle = S.STATUS_BG;
        ctx.fillRect(x, stY, sx, this.statusHeight);
        ctx.font = GS.FONTS.SMALL;
        ctx.textAlign = 'left';
        const status = ctl ? ctl.statusText(seq, run) : '';
        ctx.fillStyle = run && !run.releasing ? GS.TEXT.PRIMARY : S.TEXT_DIM;
        const barW = Math.min(220, sx * 0.3);
        ctx.fillText(this._fit(ctx, status, sx - barW - 24), x + 8, stY + this.statusHeight / 2);
        const info = ctl && run ? ctl.phaseInfo(run) : null;
        if (info) {
            const px = x + sx - barW - 8, py = stY + 6, ph = this.statusHeight - 12;
            ctx.fillStyle = S.PROGRESS_BG;
            ctx.fillRect(px, py, barW, ph);
            ctx.fillStyle = info.color;
            ctx.fillRect(px, py, barW * info.value, ph);
            ctx.font = GS.FONTS.TINY_BOLD;
            ctx.textAlign = 'center';
            ctx.fillStyle = GS.TEXT.PRIMARY;
            ctx.fillText(info.text, px + barW / 2, py + ph / 2 + 1);
            ctx.textAlign = 'left';
        }

        // ── header
        const cols = this._layoutColumns(sx);
        const hy = stY + this.statusHeight;
        ctx.fillStyle = S.HEADER_BG;
        ctx.fillRect(x, hy, sx, this.headerHeight);
        ctx.font = GS.FONTS.SMALL_BOLD;
        ctx.fillStyle = S.HEADER_TEXT;
        cols.forEach(c => ctx.fillText(this._fit(ctx, c.label, c.w - 8), x + c.x + 6, hy + this.headerHeight / 2));

        // ── rows
        const ly = hy + this.headerHeight;
        const lh = y + sy - ly;
        this.renderProps.list = { x, y: ly, w: sx, h: lh };
        this.scrollY = this._clampScroll(this.scrollY);
        ctx.beginPath();
        ctx.rect(x, ly, sx, lh);
        ctx.clip();

        if (!seq) {
            this._empty(ctx, x, ly, sx, slot ? `Sequence ${slot} does not exist` : 'No sequence — tap "Seq" to pick or create one');
        } else if (!seq.cues.length) {
            this._empty(ctx, x, ly, sx, 'No cues yet — set values in the programmer, then tap Store');
        }

        (seq ? seq.cues : []).forEach((cue, i) => {
            const ry = ly + this.scrollY + i * this.rowHeight;
            if (ry + this.rowHeight < ly || ry > y + sy) return;
            const current = run && !run.releasing && run.cueNo === cue.no;
            const next = run && !run.releasing && run.nextNo === cue.no && !current;
            ctx.fillStyle = current ? S.ROW_CURRENT : next ? S.ROW_NEXT : (i % 2 ? S.ROW_ODD : S.ROW_EVEN);
            ctx.fillRect(x, ry, sx, this.rowHeight);
            if (current || next) {
                ctx.fillStyle = current ? S.CURRENT_BAR : S.NEXT_BAR;
                ctx.fillRect(x, ry, 4, this.rowHeight);
            }

            cols.forEach(c => {
                // running bar inside the timing cell (delay / fade of the current cue, time of the next one)
                const bar = ctl ? ctl.cellProgress(cue, c.key, run, !!run && run.cueNo === cue.no) : null;
                if (bar) {
                    const bx = x + c.x + 1, bw = c.w - 2;
                    ctx.fillStyle = bar.color + '40';
                    ctx.fillRect(bx, ry + 2, bw * bar.value, this.rowHeight - 4);
                    ctx.fillStyle = bar.color;
                    ctx.fillRect(bx, ry + this.rowHeight - 4, bw * bar.value, 3);
                }
                const cell = ctl ? ctl.cellText(slot, cue, c.key) : { text: '' };
                ctx.font = c.key === 'no' ? GS.FONTS.LABEL : GS.FONTS.SMALL;
                ctx.fillStyle = cell.color || S.TEXT;
                ctx.textAlign = 'left';
                const prefix = c.key === 'no' ? (current ? '▶ ' : next ? '› ' : '') : '';
                ctx.fillText(this._fit(ctx, prefix + cell.text, c.w - 10), x + c.x + 6, ry + this.rowHeight / 2 + 1);
                this.renderProps.rows.push({ x: x + c.x, y: Math.max(ry, ly), w: c.w, h: Math.min(this.rowHeight, ry + this.rowHeight - ly), no: cue.no, col: c.key });
            });

            ctx.strokeStyle = S.GRID;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, ry + this.rowHeight - 0.5);
            ctx.lineTo(x + sx, ry + this.rowHeight - 0.5);
            ctx.stroke();
        });

        // column lines
        ctx.strokeStyle = S.GRID;
        cols.slice(1).forEach(c => {
            ctx.beginPath();
            ctx.moveTo(x + c.x + 0.5, hy);
            ctx.lineTo(x + c.x + 0.5, y + sy);
            ctx.stroke();
        });

        ctx.restore();
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
    }

    _empty(ctx, x, y, w, text) {
        ctx.font = GS.FONTS.SMALL;
        ctx.textAlign = 'center';
        ctx.fillStyle = GS.FIELDS.SEQUENCE_EDITOR.EMPTY_TEXT;
        ctx.fillText(this._fit(ctx, text, w - 20), x + w / 2, y + 30);
        ctx.textAlign = 'left';
    }

    /** Column x / width for the window width (fixed columns first, the rest shared by flex). */
    _layoutColumns(sx) {
        const cols = HCWSequenceEditorField.COLUMNS;
        const fixed = cols.reduce((n, c) => n + (c.w || 0), 0);
        const flex = cols.reduce((n, c) => n + (c.flex || 0), 0);
        const free = Math.max(60, sx - fixed);
        let cx = 0;
        return cols.map(c => {
            const w = c.w || Math.round(free * c.flex / flex);
            const out = { ...c, x: cx, w };
            cx += w;
            return out;
        });
    }
}

globalThis.HCWSequenceEditorField = HCWSequenceEditorField;
