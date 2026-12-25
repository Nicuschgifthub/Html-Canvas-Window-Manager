/*
 * HCWFixtureSheetField: scrollable grid with frozen leading columns. Only draws
 * the rows / columns it is given (filled by FGMFixtureSheet).
 */

class HCWFixtureSheetField extends HCWBaseField {
    constructor(label = 'Fixture Sheet') {
        super(label);
        this.className = 'HCWFixtureSheetField';
        this._insertClassKeyword();

        this.sheetOptions = { groups: null, display: 'auto' };

        this.titleHeight = 24;
        this.groupStripHeight = 4;
        this.headerHeight = 22;
        this.rowHeight = 32;

        this.scrollX = 0;
        this.scrollY = 0;

        this._sheet = { subtitle: '', fixed: 0, columns: [], rows: [] };
        this._drag = null;
        this._filterButton = null;

        this.renderProps = {
            startX: null, startY: null, endX: null, endY: null, sx: null, sy: null,
            colors: {
                background: GS.FIELDS.FIXTURE_SHEET.BACKGROUND,
                title: GS.FIELDS.FIXTURE_SHEET.TITLE,
                header: GS.FIELDS.FIXTURE_SHEET.HEADER,
                rowEven: GS.FIELDS.FIXTURE_SHEET.ROW_EVEN,
                rowOdd: GS.FIELDS.FIXTURE_SHEET.ROW_ODD,
                rowSelected: GS.FIELDS.FIXTURE_SHEET.ROW_SELECTED,
                selectedBar: GS.FIELDS.FIXTURE_SHEET.SELECTED_BAR,
                grid: GS.FIELDS.FIXTURE_SHEET.GRID,
                text: GS.FIELDS.FIXTURE_SHEET.TEXT,
                textDim: GS.FIELDS.FIXTURE_SHEET.TEXT_DIM,
                textSub: GS.FIELDS.FIXTURE_SHEET.TEXT_SUB
            }
        };
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.FIXTURE_SHEET;
    }

    get holdTitleHeight() { return this.titleHeight; }

    getExcludedJSONKeys() {
        return [...super.getExcludedJSONKeys(), '_sheet', '_drag', 'titleHeight', 'groupStripHeight', 'headerHeight', 'rowHeight'];
    }

    getSheetOptions() {
        if (!this.sheetOptions) this.sheetOptions = { groups: null, display: 'auto' };
        return this.sheetOptions;
    }

    setSheetOptions(changes) {
        this.sheetOptions = { ...this.getSheetOptions(), ...changes };
        return this;
    }

    setSheet(sheet) {
        this._sheet = { subtitle: '', fixed: 0, columns: [], rows: [], ...sheet };
        this._clampScroll();
        this.updateFrame();
        return this;
    }

    _bodyTop(y) {
        return y + this.titleHeight + this.groupStripHeight + this.headerHeight;
    }

    _fixedWidth() {
        return this._sheet.columns.slice(0, this._sheet.fixed).reduce((n, c) => n + c.width, 0);
    }

    _scrollWidth() {
        return this._sheet.columns.slice(this._sheet.fixed).reduce((n, c) => n + c.width, 0);
    }

    _clampScroll() {
        const sx = this.renderProps.sx || 0;
        const sy = this.renderProps.sy || 0;
        const viewW = Math.max(0, sx - this._fixedWidth());
        const viewH = Math.max(0, sy - (this.titleHeight + this.groupStripHeight + this.headerHeight));
        const maxX = Math.max(0, this._scrollWidth() - viewW);
        const maxY = Math.max(0, this._sheet.rows.length * this.rowHeight - viewH);
        this.scrollX = Math.min(0, Math.max(-maxX, this.scrollX));
        this.scrollY = Math.min(0, Math.max(-maxY, this.scrollY));
    }

    /* What lies under a point: { part: 'filter' | 'title' | 'header' | 'cell', row, column }. */
    _hit(px, py) {
        const { startX, startY } = this.renderProps;
        const b = this._filterButton;
        if (py < startY + this.titleHeight) return { part: b && px >= b.x ? 'filter' : 'title' };
        const fixedW = this._fixedWidth();
        let left = startX + (px - startX < fixedW ? 0 : this.scrollX);
        const column = this._sheet.columns.find(col => { left += col.width; return px < left; }) || null;
        const top = this._bodyTop(startY);
        if (py < top) return { part: 'header', column };
        return { part: 'cell', column, row: this._sheet.rows[Math.floor((py - top - this.scrollY) / this.rowHeight)] || null };
    }

    _pressed(px, py) {
        const A = GLOBAL_TYPES.ACTIONS.FIXTURE_SHEET_UPDATES;
        const { part, row, column } = this._hit(px, py);
        if (part === 'filter') this.emitAction(A.FILTER_PRESS, {});
        else if (part === 'header' && column && column.attribute) this.emitAction(A.HEADER_PRESS, { attribute: column.attribute });
        else if (part === 'cell' && row) {
            const cell = column && column.attribute ? row.cells[this._sheet.columns.indexOf(column)] : null;
            if (cell && cell.text) this.emitAction(A.CELL_PRESS, { rowId: row.id, attribute: column.attribute });
            else this.emitAction(A.ROW_PRESS, { rowId: row.id });
        }
    }

    _interaction(interaction) {
        const { type, mouseX, mouseY } = interaction;

        if (type === 'mousedown') {
            this._drag = { x: mouseX, y: mouseY, lastX: mouseX, lastY: mouseY, moved: false };
        } else if (type === 'mousemove' && this._drag) {
            const dx = mouseX - this._drag.lastX;
            const dy = mouseY - this._drag.lastY;
            this._drag.lastX = mouseX;
            this._drag.lastY = mouseY;
            if (Math.abs(mouseX - this._drag.x) > 6 || Math.abs(mouseY - this._drag.y) > 6) this._drag.moved = true;
            if (this._drag.moved) {
                this.scrollX += dx;
                this.scrollY += dy;
                this._clampScroll();
                this.updateFrame();
            }
        } else if (type === 'mouseup') {
            const drag = this._drag;
            this._drag = null;
            if (drag && !drag.moved) this._pressed(drag.x, drag.y);
        } else if (type === 'scroll') {
            this.scrollY -= interaction.deltaY;
            this._clampScroll();
            this.updateFrame();
        }
    }

    render(w) {
        const ctx = HCW.ctx;
        if (!ctx) return;
        const { x, y, sx, sy } = w;
        const c = this.renderProps.colors;
        const sheet = this._sheet;
        this.renderProps.sx = sx;
        this.renderProps.sy = sy;
        this._clampScroll();

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, sx, sy);
        ctx.clip();

        ctx.fillStyle = c.background;
        ctx.fillRect(x, y, sx, sy);

        ctx.fillStyle = c.title;
        ctx.fillRect(x, y, sx, this.titleHeight);
        ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
        ctx.fillRect(x, y + this.titleHeight - 2, sx, 2);
        ctx.font = GS.FONTS.TITLE;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = GS.PALETTE.TEXT_PRIMARY;
        const button = sheet.filter ? { w: 92, x: x + sx - 92 } : null;
        this._filterButton = button;
        const right = button ? button.x : x + sx;
        const title = this._fit(ctx, this.getLabel(), (right - x) * 0.6 - 8);
        ctx.fillText(title, x + 8, y + this.titleHeight / 2);
        const titleEnd = x + 8 + ctx.measureText(title).width;
        if (sheet.subtitle) {
            ctx.font = GS.FONTS.SMALL;
            ctx.fillStyle = GS.PALETTE.TEXT_SECONDARY;
            ctx.textAlign = 'right';
            ctx.fillText(this._fit(ctx, sheet.subtitle, right - titleEnd - 20), right - 8, y + this.titleHeight / 2);
        }
        if (button) {
            ctx.fillStyle = sheet.filter.on ? c.rowSelected : c.header;
            ctx.fillRect(button.x, y + 2, button.w - 2, this.titleHeight - 5);
            ctx.font = GS.FONTS.SMALL_BOLD;
            ctx.textAlign = 'center';
            ctx.fillStyle = sheet.filter.on ? GS.PALETTE.ACCENT_GREEN : GS.PALETTE.TEXT_PRIMARY;
            ctx.fillText(this._fit(ctx, sheet.filter.label, button.w - 10), button.x + button.w / 2 - 1, y + this.titleHeight / 2);
        }

        const fixedW = this._fixedWidth();
        const headY = y + this.titleHeight;
        const bodyTop = this._bodyTop(y);

        const colX = [];
        let acc = 0;
        sheet.columns.forEach((col, i) => {
            if (i === sheet.fixed) acc = fixedW + this.scrollX;
            colX.push(x + acc);
            acc += col.width;
        });

        const drawColumns = (fromIdx, toIdx, clipX, clipW, drawRowCells) => {
            ctx.save();
            ctx.beginPath();
            ctx.rect(clipX, y + this.titleHeight, clipW, sy - this.titleHeight);
            ctx.clip();
            for (let i = fromIdx; i < toIdx; i++) {
                const col = sheet.columns[i];
                const cx = colX[i];
                if (cx > x + sx || cx + col.width < clipX) continue;

                ctx.fillStyle = col.groupColor || c.header;
                ctx.fillRect(cx, headY, col.width, this.groupStripHeight);
                ctx.fillStyle = col.chosen ? GS.PALETTE.ACCENT_GREEN : c.header;
                ctx.fillRect(cx, headY + this.groupStripHeight, col.width, this.headerHeight);
                ctx.font = GS.FONTS.SMALL_BOLD;
                ctx.textAlign = 'center';
                ctx.fillStyle = col.chosen ? c.background : GS.PALETTE.TEXT_PRIMARY;
                ctx.fillText(this._fit(ctx, col.label, col.width - 6), cx + col.width / 2, headY + this.groupStripHeight + this.headerHeight / 2);

                drawRowCells(i, cx, col);

                ctx.strokeStyle = c.grid;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(cx + col.width - 0.5, headY);
                ctx.lineTo(cx + col.width - 0.5, y + sy);
                ctx.stroke();
            }
            ctx.restore();
        };

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, bodyTop, sx, sy - (bodyTop - y));
        ctx.clip();
        sheet.rows.forEach((row, r) => {
            const ry = bodyTop + this.scrollY + r * this.rowHeight;
            if (ry + this.rowHeight < bodyTop || ry > y + sy) return;
            ctx.fillStyle = row.selected ? c.rowSelected : (r % 2 ? c.rowOdd : c.rowEven);
            ctx.fillRect(x, ry, sx, this.rowHeight);
        });
        ctx.restore();

        const cellPainter = (i, cx, col) => {
            ctx.save();
            ctx.beginPath();
            ctx.rect(cx, bodyTop, col.width, sy - (bodyTop - y));
            ctx.clip();
            ctx.font = i < sheet.fixed ? GS.FONTS.LABEL : GS.FONTS.MONO_READOUT;
            ctx.textAlign = i < sheet.fixed && i > 0 ? 'left' : 'center';
            sheet.rows.forEach((row, r) => {
                const ry = bodyTop + this.scrollY + r * this.rowHeight;
                if (ry + this.rowHeight < bodyTop || ry > y + sy) return;
                const cell = row.cells[i];
                if (!cell) return;
                if (cell.bg) {
                    ctx.fillStyle = cell.bg;
                    ctx.fillRect(cx + 1, ry + 1, col.width - 2, this.rowHeight - 2);
                }
                if (cell.text === undefined || cell.text === null || cell.text === '') return;
                ctx.fillStyle = cell.color || c.text;
                const tx = ctx.textAlign === 'left' ? cx + 6 : cx + col.width / 2;
                if (cell.sub) {
                    ctx.fillText(this._fit(ctx, cell.text, col.width - 8), tx, ry + this.rowHeight * 0.34 + 1);
                    ctx.font = GS.FONTS.SMALL;
                    ctx.fillStyle = c.textSub || GS.FIELDS.FIXTURE_SHEET.TEXT_SUB;
                    ctx.fillText(this._fit(ctx, cell.sub, col.width - 6), tx, ry + this.rowHeight * 0.72);
                    ctx.font = i < sheet.fixed ? GS.FONTS.LABEL : GS.FONTS.MONO_READOUT;
                } else {
                    ctx.fillText(this._fit(ctx, cell.text, col.width - 8), tx, ry + this.rowHeight / 2 + 1);
                }
            });
            ctx.restore();
        };

        drawColumns(sheet.fixed, sheet.columns.length, x + fixedW, sx - fixedW, cellPainter);
        drawColumns(0, sheet.fixed, x, fixedW, cellPainter);

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, bodyTop, sx, sy - (bodyTop - y));
        ctx.clip();
        sheet.rows.forEach((row, r) => {
            const ry = bodyTop + this.scrollY + r * this.rowHeight;
            if (ry + this.rowHeight < bodyTop || ry > y + sy) return;
            if (row.selected) {
                ctx.fillStyle = c.selectedBar;
                ctx.fillRect(x, ry, 3, this.rowHeight);
            }
            ctx.strokeStyle = c.grid;
            ctx.beginPath();
            ctx.moveTo(x, ry + this.rowHeight - 0.5);
            ctx.lineTo(x + sx, ry + this.rowHeight - 0.5);
            ctx.stroke();
        });
        ctx.restore();

        if (fixedW > 0) {
            ctx.fillStyle = GS.FIELDS.FIXTURE_SHEET.FROZEN_EDGE;
            ctx.fillRect(x + fixedW - 1, headY, 2, sy - this.titleHeight);
        }

        if (!sheet.rows.length) {
            ctx.font = GS.FONTS.SMALL;
            ctx.textAlign = 'center';
            ctx.fillStyle = c.textDim;
            ctx.fillText(this._fit(ctx, sheet.empty || 'No fixtures patched — Menu → Patch', sx - 16), x + sx / 2, bodyTop + 30);
        }

        ctx.restore();
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
    }
}

globalThis.HCWFixtureSheetField = HCWFixtureSheetField;
