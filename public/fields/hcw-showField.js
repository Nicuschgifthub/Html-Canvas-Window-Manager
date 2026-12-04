/**
 * HCWShowField — the show loader: the running show (rename, save, save as,
 * download / upload) and the show files on the console server (open, delete,
 * new show). Built on HCWPanelField, same look as Output & Network.
 *
 *   ┌ Show ──────────────────────────────────────── saved 12:04 ─ ✕ ┐
 *   │ My Show                                                         │
 *   │ [Save] [Save as] [Rename] [New show] [Download] [Upload]        │
 *   │  Name        File            Changed            Size            │
 *   │  My Show     my_show.json    04.12.2026 12:04   340 KB    OPEN  │
 *   │  Club Night  club_night.json 01.12.2026 20:10   210 KB  [Open][X]│
 *   └─────────────────────────────────────────────────────────────────┘
 *
 * FGMShowLoader (public/fgm/fgm-show-loader.js) feeds it and runs the intents.
 *
 * data: {
 *   connected, info: { name, fileName, savedAt },
 *   files: [{ fileName, name, modified, size, current }], error
 * }
 */
class HCWShowField extends HCWPanelField {
    constructor(label = 'Show') {
        super(label);
        this.className = 'HCWShowField';
        this.page = 'current';
        this.showNav = false;
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.SHOW;
    }

    /** DD.MM.YYYY HH:MM (24 h) */
    static time(ms) {
        if (!ms) return '—';
        const d = new Date(ms);
        const p = (n) => String(n).padStart(2, '0');
        return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }

    /** "today 12:04", "yesterday 18:30" or the full date */
    static ago(ms) {
        if (!ms) return '—';
        const d = new Date(ms), now = new Date();
        const p = (n) => String(n).padStart(2, '0');
        const hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
        const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
        const diff = Math.round((day(now) - day(d)) / 86400000);
        if (diff === 0) return `today ${hm}`;
        if (diff === 1) return `yesterday ${hm}`;
        return HCWShowField.time(ms);
    }

    static size(bytes) {
        const b = Number(bytes) || 0;
        if (b < 1024) return `${b} B`;
        if (b < 1024 * 1024) return `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB`;
        return `${(b / 1024 / 1024).toFixed(1)} MB`;
    }

    _report(intent, data = {}) {
        if (typeof FGMShowLoader !== 'undefined') FGMShowLoader.handle(this, intent, data);
    }

    _titleStatus(d) {
        if (!d.connected) return { text: '⚠ server not connected', color: GS.STATUS.OFFLINE };
        const info = d.info || {};
        if (info.dirty) return { text: 'unsaved changes', color: GS.FIELDS.PANEL.WARN };
        return { text: info.savedAt ? `saved ${HCWShowField.ago(info.savedAt)}` : 'saved', color: GS.PALETTE.TEXT_SECONDARY };
    }

    // ── one page: buttons + the show files as a table ────────────────────

    _renderPage(ctx, x, y, w, d) {
        const C = GS.FIELDS.PANEL;
        const B = GS.UI.BUTTON;
        const info = d.info || {};
        const files = d.files || [];
        const off = !d.connected;

        // current show (+ unsaved marker)
        const name = info.name || FGMShowHandler.getName();
        this._text(ctx, name, x, y + 12, { font: GS.FONTS.HEADER, maxW: w - 160 });
        if (info.dirty) {
            ctx.font = GS.FONTS.HEADER;
            const nw = Math.min(ctx.measureText(name).width, w - 160);
            this._text(ctx, '● unsaved changes', x + nw + 14, y + 12, { font: GS.FONTS.SMALL_BOLD, color: C.WARN });
        }
        let cy = y + 32;

        const buttons = [
            { label: 'Save', intent: 'save', kind: 'primary' },
            { label: 'Save as', intent: 'save-as' },
            { label: 'Rename', intent: 'rename' },
            { label: 'New show', intent: 'new' },
            { label: 'Download', intent: 'download', always: true },
            { label: 'Upload', intent: 'upload' }
        ];
        const gap = 6, bh = 40;
        const bw = (w - gap * (buttons.length - 1)) / buttons.length;
        buttons.forEach((b, k) => this._button(ctx, 'content', x + k * (bw + gap), cy, bw, bh, b.label, {
            intent: b.intent, kind: b.kind, disabled: off && !b.always, font: GS.FONTS.LABEL
        }));
        cy += bh + 14;

        // table
        const actW = 150;
        const cols = [
            { title: 'Name', w: 0.36 },
            { title: 'File', w: 0.30 },
            { title: 'Changed', w: 0.22 },
            { title: 'Size', w: 0.12 }
        ];
        const tw = w - actW;
        let cx = x;
        cols.forEach(c => { c.x = cx; c.w = c.w * tw; cx += c.w; });

        const headH = 34, rowH = 40;
        ctx.fillStyle = B.BG;
        ctx.fillRect(x, cy, w, headH);
        cols.forEach(c => this._text(ctx, c.title, c.x + c.w / 2, cy + headH / 2, { font: GS.FONTS.LABEL, align: 'center', maxW: c.w - 10 }));
        cy += headH;

        if (!files.length) {
            ctx.fillStyle = C.ROW_EVEN;
            ctx.fillRect(x, cy, w, rowH);
            this._text(ctx, off ? 'not connected' : 'no shows', x + w / 2, cy + rowH / 2, { font: GS.FONTS.LABEL, color: C.HINT, align: 'center' });
            return cy + rowH;
        }

        files.forEach((f, k) => {
            ctx.fillStyle = f.current ? GS.UI.BUTTON.ACTIVE_BG : k % 2 ? C.ROW_ODD : C.ROW_EVEN;
            ctx.fillRect(x, cy, w, rowH);
            const cells = [f.name, f.fileName, HCWShowField.time(f.modified), HCWShowField.size(f.size)];
            cols.forEach((c, i) => {
                this._text(ctx, cells[i], c.x + c.w / 2, cy + rowH / 2, { font: GS.FONTS.SMALL_BOLD, align: 'center', maxW: c.w - 10 });
                if (i) { ctx.fillStyle = C.DIVIDER; ctx.fillRect(c.x, cy, 1, rowH); }
            });

            const ax = x + w - actW + 6, ay = cy + 5, ah = rowH - 10;
            if (f.current) {
                this._text(ctx, 'OPEN', ax + (actW - 12) / 2, cy + rowH / 2, { font: GS.FONTS.LABEL, color: C.GOOD, align: 'center' });
            } else {
                this._button(ctx, 'content', ax, ay, actW - 12 - ah - 6, ah, 'Open', { intent: 'open', data: { fileName: f.fileName }, disabled: off });
                this._button(ctx, 'content', x + w - 6 - ah, ay, ah, ah, 'X', { intent: 'delete', data: { fileName: f.fileName }, kind: 'danger', disabled: off });
            }
            cy += rowH;
        });
        return cy;
    }
}

globalThis.HCWShowField = HCWShowField;
