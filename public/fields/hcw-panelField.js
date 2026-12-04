/**
 * HCWPanelField — base of the full-screen "panel" fields (Output & Network,
 * Show loader): title bar, a nav column on the left, scrolling cards on the
 * right, in-field confirm / choose dialogs. Same look as the Effect Engine
 * (flat square buttons, green accent bar, #111 panels with a header bar).
 *
 *   ┌ title ───────────────────────────────────────── status ─ ✕ ┐
 *   │ SECTION       │  card                                       │
 *   │  item      ●  │   label ............ [ value box       ✎ ]   │
 *   │  item         │   label ............ [ seg | seg | seg ]    │
 *   └───────────────┴─────────────────────────────────────────────┘
 *
 * The field only draws and reports what was tapped (_report(intent, data),
 * overridden by the subclass to call its controller). Subclasses implement
 * _navItems(n, d), _renderPage(ctx, x, y, w, d) and _titleStatus(d).
 * Styles: GS.FIELDS.PANEL.
 */
class HCWPanelField extends HCWBaseField {
    constructor(label = 'Panel') {
        super(label);
        this.className = 'HCWPanelField';
        this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.NONE;

        this.modal = false;
        this.page = null;
        this.nodeId = null;             // id of what the page shows (node, route, file …)
        this.data = null;

        this.titleHeight = 28;
        this.scroll = { nav: 0, content: 0 };
        this._maxScroll = { nav: 0, content: 0 };
        this._drag = null;
        this._dialog = null;
        this._sub = false;
        this.message = '';
        this._messageUntil = 0;

        this.showNav = true;            // false: one page, no nav column

        this.renderProps = { targets: [], zones: {} };
    }

    getExcludedJSONKeys() {
        return [...super.getExcludedJSONKeys(), 'data', '_drag', '_dialog', '_sub'];
    }

    static plural(n, word) {
        return `${n} ${word}${n === 1 ? '' : 's'}`;
    }

    // ── state from the controller ────────────────────────────────────────

    setData(data) {
        this.data = data;
        this.updateFrame();
        return this;
    }

    setPage(page, nodeId = null) {
        const changed = page !== this.page || nodeId !== this.nodeId;
        this.page = page;
        this.nodeId = nodeId;
        if (changed) {
            this.scroll.content = 0;
            this._report('page', { page, nodeId });
        }
        this.updateFrame();
        return this;
    }

    flash(message, ms = 4000) {
        this.message = message || '';
        this._messageUntil = performance.now() + ms;
        this.updateFrame();
        if (message) setTimeout(() => this.updateFrame(), ms + 20);
    }

    /** In-field confirm dialog. Resolves true (yes) or false (no / cancelled). */
    confirm({ title, text = '', yes = 'OK', no = 'Cancel', danger = false }) {
        if (this._dialog) this._dialog.resolve(false);
        return new Promise(resolve => {
            this._dialog = { title, text, yes, no, danger, resolve };
            this.updateFrame();
        });
    }

    /** In-field picker: options [{ label, sub?, value }]. Resolves the value, or null when cancelled. */
    choose({ title, text = '', options = [] }) {
        if (this._dialog) this.cancelDialog();
        return new Promise(resolve => {
            this._dialog = { title, text, options, no: 'Cancel', resolve, cancelValue: null };
            this.updateFrame();
        });
    }

    cancelDialog() {
        if (!this._dialog) return false;
        const d = this._dialog;
        this._dialog = null;
        d.resolve(d.cancelValue === undefined ? false : d.cancelValue);
        this.updateFrame();
        return true;
    }

    /** What was tapped → the controller. */
    _report(intent, data = {}) { }

    // ── interaction ──────────────────────────────────────────────────────

    _zoneAt(x, y) {
        const z = this.renderProps.zones;
        for (const name of ['dialog', 'nav', 'content', 'title']) {
            const r = z[name];
            if (r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return name;
        }
        return null;
    }

    _targetAt(x, y, zone) {
        const list = this.renderProps.targets.filter(t => t.zone === zone && !t.disabled);
        for (let i = list.length - 1; i >= 0; i--) {
            const t = list[i];
            if (x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h) return t;
        }
        return null;
    }

    _interaction(i) {
        if (i.type === 'mousedown') {
            let zone = this._zoneAt(i.mouseX, i.mouseY);
            if (this._dialog) zone = 'dialog';
            const target = zone ? this._targetAt(i.mouseX, i.mouseY, zone) : null;
            this._drag = { y0: i.mouseY, zone, scroll0: this.scroll[zone] || 0, target, moved: false };
            this._lastZone = zone === 'nav' ? 'nav' : 'content';
            this.updateFrame();
        } else if (i.type === 'mousemove') {
            const d = this._drag;
            if (!d) return;
            const dy = i.mouseY - d.y0;
            if (Math.abs(dy) > 6) d.moved = true;
            if (d.moved && (d.zone === 'nav' || d.zone === 'content')) {
                this.scroll[d.zone] = Math.max(0, Math.min(this._maxScroll[d.zone], d.scroll0 - dy));
            }
            this.updateFrame();
        } else if (i.type === 'mouseup') {
            const d = this._drag;
            this._drag = null;
            if (d && !d.moved && d.target) this._activate(d.target);
            this.updateFrame();
        } else if (i.type === 'scroll') {
            const zone = this._lastZone || 'content';
            this.scroll[zone] = Math.max(0, Math.min(this._maxScroll[zone], this.scroll[zone] + i.deltaY * 0.5));
            this.updateFrame();
        }
    }

    _activate(t) {
        if (typeof t.local === 'function') t.local();
        else if (t.intent) this._report(t.intent, t.data || {});
    }

    _pressed(id) {
        const d = this._drag;
        return !!(d && !d.moved && d.target && d.target.id === id);
    }

    // ── drawing primitives ───────────────────────────────────────────────

    _fit(ctx, text, maxWidth) {
        text = String(text ?? '');
        if (maxWidth <= 0) return '';
        if (ctx.measureText(text).width <= maxWidth) return text;
        while (text.length > 1 && ctx.measureText(text + '…').width > maxWidth) text = text.slice(0, -1);
        return text + '…';
    }

    /** Rectangle path — square like every other HCW field (r kept for call compatibility). */
    _rr(ctx, x, y, w, h, r = 0) {
        ctx.beginPath();
        ctx.rect(x, y, w, h);
    }

    _text(ctx, text, x, y, { font = GS.FONTS.LABEL, color = GS.FIELDS.PANEL.VALUE, align = 'left', maxW = 0 } = {}) {
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.fillText(maxW ? this._fit(ctx, text, maxW) : String(text ?? ''), x, y);
    }

    _target(zone, x, y, w, h, opts = {}) {
        const id = opts.id || `${opts.intent || 'local'}|${JSON.stringify(opts.data || {})}|${opts.key || ''}`;
        const t = { zone, x, y, w, h, id, ...opts };
        // only what is visible inside its zone can be hit
        const z = this.renderProps.zones[zone];
        if (z && (y + h < z.y || y > z.y + z.h)) return t;
        this.renderProps.targets.push(t);
        return t;
    }

    /** Flat button, the same as the Effect Engine: active = green bar at the bottom. */
    _button(ctx, zone, x, y, w, h, label, opts = {}) {
        const B = GS.UI.BUTTON;
        const t = this._target(zone, x, y, w, h, opts);
        const pressed = this._pressed(t.id);
        ctx.fillStyle = opts.disabled ? B.BG
            : pressed ? B.PRESSED_BG
                : opts.kind === 'primary' ? B.CREATE_BG
                    : opts.kind === 'danger' ? B.CLOSE_BG
                        : opts.active ? B.ACTIVE_BG : B.BG;
        ctx.fillRect(x, y, w, h);
        if (opts.active && !pressed) {
            ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
            ctx.fillRect(x, y + h - 3, w, 3);
        }
        this._text(ctx, label, x + w / 2, y + h / 2 + 1, {
            font: opts.font || GS.FONTS.SMALL_BOLD, align: 'center', maxW: w - 8,
            color: opts.disabled ? B.TEXT_DISABLED : B.TEXT
        });
        return t;
    }

    /** options: [{ label, value }] as a row of flat buttons (gap 4) — tap reports intent with { ...data, value } */
    _segmented(ctx, zone, x, y, w, h, options, current, intent, data = {}) {
        const gap = 4;
        const bw = (w - gap * (options.length - 1)) / options.length;
        options.forEach((o, k) => {
            this._button(ctx, zone, x + k * (bw + gap), y, bw, h, o.label, {
                intent, data: { ...data, value: o.value }, active: String(o.value) === String(current)
            });
        });
    }

    /** On / off as one flat button (ON = active green), same size everywhere. */
    _switch(ctx, zone, x, y, on, opts) {
        const w = 58, h = 30;
        this._button(ctx, zone, x, y, w, h, on ? 'ON' : 'OFF', { ...opts, active: on });
        return { w, h };
    }

    _dot(ctx, x, y, color, r = 5) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
    }

    /** Small square tag (like the window tags), coloured by state. */
    _pill(ctx, x, y, text, color, align = 'left') {
        ctx.font = GS.FONTS.TINY_BOLD;
        const w = ctx.measureText(text).width + 12, h = 16;
        const px = align === 'right' ? x - w : x;
        ctx.fillStyle = color + '2a';
        ctx.fillRect(px, y - h / 2, w, h);
        this._text(ctx, text, px + w / 2, y + 1, { font: GS.FONTS.TINY_BOLD, color, align: 'center' });
        return w;
    }

    /** Panel (flat, like the Effect Engine panels) + title; returns the body top. */
    _card(ctx, x, y, w, h, title) {
        const C = GS.FIELDS.PANEL;
        ctx.fillStyle = C.CARD_BG;
        ctx.fillRect(x, y, w, h);
        if (title) {
            ctx.fillStyle = C.CARD_HEADER_BG;
            ctx.fillRect(x, y, w, 26);
            this._text(ctx, title, x + 10, y + 14, { font: GS.FONTS.LABEL, color: GS.TEXT.PRIMARY, maxW: w * 0.6 });
            return y + 34;
        }
        return y + 10;
    }

    static get ROW_H() { return 46; }

    /** label on the left, tappable value box on the right (hint is ignored: keep it plain) */
    _valueRow(ctx, zone, x, y, w, label, value, { hint = null, hintColor = null, intent = null, data = {}, mono = true, disabled = false } = {}) {
        const C = GS.FIELDS.PANEL;
        const labelW = Math.min(220, w * 0.42);
        const boxX = x + labelW, boxW = w - labelW, boxH = 34;
        const by = y + (HCWPanelField.ROW_H - boxH) / 2;
        this._text(ctx, label, x, y + HCWPanelField.ROW_H / 2, { font: GS.FONTS.LABEL, color: C.LABEL, maxW: labelW - 10 });

        const t = intent && !disabled ? this._target(zone, boxX, by, boxW, boxH, { intent, data }) : null;
        this._rr(ctx, boxX, by, boxW, boxH, 6);
        ctx.fillStyle = t && this._pressed(t.id) ? C.VALUE_BOX_PRESSED : C.VALUE_BOX_BG;
        ctx.fill();
        ctx.strokeStyle = C.VALUE_BOX_BORDER;
        ctx.lineWidth = 1;
        ctx.stroke();
        this._text(ctx, value, boxX + 12, by + boxH / 2, {
            font: mono ? GS.FIELDS.PANEL.MONO : GS.FONTS.HEADER,
            color: disabled ? GS.TEXT.DISABLED : C.VALUE, maxW: boxW - (t ? 40 : 20)
        });
        if (t) this._text(ctx, '✎', boxX + boxW - 14, by + boxH / 2, { font: GS.FONTS.LABEL, color: C.HINT, align: 'right' });
    }

    /** label on the left, segmented control on the right */
    _segRow(ctx, zone, x, y, w, label, options, current, intent, data = {}, hint = null) {
        const C = GS.FIELDS.PANEL;
        const labelW = Math.min(220, w * 0.42);
        this._text(ctx, label, x, y + HCWPanelField.ROW_H / 2, { font: GS.FONTS.LABEL, color: C.LABEL, maxW: labelW - 10 });
        this._segmented(ctx, zone, x + labelW, y + 6, w - labelW, HCWPanelField.ROW_H - 12, options, current, intent, data);
    }

    _infoRow(ctx, x, y, w, label, value, color = null) {
        const C = GS.FIELDS.PANEL;
        const labelW = Math.min(220, w * 0.42);
        this._text(ctx, label, x, y + 14, { font: GS.FONTS.SMALL_BOLD, color: C.LABEL, maxW: labelW - 10 });
        this._text(ctx, value, x + labelW, y + 14, { font: GS.FONTS.SMALL, color: color || C.VALUE, maxW: w - labelW });
    }

    _wrap(ctx, text, maxW) {
        const lines = [];
        String(text || '').split('\n').forEach(par => {
            let line = '';
            par.split(' ').forEach(word => {
                const test = line ? `${line} ${word}` : word;
                if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = word; } else line = test;
            });
            lines.push(line);
        });
        return lines;
    }

    // ── render ───────────────────────────────────────────────────────────

    render(w) {
        const ctx = HCW.ctx;
        if (!ctx) return;
        const C = GS.FIELDS.PANEL;
        const { x, y, sx, sy } = w;
        this.renderProps.targets = [];
        this.renderProps.zones = {};

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, sx, sy);
        ctx.clip();
        ctx.textBaseline = 'middle';
        ctx.fillStyle = C.BACKGROUND;
        ctx.fillRect(x, y, sx, sy);

        const d = this.data || {};
        this._renderTitle(ctx, x, y, sx, d);

        const bodyY = y + this.titleHeight;
        const bodyH = sy - this.titleHeight;
        if (this.showNav) {
            const navW = Math.round(Math.max(170, Math.min(230, sx * 0.22)));
            this._renderNav(ctx, x, bodyY, navW, bodyH, d);
            ctx.fillStyle = C.DIVIDER;
            ctx.fillRect(x + navW, bodyY, 1, bodyH);
            this._renderContent(ctx, x + navW + 1, bodyY, sx - navW - 1, bodyH, d);
        } else {
            this._renderContent(ctx, x, bodyY, sx, bodyH, d);
        }

        if (this._dialog) this._renderDialog(ctx, x, y, sx, sy);

        ctx.restore();
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
    }

    _renderTitle(ctx, x, y, sx, d) {
        const C = GS.FIELDS.PANEL;
        const h = this.titleHeight;
        this.renderProps.zones.title = { x, y, w: sx, h };
        ctx.fillStyle = C.TITLE_BG;
        ctx.fillRect(x, y, sx, h);
        ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
        ctx.fillRect(x, y + h - 2, sx, 2);
        this._text(ctx, this.getLabel(), x + 8, y + h / 2, { font: GS.FONTS.TITLE, maxW: sx * 0.4 });

        let right = x + sx - 8;
        if (this.modal) {
            this._button(ctx, 'title', x + sx - 80, y + 3, 76, h - 7, '✕ Close', { intent: 'close', kind: 'danger' });
            right = x + sx - 86;
        }
        const msg = this.message && performance.now() < this._messageUntil;
        const { text, color } = msg ? { text: this.message, color: C.MESSAGE } : this._titleStatus(d);
        if (text) this._text(ctx, text, right, y + h / 2, { font: GS.FONTS.SMALL, color: color || GS.PALETTE.TEXT_SECONDARY, align: 'right', maxW: sx * 0.55 });
    }

    /** Right side of the title bar: { text, color } (a flash() message wins). */
    _titleStatus(d) {
        return d.connected === false ? { text: '⚠ server not connected', color: GS.STATUS.OFFLINE } : { text: '' };
    }

    // ── navigation ───────────────────────────────────────────────────────

    /**
     * The nav column. Subclasses fill it in _navItems(n, d) with
     *   n.section(title, { label, intent }?)   small heading (+ button on the right)
     *   n.item(page, id, line1, line2, status?, height?)   tap = setPage(page, id)
     *          status: { text, color } (tag on the right) or { color } (dot)
     *   n.gap(px)
     */
    _renderNav(ctx, x, y, w, h, d) {
        const C = GS.FIELDS.PANEL;
        this.renderProps.zones.nav = { x, y, w, h };
        ctx.fillStyle = C.NAV_BG;
        ctx.fillRect(x, y, w, h);

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();

        const pad = 8;
        const top = y + pad - this.scroll.nav;
        let cy = top;

        const n = {
            section: (title, button = null) => {
                this._text(ctx, title, x + pad + 4, cy + 12, { font: GS.FONTS.TINY_BOLD, color: C.NAV_SECTION });
                if (button) this._button(ctx, 'nav', x + w - pad - 70, cy, 70, 24, button.label, { intent: button.intent, data: button.data, font: GS.FONTS.TINY_BOLD });
                cy += 30;
            },
            item: (page, id, line1, line2, status = null, itemH = 40) => {
                itemH = 40;             // one line, like the page buttons
                const active = this._navActive(page, id);
                const t = this._target('nav', x + pad, cy, w - pad * 2, itemH, {
                    key: `${page}|${id || ''}`, local: () => this.setPage(page, id)
                });
                ctx.fillStyle = this._pressed(t.id) ? C.NAV_ITEM_PRESSED : active ? C.NAV_ITEM_ACTIVE : C.NAV_ITEM_BG;
                ctx.fillRect(x + pad, cy, w - pad * 2, itemH);
                if (active) { ctx.fillStyle = C.NAV_ACCENT; ctx.fillRect(x + pad, cy + 6, 3, itemH - 12); }
                const tx = x + pad + 14, right = x + w - pad - 12;
                const textW = right - tx - (status && status.text ? 44 : 18);
                this._text(ctx, line1, tx, cy + itemH / 2, { font: GS.FONTS.LABEL, maxW: textW });
                if (status) {
                    if (status.text) this._text(ctx, status.text, right, cy + itemH / 2, { font: GS.FONTS.TINY_BOLD, color: status.color, align: 'right' });
                    else this._dot(ctx, right - 4, cy + itemH / 2, status.color);
                }
                cy += itemH + 6;
            },
            gap: (px) => { cy += px; }
        };
        this._navItems(n, d);

        this._maxScroll.nav = Math.max(0, cy - top + pad - h);
        this.scroll.nav = Math.min(this.scroll.nav, this._maxScroll.nav);
        ctx.restore();
    }

    _navItems(n, d) { }

    _navActive(page, id) {
        return this.page === page && (id == null || this.nodeId === id);
    }

    // ── content ──────────────────────────────────────────────────────────

    // ── content pages ────────────────────────────────────────────────────

    _renderContent(ctx, x, y, w, h, d) {
        const zone = { x, y, w, h };
        this.renderProps.zones.content = zone;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();

        const pad = 14;
        const cw = w - pad * 2;
        const cx = x + pad;
        const top = y + pad - this.scroll.content;
        let cy = top;

        if (!this.data) {
            this._text(ctx, 'Loading …', cx, cy + 20, { font: GS.FONTS.LABEL, color: GS.FIELDS.PANEL.HINT });
        } else {
            cy = this._renderPage(ctx, cx, cy, cw, d);
        }

        this._maxScroll.content = Math.max(0, cy - top + pad - h);
        this.scroll.content = Math.min(this.scroll.content, this._maxScroll.content);

        // scrollbar
        if (this._maxScroll.content > 0) {
            const trackH = h - 8;
            const thumbH = Math.max(30, trackH * h / (h + this._maxScroll.content));
            const ty = y + 4 + (trackH - thumbH) * (this.scroll.content / this._maxScroll.content);
            this._rr(ctx, x + w - 6, ty, 3, thumbH, 2);
            ctx.fillStyle = GS.FIELDS.PANEL.SCROLL_THUMB;
            ctx.fill();
        }
        ctx.restore();
    }

    /** Draws the current page from (x, y), content width w; returns the bottom y. */
    _renderPage(ctx, x, y, w, d) {
        return y;
    }

    /** Page heading — just the title (the sub text is not shown: keep it plain). */
    _pageTitle(ctx, x, y, w, title, sub) {
        this._text(ctx, title, x, y + 10, { font: GS.FONTS.HEADER, maxW: w });
        return y + 30;
    }

    // ── dialog ───────────────────────────────────────────────────────────

    _renderDialog(ctx, x, y, sx, sy) {
        const C = GS.FIELDS.PANEL;
        const dlg = this._dialog;
        ctx.fillStyle = C.OVERLAY;
        ctx.fillRect(x, y, sx, sy);

        const w = Math.min(480, sx - 40);
        ctx.font = GS.FONTS.SMALL;
        const lines = dlg.text ? this._wrap(ctx, dlg.text, w - 40) : [];
        const optH = 44, opts = dlg.options || [];
        const textH = lines.length ? lines.length * 18 + 14 : 0;
        const h = 70 + textH + opts.length * (optH + 6) + 60;
        const dx = x + (sx - w) / 2, dy = y + (sy - h) / 2;
        this.renderProps.zones.dialog = { x, y, w: sx, h: sy };

        this._rr(ctx, dx, dy, w, h, 10);
        ctx.fillStyle = C.DIALOG_BG;
        ctx.fill();
        ctx.strokeStyle = C.DIVIDER;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = GS.UI.TITLE_BAR_BG;
        ctx.fillRect(dx, dy, w, 28);
        ctx.fillStyle = dlg.danger ? C.ERROR : GS.PALETTE.ACCENT_GREEN;
        ctx.fillRect(dx, dy + 26, w, 2);
        this._text(ctx, dlg.title, dx + 10, dy + 14, { font: GS.FONTS.TITLE, maxW: w - 20 });
        lines.forEach((l, k) => this._text(ctx, l, dx + 20, dy + 62 + k * 18, { font: GS.FONTS.SMALL, color: C.LABEL }));

        const bw = 130, bh = 36, byy = dy + h - bh - 16;
        const close = (v) => { this._dialog = null; dlg.resolve(v); this.updateFrame(); };
        if (opts.length) {
            let oy = dy + 48 + textH;
            opts.forEach((o, k) => {
                const t = this._target('dialog', dx + 20, oy, w - 40, optH, { key: `dlg-opt-${k}`, local: () => close(o.value) });
                const pressed = this._pressed(t.id);
                ctx.fillStyle = pressed ? GS.UI.BUTTON.PRESSED_BG : o.active ? GS.UI.BUTTON.ACTIVE_BG : GS.UI.BUTTON.BG;
                ctx.fillRect(dx + 20, oy, w - 40, optH);
                if (o.active && !pressed) { ctx.fillStyle = GS.PALETTE.ACCENT_GREEN; ctx.fillRect(dx + 20, oy + optH - 3, w - 40, 3); }
                this._text(ctx, o.label, dx + 34, o.sub ? oy + 15 : oy + optH / 2, { font: GS.FONTS.LABEL, maxW: w - 80 });
                if (o.sub) this._text(ctx, o.sub, dx + 34, oy + 31, { font: GS.FONTS.SMALL, color: C.LABEL, maxW: w - 80 });
                oy += optH + 6;
            });
            this._button(ctx, 'dialog', dx + w - 20 - bw, byy, bw, bh, dlg.no, { key: 'dlg-no', local: () => close(null) });
            return;
        }
        this._button(ctx, 'dialog', dx + w - 20 - bw * 2 - 10, byy, bw, bh, dlg.no, { key: 'dlg-no', local: () => close(false) });
        this._button(ctx, 'dialog', dx + w - 20 - bw, byy, bw, bh, dlg.yes, { key: 'dlg-yes', local: () => close(true), kind: dlg.danger ? 'danger' : 'primary' });
    }
}

globalThis.HCWPanelField = HCWPanelField;
