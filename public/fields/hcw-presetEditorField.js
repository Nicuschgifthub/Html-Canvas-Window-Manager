/*
 * HCWPresetEditorField: the "Inside" view of an attribute preset. A grid with a
 * frozen name column and one column per attribute, split into a Global section
 * (one row per fixture type, valid for every fixture of that type) and a
 * Selected fixtures section (one row per fixture, wins over global). It only
 * draws the view it is given and reports taps to FGMPresetEditor.
 */

class HCWPresetEditorField extends HCWBaseField {
    constructor(label = 'Preset') {
        super(label);
        this.className = 'HCWPresetEditorField';
        this._insertClassKeyword();

        this.modal = false;
        this.pool = null;
        this.slot = null;

        this.titleHeight = 30;
        this.infoHeight = 22;
        this.headerHeight = 24;
        this.sectionHeight = 26;
        this.rowHeight = 34;
        this.nameWidth = 220;
        this.columnWidth = 118;

        this.scrollX = 0;
        this.scrollY = 0;

        this._view = { title: '', subtitle: '', columns: [], sections: [] };
        this._status = null;
        this._drag = null;
        this.renderProps = { buttons: [], cells: [], body: null, sx: 0, sy: 0 };
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.PRESET_EDITOR;
    }

    getExcludedJSONKeys() {
        return [...super.getExcludedJSONKeys(), 'modal', '_view', '_status', '_drag', 'renderProps', 'scrollX', 'scrollY'];
    }

    setPreset(pool, slot) {
        this.pool = pool;
        this.slot = Number(slot);
        this.scrollX = 0;
        this.scrollY = 0;
        return this;
    }

    setView(view) {
        this._view = { title: '', subtitle: '', columns: [], sections: [], ...view };
        this._clampScroll();
        this.updateFrame();
        return this;
    }

    setStatus(text, ok = true) {
        this._status = text ? { text, ok, until: Date.now() + 5000 } : null;
        this.updateFrame();
        if (text) setTimeout(() => this.updateFrame(), 5050);
        return this;
    }

    _report(intent, data = {}) {
        if (typeof FGMPresetEditor !== 'undefined') FGMPresetEditor.handle(this, intent, data);
    }

    _rowsHeight() {
        return this._view.sections.reduce((h, s) => h + this.sectionHeight + Math.max(1, s.rows.length) * this.rowHeight, 0);
    }

    _clampScroll() {
        const b = this.renderProps.body;
        if (!b) return;
        const maxX = Math.max(0, this._view.columns.length * this.columnWidth - (b.w - this.nameWidth));
        const maxY = Math.max(0, this._rowsHeight() - b.h);
        this.scrollX = Math.min(0, Math.max(-maxX, this.scrollX));
        this.scrollY = Math.min(0, Math.max(-maxY, this.scrollY));
    }

    _hit(list, x, y) {
        return list.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) || null;
    }

    _interaction(interaction) {
        const { type, mouseX: x, mouseY: y } = interaction;

        if (type === 'mousedown') {
            this._drag = {
                x, y, lastX: x, lastY: y, moved: false,
                button: this._hit(this.renderProps.buttons, x, y),
                cell: this._hit(this.renderProps.cells, x, y)
            };
            this.updateFrame();
        } else if (type === 'mousemove' && this._drag) {
            const d = this._drag;
            if (Math.abs(x - d.x) > 6 || Math.abs(y - d.y) > 6) d.moved = true;
            if (d.moved && !d.button) {
                this.scrollX += x - d.lastX;
                this.scrollY += y - d.lastY;
                this._clampScroll();
                this.updateFrame();
            }
            d.lastX = x;
            d.lastY = y;
        } else if (type === 'mouseup' && this._drag) {
            const d = this._drag;
            this._drag = null;
            if (!d.moved) {
                const btn = this._hit(this.renderProps.buttons, d.x, d.y);
                if (btn && d.button && btn.key === d.button.key) this._report('button', { key: btn.key });
                else if (!d.button && d.cell) this._report(d.cell.col === null ? 'row' : 'cell', { rowId: d.cell.rowId, col: d.cell.col });
            }
            this.updateFrame();
        } else if (type === 'scroll') {
            this.scrollY -= interaction.deltaY;
            this._clampScroll();
            this.updateFrame();
        }
    }

    _fit(ctx, text, maxWidth) {
        text = String(text ?? '');
        if (maxWidth <= 4) return '';
        if (ctx.measureText(text).width <= maxWidth) return text;
        while (text.length > 1 && ctx.measureText(text + '…').width > maxWidth) text = text.slice(0, -1);
        return text + '…';
    }

    _button(ctx, b) {
        const pressed = this._drag && this._drag.button && this._drag.button.key === b.key;
        ctx.fillStyle = pressed ? GS.UI.BUTTON.PRESSED_BG : (b.bg || GS.UI.BUTTON.BG);
        ctx.fillRect(b.x, b.y, b.w, b.h);
        ctx.fillStyle = GS.UI.BUTTON.TEXT;
        ctx.font = GS.FONTS.SMALL_BOLD;
        ctx.textAlign = 'center';
        ctx.fillText(this._fit(ctx, b.label, b.w - 6), b.x + b.w / 2, b.y + b.h / 2 + 1);
        this.renderProps.buttons.push(b);
    }

    _pushCell(rowId, col, x0, x1, top, bodyTop, bottom) {
        const y0 = Math.max(top, bodyTop);
        const y1 = Math.min(top + this.rowHeight, bottom);
        if (x1 > x0 && y1 > y0) this.renderProps.cells.push({ rowId, col, x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }

    _isPressed(rowId, col) {
        const c = this._drag && !this._drag.moved && this._drag.cell;
        return !!c && c.rowId === rowId && c.col === col;
    }

    render(w) {
        const ctx = HCW.ctx;
        if (!ctx) return;
        const { x, y, sx, sy } = w;
        const S = GS.FIELDS.PRESET_EDITOR;
        const view = this._view;

        this.renderProps.buttons = [];
        this.renderProps.cells = [];
        this.renderProps.sx = sx;
        this.renderProps.sy = sy;
        this.nameWidth = Math.max(140, Math.min(240, sx * 0.28));

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, sx, sy);
        ctx.clip();
        ctx.textBaseline = 'middle';

        ctx.fillStyle = S.BACKGROUND;
        ctx.fillRect(x, y, sx, sy);

        ctx.fillStyle = S.TITLE_BG;
        ctx.fillRect(x, y, sx, this.titleHeight);
        ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
        ctx.fillRect(x, y + this.titleHeight - 2, sx, 2);

        const buttons = [
            { key: 'close', label: 'Close', w: 70, bg: GS.UI.BUTTON.CLOSE_BG },
            { key: 'add', label: '+ Add selected', w: 116, bg: GS.UI.BUTTON.CREATE_BG },
            { key: 'recall', label: 'Recall', w: 70 }
        ];
        let bx = x + sx - 4;
        buttons.forEach(b => {
            bx -= b.w;
            this._button(ctx, { ...b, x: bx, y: y + 3, h: this.titleHeight - 8 });
            bx -= 4;
        });

        ctx.font = GS.FONTS.TITLE;
        ctx.textAlign = 'left';
        ctx.fillStyle = GS.PALETTE.TEXT_PRIMARY;
        ctx.fillText(this._fit(ctx, view.title || this.getLabel(), bx - x - 12), x + 8, y + this.titleHeight / 2);

        const infoY = y + this.titleHeight;
        ctx.fillStyle = S.INFO_BG;
        ctx.fillRect(x, infoY, sx, this.infoHeight);
        ctx.font = GS.FONTS.SMALL;
        const status = this._status && Date.now() < this._status.until ? this._status : null;
        ctx.fillStyle = status ? (status.ok ? S.STATUS_GOOD : S.STATUS_ERROR) : S.TEXT_DIM;
        ctx.fillText(this._fit(ctx, status ? status.text : view.subtitle, sx - 16), x + 8, infoY + this.infoHeight / 2);

        const headY = infoY + this.infoHeight;
        const bodyTop = headY + this.headerHeight;
        const body = { x, y: bodyTop, w: sx, h: Math.max(0, y + sy - bodyTop) };
        this.renderProps.body = body;
        this._clampScroll();

        const nameW = this.nameWidth;
        const colW = this.columnWidth;
        const colX = (i) => x + nameW + this.scrollX + i * colW;

        ctx.fillStyle = S.HEADER_BG;
        ctx.fillRect(x, headY, sx, this.headerHeight);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + nameW, headY, sx - nameW, this.headerHeight);
        ctx.clip();
        view.columns.forEach((c, i) => {
            const cx = colX(i);
            if (cx > x + sx || cx + colW < x + nameW) return;
            if (c.color) { ctx.fillStyle = c.color; ctx.fillRect(cx, headY, colW, 3); }
            ctx.font = GS.FONTS.SMALL_BOLD;
            ctx.textAlign = 'center';
            ctx.fillStyle = GS.PALETTE.TEXT_PRIMARY;
            ctx.fillText(this._fit(ctx, c.label, colW - 8), cx + colW / 2, headY + this.headerHeight / 2 + 1);
        });
        ctx.restore();
        ctx.font = GS.FONTS.SMALL_BOLD;
        ctx.textAlign = 'left';
        ctx.fillStyle = GS.PALETTE.TEXT_SECONDARY;
        ctx.fillText('Type / Fixture', x + 8, headY + this.headerHeight / 2 + 1);

        ctx.save();
        ctx.beginPath();
        ctx.rect(body.x, body.y, body.w, body.h);
        ctx.clip();

        let ry = bodyTop + this.scrollY;
        let stripe = 0;
        view.sections.forEach(section => {
            const global = section.id === 'global';
            if (ry + this.sectionHeight >= bodyTop && ry <= y + sy) {
                ctx.fillStyle = global ? S.SECTION_GLOBAL_BG : S.SECTION_SELECTIVE_BG;
                ctx.fillRect(x, ry, sx, this.sectionHeight);
                ctx.font = GS.FONTS.SMALL_BOLD;
                ctx.textAlign = 'left';
                ctx.fillStyle = global ? S.SECTION_GLOBAL_TEXT : S.SECTION_SELECTIVE_TEXT;
                ctx.fillText(this._fit(ctx, section.title, sx - 16), x + 8, ry + this.sectionHeight / 2 + 1);
            }
            ry += this.sectionHeight;

            if (!section.rows.length) {
                ctx.font = GS.FONTS.SMALL;
                ctx.fillStyle = S.TEXT_DIM;
                ctx.textAlign = 'left';
                ctx.fillText(this._fit(ctx, section.empty || '—', sx - 24), x + 16, ry + this.rowHeight / 2);
                ry += this.rowHeight;
                return;
            }

            section.rows.forEach(row => {
                const top = ry;
                ry += this.rowHeight;
                if (top + this.rowHeight < bodyTop || top > y + sy) { stripe++; return; }

                ctx.fillStyle = row.selected ? S.ROW_SELECTED : (stripe++ % 2 ? S.ROW_ODD : S.ROW_EVEN);
                ctx.fillRect(x, top, sx, this.rowHeight);

                ctx.save();
                ctx.beginPath();
                ctx.rect(x + nameW, top, sx - nameW, this.rowHeight);
                ctx.clip();
                view.columns.forEach((c, i) => {
                    const cx = colX(i);
                    if (cx > x + sx || cx + colW < x + nameW) return;
                    const cell = row.cells[c.key];
                    const pressed = this._isPressed(row.id, c.key);
                    if (pressed) { ctx.fillStyle = S.CELL_PRESSED; ctx.fillRect(cx + 1, top + 1, colW - 2, this.rowHeight - 2); }
                    if (cell && cell.text) {
                        ctx.textAlign = 'center';
                        ctx.font = GS.FONTS.MONO_READOUT;
                        ctx.fillStyle = cell.color || S.CELL_OWN;
                        const midY = cell.sub ? top + this.rowHeight * 0.36 : top + this.rowHeight / 2 + 1;
                        ctx.fillText(this._fit(ctx, cell.text, colW - 8), cx + colW / 2, midY);
                        if (cell.sub) {
                            ctx.font = GS.FONTS.SMALL;
                            ctx.fillStyle = S.TEXT_SUB;
                            ctx.fillText(this._fit(ctx, cell.sub, colW - 6), cx + colW / 2, top + this.rowHeight * 0.74);
                        }
                    }
                    this._pushCell(row.id, c.key, Math.max(cx, x + nameW), Math.min(cx + colW, x + sx), top, bodyTop, y + sy);
                    ctx.strokeStyle = S.GRID;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.moveTo(cx + colW - 0.5, top);
                    ctx.lineTo(cx + colW - 0.5, top + this.rowHeight);
                    ctx.stroke();
                });
                ctx.restore();

                if (this._isPressed(row.id, null)) { ctx.fillStyle = S.CELL_PRESSED; ctx.fillRect(x, top, nameW, this.rowHeight); }
                if (row.selected) { ctx.fillStyle = S.SELECTED_BAR; ctx.fillRect(x, top, 3, this.rowHeight); }
                ctx.textAlign = 'left';
                ctx.font = GS.FONTS.LABEL;
                ctx.fillStyle = row.color || S.TEXT;
                ctx.fillText(this._fit(ctx, row.label, nameW - 16), x + 10, top + this.rowHeight * 0.36);
                ctx.font = GS.FONTS.SMALL;
                ctx.fillStyle = S.TEXT_SUB;
                ctx.fillText(this._fit(ctx, row.sub || '', nameW - 16), x + 10, top + this.rowHeight * 0.74);
                this._pushCell(row.id, null, x, x + nameW, top, bodyTop, y + sy);

                ctx.strokeStyle = S.GRID;
                ctx.beginPath();
                ctx.moveTo(x, top + this.rowHeight - 0.5);
                ctx.lineTo(x + sx, top + this.rowHeight - 0.5);
                ctx.stroke();
            });
        });
        ctx.restore();

        ctx.fillStyle = S.FROZEN_EDGE;
        ctx.fillRect(x + nameW - 1, headY, 2, sy - (headY - y));

        if (!view.columns.length) {
            ctx.font = GS.FONTS.SMALL;
            ctx.textAlign = 'center';
            ctx.fillStyle = S.TEXT_DIM;
            ctx.fillText('This preset holds no values', x + nameW + (sx - nameW) / 2, headY + this.headerHeight / 2);
        }

        ctx.restore();
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
    }
}

globalThis.HCWPresetEditorField = HCWPresetEditorField;
