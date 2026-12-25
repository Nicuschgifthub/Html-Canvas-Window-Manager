/*
 * HCWFaderField: vertical fader field with track, knob and value readout. An
 * executor or grand master also gets a title, a status line and buttons, see
 * setControls().
 */

class HCWFaderField extends HCWBaseField {
    constructor(label = 'Fader 01') {
        super(label);
        this.className = 'HCWFaderField';
        this._insertClassKeyword();

        this.value = 0.0;
        this.displayType = 'byte';

        this.renderProps = {
            colors: {
                background: GS.FIELDS.FADER.BACKGROUND,
                fader: GS.FIELDS.FADER.FADER,
                text: GS.FIELDS.FADER.TEXT
            },
            startX: null,
            startY: null,
            endX: null,
            endY: null,
            sx: null,
            sy: null
        };

        this._isDragging = false;
        this._clickStartY = 0;
        this._initialValue = 0;

        this.controls = null;
        this._held = null;
    }

    getExcludedJSONKeys() {
        return [...super.getExcludedJSONKeys(), 'controls', '_held', 'renderProps'];
    }

    /*
     * { title, status, statusColor, progress, buttons: [{ key, label, color, active,
     * disabled, main, wide }] } or null for a plain fader. When there is no room
     * only the `main` buttons are shown.
     */
    setControls(controls) {
        this.controls = controls || null;
        return this;
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.FADER;
    }

    getDMX() {
        return Math.round(this.value * 255);
    }

    setDMX(val255) {
        return this.setFloat(val255 / 255);
    }

    setFloat(val) {
        const oldVal = this.value;
        this.value = Math.max(0, Math.min(1, val));

        if (oldVal !== this.value) {
            this.emitAction(GLOBAL_TYPES.ACTIONS.FADER_VALUE_UPDATE, {
                value: this.value,
                byte: Math.round(this.value * 255),
                percent: Math.round(this.value * 100)
            });
            this.updateFrame();
        }
        return this;
    }

    setDisplayType(type) {
        if (['value', 'byte', 'percent'].includes(type)) {
            this.displayType = type;
            this.updateFrame();
        }
        return this;
    }

    getFloat() {
        return this.value;
    }

    _getFormattedValue() {
        switch (this.displayType) {
            case 'byte':
                return Math.round(this.value * 255).toString();
            case 'percent':
                return Math.round(this.value * 100) + '%';
            case 'value':
            default:
                return this.value.toFixed(2);
        }
    }

    _interaction(interaction) {
        const trackH = Math.max(1, this.renderProps.trackH || (this.renderProps.sy || 1) - 64);

        if (interaction.type === 'mousedown') {
            const button = this._buttonAt(interaction.mouseX, interaction.mouseY);
            if (button) {
                this._held = button.key;
                if (!button.disabled) this._emitButton(button.key, true);
                this.updateFrame();
                return;
            }
            this._isDragging = true;
            this._clickStartY = interaction.mouseY;
            this._initialValue = this.value;
        }
        else if (interaction.type === 'mousemove' && this._isDragging) {
            const deltaY = this._clickStartY - interaction.mouseY;
            const normalizedDelta = deltaY / trackH;
            this.setFloat(this._initialValue + normalizedDelta);
        }
        else if (interaction.type === 'mouseup' || interaction.type === 'mouseleave') {
            this._isDragging = false;
            if (this._held !== null) {
                const key = this._held;
                this._held = null;
                this._emitButton(key, false);
                this.updateFrame();
            }
        }
        else if (interaction.type === 'scroll') {
            const step = 0.04;
            const direction = interaction.deltaY > 0 ? -1 : 1;
            this.setFloat(this.value + (step * direction));
        }
    }

    /* A held flash key still has to go off. */
    cancelPress() {
        if (this._held === 'title') this._held = null;
        this._interaction({ type: 'mouseup' });
    }

    _emitButton(key, down) {
        this.emitAction(GLOBAL_TYPES.ACTIONS.FADER_BUTTON, { key, down });
    }

    _buttonAt(x, y) {
        return (this.renderProps.buttons || []).find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) || null;
    }

    /* Rows of buttons for this window size, bottom up. */
    _buttonRows(sx, sy) {
        const all = this.controls ? this.controls.buttons : [];
        if (!all.length || sy < 130) return [];
        if (sx >= all.length * 52) return [all];
        const list = sy < 260 ? all.filter(b => b.main) : all;
        const rows = [];
        let row = [];
        list.forEach(b => {
            if (b.wide && row.length) { rows.push(row); row = []; }
            row.push(b);
            if (b.wide || row.length === 2) { rows.push(row); row = []; }
        });
        if (row.length) rows.push(row);
        return rows;
    }

    /* Draws the buttons at the bottom and returns how much height they take. */
    _drawButtons(ctx, { x, y, sx, sy }) {
        const F = GS.FIELDS.FADER;
        const rows = this._buttonRows(sx, sy);
        this.renderProps.buttons = [];
        if (!rows.length) return 0;
        const gap = 4;
        const h = Math.max(26, Math.min(44, sy * 0.1));
        const total = rows.length * (h + gap) + 2;
        ctx.textBaseline = 'middle';
        rows.forEach((row, r) => {
            const w = (sx - 12 - gap * (row.length - 1)) / row.length;
            row.forEach((b, i) => {
                const rect = { x: x + 6 + i * (w + gap), y: y + sy - total + r * (h + gap), w, h };
                ctx.fillStyle = this._held === b.key && !b.disabled ? GS.UI.BUTTON.PRESSED_BG : b.active ? (b.activeColor || GS.UI.BUTTON.ACTIVE_BG) : b.color;
                ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
                ctx.strokeStyle = b.active ? GS.PALETTE.WHITE : F.TRACK_BORDER;
                ctx.lineWidth = 1;
                ctx.strokeRect(rect.x + 0.5, rect.y + 0.5, rect.w - 1, rect.h - 1);
                ctx.fillStyle = b.disabled ? GS.UI.BUTTON.TEXT_DISABLED : GS.UI.BUTTON.TEXT;
                ctx.font = GS.FONTS.SMALL_BOLD;
                ctx.textAlign = 'center';
                const label = b.short && ctx.measureText(b.label).width > rect.w - 4 ? b.short : b.label;
                ctx.fillText(this._fit(ctx, label, rect.w - 4), rect.x + rect.w / 2, rect.y + rect.h / 2 + 1);
                this.renderProps.buttons.push({ ...rect, key: b.key, disabled: !!b.disabled });
            });
        });
        ctx.textBaseline = 'alphabetic';
        return total;
    }

    _drawStatus(ctx, { x, y, sx }) {
        const { status, statusColor, progress } = this.controls;
        const h = 18;
        ctx.fillStyle = GS.FIELDS.FADER.READOUT_BG;
        ctx.fillRect(x + 6, y, sx - 12, h);
        if (progress > 0) {
            ctx.save();
            ctx.globalAlpha = 0.35;
            ctx.fillStyle = statusColor || GS.PALETTE.ACCENT_GREEN;
            ctx.fillRect(x + 6, y, (sx - 12) * Math.min(1, progress), h);
            ctx.restore();
        }
        ctx.fillStyle = statusColor || GS.TEXT.MUTED;
        ctx.font = GS.FONTS.SMALL;
        ctx.fillText(this._fit(ctx, status, sx - 18), x + sx / 2, y + 13);
        this.renderProps.buttons.push({ x, y: y - 24, w: sx, h: h + 24, key: 'title', disabled: false });
    }

    render(contextwindow) {
        const ctx = HCW.ctx;
        if (!ctx) return;

        const { x, y, sx, sy } = contextwindow;
        const colors = this.renderProps.colors;

        this.renderProps.sx = sx;
        this.renderProps.sy = sy;

        ctx.fillStyle = colors.background;
        ctx.fillRect(x, y, sx, sy);

        const bottom = this._drawButtons(ctx, contextwindow);
        const headerH = this.controls ? 46 : 26;
        ctx.fillStyle = colors.text;
        ctx.font = GS.FONTS.TITLE;
        ctx.textAlign = "center";
        const title = this.controls && this.controls.title && !this.labelCustom ? this.controls.title : this.getLabel();
        this._drawTitle(ctx, title, x + sx / 2, y + 18, sx - 8);
        if (this.controls) this._drawStatus(ctx, { x, y: y + 26, sx });

        const trackMarginX = Math.max(12, sx * 0.3);
        const trackW = sx - (trackMarginX * 2);
        const trackY = y + headerH + 10;
        const trackH = Math.max(8, sy - headerH - 45 - bottom);
        this.renderProps.trackH = trackH;

        ctx.fillStyle = GS.FIELDS.FADER.TRACK_BG;
        ctx.fillRect(x + trackMarginX, trackY, trackW, trackH);
        ctx.strokeStyle = GS.FIELDS.FADER.TRACK_BORDER;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + trackMarginX, trackY, trackW, trackH);

        ctx.strokeStyle = GS.FIELDS.FADER.TICK_MARK;
        ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const tickY = trackY + (trackH * (i / 4));
            const tickW = 4;
            ctx.beginPath();
            ctx.moveTo(x + trackMarginX - tickW - 2, tickY);
            ctx.lineTo(x + trackMarginX - 2, tickY);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(x + trackMarginX + trackW + 2, tickY);
            ctx.lineTo(x + trackMarginX + trackW + tickW + 2, tickY);
            ctx.stroke();
        }

        const fillH = this.value * trackH;
        const fillY = trackY + (trackH - fillH);

        if (fillH > 0) {
            const fillGrad = ctx.createLinearGradient(0, fillY + fillH, 0, fillY);
            fillGrad.addColorStop(0, GS.FIELDS.FADER.FILL_BOTTOM);
            fillGrad.addColorStop(1, GS.FIELDS.FADER.FILL_TOP);

            ctx.fillStyle = fillGrad;
            ctx.fillRect(x + trackMarginX + 1, fillY, trackW - 2, fillH);

            ctx.fillStyle = GS.PALETTE.TEXT_PRIMARY;
            ctx.fillRect(x + trackMarginX + 1, fillY, trackW - 2, 2);
        }

        const capW = Math.min(sx - 8, trackW + 16);
        const capH = 22;
        const capX = x + (sx / 2) - (capW / 2);
        const capY = fillY - (capH / 2);

        ctx.fillStyle = GS.FIELDS.FADER.CAP_SHADOW;
        ctx.fillRect(capX + 2, capY + 3, capW, capH);

        const capGrad = ctx.createLinearGradient(0, capY, 0, capY + capH);
        capGrad.addColorStop(0, GS.FIELDS.FADER.CAP_TOP);
        capGrad.addColorStop(0.5, GS.FIELDS.FADER.CAP_MID);
        capGrad.addColorStop(1, GS.FIELDS.FADER.CAP_BOT);

        ctx.fillStyle = capGrad;
        ctx.fillRect(capX, capY, capW, capH);

        ctx.strokeStyle = GS.FIELDS.FADER.CAP_BORDER;
        ctx.lineWidth = 1;
        ctx.strokeRect(capX, capY, capW, capH);

        ctx.fillStyle = GS.FIELDS.FADER.CAP_GRIP;
        ctx.fillRect(capX + 4, capY + (capH / 2) - 1, capW - 8, 2);

        const badgeY = y + sy - 28 - bottom;
        const badgeH = 20;
        const badgeW = sx - 16;
        const badgeX = x + 8;

        ctx.fillStyle = GS.FIELDS.FADER.READOUT_BG;
        ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
        ctx.strokeStyle = GS.PALETTE.ACCENT_GREEN;
        ctx.lineWidth = 1;
        ctx.strokeRect(badgeX, badgeY, badgeW, badgeH);

        ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
        ctx.font = GS.FONTS.MONO_READOUT;
        ctx.textAlign = "center";
        const pct = Math.round(this.value * 100);
        const dmx = Math.round(this.value * 255);
        const text = `${pct}% (${dmx})`;
        ctx.fillText(ctx.measureText(text).width > badgeW - 4 ? `${pct}%` : text, x + (sx / 2), badgeY + (badgeH / 2) + 4);

        ctx.textAlign = "start";
    }
}