/*
 * HCWSettingsField: a list of settings, made from a schema. Every folder is a
 * coloured tile with its rows beside it, a tap on the tile folds it. What a row
 * can do shows in its look:
 *   box        toggle, radio, value and text: can be changed
 *   ›          button with a hint: opens something
 *   blue row   button without a hint: does something (red: deletes)
 *   plain text info: only to read
 */

class HCWSettingsField extends HCWBaseField {
    static get ROW() { return 35; }
    static get GAP() { return 3; }
    static get SECTION_GAP() { return 8; }
    static get LINE() { return 13; }
    /* All boxes are this wide when there is room, so their edges line up. */
    static get BOX() { return 450; }

    constructor(label = 'Settings') {
        super(label);
        this.className = 'HCWSettingsField';
        this._insertClassKeyword();

        this.scrollOffset = 0;
        this.totalContentHeight = 0;
        this._maxScrollOffset = 0;

        this._isDraggingScroll = false;
        this._dragStartY = 0;
        this._dragStartScroll = 0;
        this._hasDragged = false;
        this._pressedTarget = null;

        /* A panel that stays open, filled by FGMPanels. */
        this.panel = null;
        this.schema = { items: [] };
        this.headerHeight = 28;

        /* A dialog is only as high as its content, up to this height. */
        this._maxWindowHeight = 0;
        this._measured = new WeakMap();
        this.renderProps = { hitTargets: [] };
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.SETTINGS || 'CONTEXT_FIELD_SETTINGS';
    }

    getExcludedJSONKeys() {
        return [...super.getExcludedJSONKeys(), 'schema', 'totalContentHeight', 'scrollOffset'];
    }

    get holdTitleHeight() { return this.headerHeight; }

    setSchema(schema) {
        if (typeof schema === 'string') {
            try { this.schema = JSON.parse(schema); } catch (e) { console.error("HCWSettingsField invalid JSON schema:", e); }
        } else if (typeof schema === 'object') {
            this.schema = schema;
        }
        this.scrollOffset = 0;
        this.updateFrame();
        return this;
    }

    getValues() {
        const values = {};
        const collect = (items) => {
            if (!Array.isArray(items)) return;
            items.forEach(item => {
                if (item.type === 'folder' && item.items) {
                    collect(item.items);
                } else if (item.id && item.value !== undefined) {
                    values[item.id] = item.value;
                }
            });
        };
        if (this.schema && this.schema.items) collect(this.schema.items);
        return values;
    }

    getValue(id) {
        return this.getValues()[id];
    }

    setValue(id, newValue) {
        const update = (items) => {
            if (!Array.isArray(items)) return false;
            for (let item of items) {
                if (item.type === 'folder' && item.items) {
                    if (update(item.items)) return true;
                } else if (item.id === id) {
                    item.value = newValue;
                    return true;
                }
            }
            return false;
        };
        if (this.schema && this.schema.items) {
            update(this.schema.items);
            this.updateFrame();
        }
        return this;
    }

    findItem(id) {
        const find = (items) => {
            if (!Array.isArray(items)) return null;
            for (const item of items) {
                if (item.id === id) return item;
                if (item.type === 'folder') {
                    const hit = find(item.items);
                    if (hit) return hit;
                }
            }
            return null;
        };
        return find(this.schema && this.schema.items);
    }

    updateItem(id, props) {
        const item = this.findItem(id);
        if (item) {
            Object.assign(item, props);
            this.updateFrame();
        }
        return this;
    }

    _targetAt({ mouseX, mouseY }) {
        return this.renderProps.hitTargets.findLast(t => mouseX >= t.x && mouseX <= t.x + t.w && mouseY >= t.y && mouseY <= t.y + t.h) || null;
    }

    _scrollTo(offset) {
        this.scrollOffset = Math.max(0, Math.min(this._maxScrollOffset, offset));
    }

    _interaction(interaction) {
        if (interaction.type === 'mousedown') {
            this._isDraggingScroll = true;
            this._dragStartY = interaction.mouseY;
            this._dragStartScroll = this.scrollOffset;
            this._hasDragged = false;
            this._pressedTarget = this._targetAt(interaction);
        } else if (interaction.type === 'mousemove') {
            if (!this._isDraggingScroll) return;
            const dy = interaction.mouseY - this._dragStartY;
            if (Math.abs(dy) > 4) this._hasDragged = true;
            this._scrollTo(this._dragStartScroll - dy);
        } else if (interaction.type === 'mouseup') {
            const target = this._isDraggingScroll && !this._hasDragged ? this._pressedTarget : null;
            this._isDraggingScroll = false;
            this._hasDragged = false;
            this._pressedTarget = null;
            if (target && !this._muted) this._press(target);
        } else if (interaction.type === 'scroll') {
            this._scrollTo(this.scrollOffset + interaction.deltaY * 0.4);
        }
        this.updateFrame();
    }

    _press({ targetType, item, optValue }) {
        const A = GLOBAL_TYPES.ACTIONS.SETTINGS_UPDATES;
        if (targetType === 'folderToggle') {
            /* The schema may be a new one since the finger went down. */
            const folder = (this.schema.items || []).find(i => i.type === 'folder' && i.id === item.id) || item;
            folder.collapsed = !folder.collapsed;
        } else if (targetType === 'radioOption' || targetType === 'toggle') {
            item.value = targetType === 'toggle' ? !item.value : optValue;
            this.emitAction(A.CHANGE, { id: item.id, value: item.value, item });
        } else {
            this.emitAction(A.PRESS, { id: item.id, item });
        }
    }

    /* Folders are sections, loose rows get a section of their own. */
    _sections() {
        const out = [];
        ((this.schema && this.schema.items) || []).forEach(item => {
            if (item.type === 'folder') out.push({ folder: item, title: item.title || item.label || '', items: item.items || [] });
            else if (out.length && !out[out.length - 1].folder) out[out.length - 1].items.push(item);
            else out.push({ folder: null, title: 'General', items: [item] });
        });
        return out;
    }

    static _optionsOf(item) {
        if (item.type === 'toggle') return [{ label: 'Off', value: false }, { label: 'On', value: true }];
        return (item.options || []).map(o => (typeof o === 'object' ? o : { label: String(o), value: o }));
    }

    static _isAction(item) { return item.type === 'button' && !item.hint; }

    /* One line, or smaller on up to `max` lines. */
    _lines(ctx, text, w, max = 2) {
        text = String(text ?? '');
        ctx.font = GS.FONTS.TITLE;
        if (ctx.measureText(text).width <= w) return { font: GS.FONTS.TITLE, lines: [text] };
        ctx.font = GS.FONTS.SMALL_BOLD;
        return { font: GS.FONTS.SMALL_BOLD, lines: this._wrapLabel(ctx, text, w, max) };
    }

    /* Choices next to each other: the same width when their text fits, a new line when there is no room. */
    _choices(ctx, options, w) {
        ctx.font = GS.FONTS.SMALL_BOLD;
        const rows = [];
        let row = null;
        options.forEach(o => {
            const need = Math.min(w, ctx.measureText(o.label).width + 14);
            if (!row || row.sum + need > w) rows.push(row = { sum: 0, cells: [] });
            row.sum += need;
            row.cells.push({ option: o, need });
        });
        rows.forEach(({ sum, cells }) => {
            const wide = Math.min(w, Math.max(HCWSettingsField.BOX, sum)), even = wide / cells.length;
            const same = cells.every(c => c.need <= even);
            let at = 0;
            cells.forEach(c => { c.x = at; c.w = same ? even : wide * c.need / sum; at += c.w; });
        });
        return rows.map(r => r.cells);
    }

    /* How a row looks at this width: its height, its lines of text and its choices. */
    _measure(ctx, item, w) {
        const key = [w, item.label, item.value, item.hint].join('|');
        const known = this._measured.get(item);
        if (known && known.key === key) return known;

        const { ROW, LINE } = HCWSettingsField;
        const high = (...texts) => Math.max(ROW, ...texts.map(t => (t.lines.length > 1 ? t.lines.length * LINE + 12 : 0)));
        const label = item.label || item.id;
        const m = { key };
        if (HCWSettingsField._isAction(item) || (item.type === 'info' && !String(item.value ?? ''))) {
            m.name = this._lines(ctx, label, w - (item.type === 'info' ? 24 : 50), 3);
            m.height = high(m.name);
        } else {
            m.split = Math.round(Math.max(100, Math.min(420, w * 0.42)));
            m.name = this._lines(ctx, label, m.split - 20, 3);
            const free = w - m.split - 12;
            if (item.type === 'toggle' || item.type === 'radio') {
                const options = HCWSettingsField._optionsOf(item);
                m.choices = this._choices(ctx, options, free);
                m.height = high(m.name);
                if (m.choices.length > 1) {
                    /* No room beside the name: the choices stand below it. */
                    m.split = w;
                    m.name = this._lines(ctx, label, w - 24, 3);
                    m.choices = this._choices(ctx, options, w - 12);
                    m.below = m.name.lines.length * LINE + 11;
                    m.height = m.below + m.choices.length * (ROW - 8) + 4;
                }
            } else {
                const side = item.type === 'button' ? 48 : 16;
                m.value = this._lines(ctx, item.type === 'button' ? item.hint : item.value, free - side, 4);
                ctx.font = m.value.font;
                m.boxW = Math.min(free, Math.max(HCWSettingsField.BOX, ...m.value.lines.map(l => ctx.measureText(l).width + side)));
                m.height = high(m.name, m.value) + (m.value.lines.length > 2 && item.type !== 'info' ? 6 : 0);
            }
        }
        this._measured.set(item, m);
        return m;
    }

    /* Where every section and row stands, from the top of the content. */
    _layout(ctx, w) {
        const { ROW, GAP, SECTION_GAP } = HCWSettingsField;
        const side = Math.round(Math.max(84, Math.min(180, w * 0.19)));
        let y = 0;
        const sections = this._sections().map(s => {
            ctx.font = GS.FONTS.LABEL;
            const title = this._wrapLabel(ctx, s.title, side - 16, 4);
            const shut = !!(s.folder && s.folder.collapsed);
            let at = 0;
            const rows = shut ? [] : s.items.map(item => {
                const m = this._measure(ctx, item, w - side), row = { item, m, y: at };
                at += m.height + GAP;
                return row;
            });
            const height = Math.max(at - GAP, title.length * 14 + 10, ROW);
            const section = { ...s, title, shut, rows, y, height };
            y += height + SECTION_GAP;
            return section;
        });
        return { side, sections, height: Math.max(0, y - SECTION_GAP) };
    }

    setMaxWindowHeight(height) {
        this._maxWindowHeight = height;
        return this;
    }

    get fitsContent() { return this._maxWindowHeight > 0; }

    /* Called before a dialog is drawn: it gets the height of its content. */
    fitWindow(window) {
        this._fill();
        const frame = window.touchzone * 2;
        const height = Math.min(this._maxWindowHeight, Math.ceil(this._layout(HCW.ctx, window.sx - frame).height) + this.headerHeight + frame);
        if (height === this._fittedHeight) return;
        this._fittedHeight = height;
        window.sy = height;
        HCWWindow._recalc(window);
    }

    _fill() {
        if (this.panel && !this._filled) FGMPanels.fill(this);
    }

    render({ x, y, sx, sy }) {
        const ctx = HCW.ctx;
        if (!ctx) return;
        this._fill();

        const C = GS.FIELDS.SETTINGS;
        const top = y + this.headerHeight, viewH = Math.max(0, sy - this.headerHeight);
        this.renderProps.hitTargets = [];
        this._view = { top, end: top + viewH };

        this._box(ctx, C.BACKGROUND, x, y, sx, sy);
        const { side, sections, height } = this._layout(ctx, sx);
        this.totalContentHeight = height;
        this._maxScrollOffset = Math.max(0, height - viewH);
        this._scrollTo(this.scrollOffset);

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, top, sx, viewH);
        ctx.clip();
        sections.forEach((s, i) => {
            const at = top - this.scrollOffset + s.y;
            if (this._isSeen(at, s.height)) this._drawSection(ctx, s, x, at, side, sx, C.SECTION_COLORS[i % C.SECTION_COLORS.length]);
        });
        if (this._maxScrollOffset) {
            const thumb = Math.max(18, viewH * viewH / height);
            this._box(ctx, C.SCROLL_TRACK, x + sx - 4, top, 3, viewH);
            this._box(ctx, GS.PALETTE.ACCENT_GREEN + 'aa', x + sx - 4, top + (this.scrollOffset / this._maxScrollOffset) * (viewH - thumb), 3, thumb);
        }
        ctx.restore();

        this._box(ctx, GS.HEADER.BG, x, y, sx, this.headerHeight);
        this._box(ctx, GS.HEADER.ACCENT_LINE, x, y + this.headerHeight - 2, sx, 2);
        ctx.font = GS.FONTS.TITLE;
        ctx.fillStyle = GS.PALETTE.TEXT_PRIMARY;
        ctx.textAlign = 'left';
        ctx.fillText(this._fit(ctx, this.getLabel(), sx - 20), x + 10, y + 18);
        ctx.textAlign = 'start';
    }

    _isSeen(y, h) { return y < this._view.end && y + h > this._view.top; }

    _box(ctx, color, x, y, w, h) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
    }

    _frame(ctx, x, y, w, h) {
        ctx.strokeStyle = GS.FIELDS.SETTINGS.BOX_BORDER;
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w) - 1, Math.round(h) - 1);
    }

    /* Lines of text around the height `cy`. */
    _text(ctx, { font, lines }, x, cy, color, align = 'left', lineH = HCWSettingsField.LINE) {
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        lines.forEach((l, i) => ctx.fillText(l, x, cy + 4.5 + (i - (lines.length - 1) / 2) * lineH));
    }

    /* Something that can be tapped, only the part of it that can be seen. true while it is pressed. */
    _hit(targetType, item, x, y, w, h, optValue) {
        const from = Math.max(y, this._view.top), to = Math.min(y + h, this._view.end);
        if (to > from) this.renderProps.hitTargets.push({ targetType, item, optValue, x, y: from, w, h: to - from });
        const p = this._pressedTarget;
        return !!p && !this._hasDragged && p.targetType === targetType && p.item.id === item.id && p.optValue === optValue;
    }

    _drawSection(ctx, s, x, y, side, w, color) {
        const C = GS.FIELDS.SETTINGS, { height: h } = s, tileW = side - 5;
        const pressed = !!s.folder && this._hit('folderToggle', s.folder, x, y, s.shut ? w : tileW, h);
        this._box(ctx, pressed ? C.PRESSED_BG : color, x, y, tileW, h);
        ctx.strokeStyle = C.SECTION_BORDER;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, tileW - 1, h - 1);

        /* The name stays in the part that can be seen. */
        const from = Math.max(y, this._view.top), seen = Math.min(y + h, this._view.end) - from;
        const lines = s.title.slice(0, Math.floor((seen - 4) / 14));
        if (lines.length) this._text(ctx, { font: GS.FONTS.LABEL, lines }, x + tileW / 2, from + seen / 2, GS.PALETTE.TEXT_PRIMARY, 'center', 14);

        if (!s.rows.length) {
            this._box(ctx, C.ROW_BG, x + side, y, w - side, h);
            const count = s.items.length;
            const note = count ? `${count} row${count === 1 ? '' : 's'} ▸` : 'nothing here';
            this._text(ctx, { font: GS.FONTS.TITLE, lines: [note] }, x + side + 12, y + h / 2, GS.TEXT.MUTED);
        }
        s.rows.forEach(r => { if (this._isSeen(y + r.y, r.m.height)) this._drawRow(ctx, r.item, r.m, x + side, y + r.y, w - side, color); });
    }

    _drawRow(ctx, item, m, x, y, w, color) {
        const C = GS.FIELDS.SETTINGS, h = m.height, info = item.type === 'info';
        const warn = item.color === GS.STATUS.WARN ? item.color : GS.PALETTE.TEXT_PRIMARY;
        if (HCWSettingsField._isAction(item)) {
            const pressed = this._hit('button', item, x, y, w, h);
            this._box(ctx, pressed ? C.PRESSED_BG : item.color === GS.STATUS.ERROR ? C.DELETE_BG : C.ACTION_BG, x, y, w, h);
            this._text(ctx, m.name, x + 12, y + h / 2, warn);
            this._arrow(ctx, x + w - 14, y + h / 2);
            return;
        }

        this._box(ctx, C.ROW_BG, x, y, w, h);
        if (!m.split) {
            this._text(ctx, m.name, x + 12, y + h / 2, item.color || GS.TEXT.MUTED);
            return;
        }
        ctx.globalAlpha = 0.5;
        this._box(ctx, color, x, y, m.split, m.below || h);
        ctx.globalAlpha = 1;
        this._text(ctx, m.name, x + 12, y + (m.below || h) / 2, info ? GS.TEXT.SOFT : GS.PALETTE.TEXT_PRIMARY);

        const bx = x + (m.below ? 0 : m.split) + 6, by = y + 4, bh = h - 8;
        if (m.choices) {
            if (item.type === 'toggle') this._hit('toggle', item, x + (m.below ? 0 : m.split), y, w - (m.below ? 0 : m.split), h);
            const cellH = m.below ? HCWSettingsField.ROW - 8 : bh;
            m.choices.forEach((cells, i) => this._drawChoices(ctx, item, cells, bx, m.below ? y + m.below + i * cellH : by, cellH));
            return;
        }

        if (!info) {
            const pressed = this._hit(item.type === 'button' ? 'button' : 'textInput', item, x + m.split, y, w - m.split, h);
            if (pressed || item.type !== 'button') this._box(ctx, pressed ? C.PRESSED_BG : C.BOX_BG, bx, by, m.boxW, bh);
            if (item.type === 'button') this._arrow(ctx, x + w - 14, y + h / 2);
            else this._frame(ctx, bx, by, m.boxW, bh);
        }
        this._text(ctx, m.value, bx + m.boxW / 2, y + h / 2, info ? item.color || GS.TEXT.SOFT : warn, 'center');
    }

    _drawChoices(ctx, item, cells, x, y, h) {
        const C = GS.FIELDS.SETTINGS, toggle = item.type === 'toggle';
        cells.forEach((c, i) => {
            const { label, value } = c.option;
            const on = toggle ? !!item.value === value : item.value === value, off = on && toggle && !value;
            const pressed = !toggle && this._hit('radioOption', item, x + c.x, y, c.w, h, value);
            if (on || pressed) this._box(ctx, pressed ? C.PRESSED_BG : off ? C.OFF_BG : C.ON_BG, x + c.x, y, c.w, h);
            ctx.font = GS.FONTS.TITLE;
            const font = ctx.measureText(label).width > c.w - 8 ? GS.FONTS.SMALL_BOLD : GS.FONTS.TITLE;
            ctx.font = font;
            this._text(ctx, { font, lines: [this._fit(ctx, label, c.w - 6)] }, x + c.x + c.w / 2, y + h / 2, off || pressed ? GS.PALETTE.TEXT_PRIMARY : on ? GS.PALETTE.ACCENT_GREEN : GS.TEXT.MUTED, 'center');
            if (i) this._box(ctx, C.BOX_BORDER, Math.round(x + c.x), y, 1, h);
        });
        const last = cells[cells.length - 1];
        this._frame(ctx, x, y, last.x + last.w, h);
    }

    _arrow(ctx, x, cy) {
        this._text(ctx, { font: GS.FONTS.TITLE, lines: ['›'] }, x, cy, GS.TEXT.MUTED, 'right');
    }
}

globalThis.HCWSettingsField = HCWSettingsField;
