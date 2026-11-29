/**
 * HCWFixtureViewerField — a 2D picture of what each fixture does right now.
 *
 * One card per fixture (the selection, or all fixtures):
 *
 *   ┌ 101 SpotOne ───────────────── ● ┐
 *   │        ╭────────╮      ╭──╮      │   beam: colour × dimmer, gobo image (turning),
 *   │       │  ✱ gobo  │     │ ↗│ P/T │   zoom = size, focus / frost = soft edge,
 *   │        ╰────────╯      ╰──╯      │   prism = copies, strobe = flashing, closed = dark
 *   │ Dim 80% · Pan 45° · Tilt -30° …  │   value chips by feature group (yellow = programmer)
 *   └──────────────────────────────────┘
 *
 * The state comes from FGMFixtureViewer (live DMX from the console server).
 * Tap a card to select / deselect the fixture. `viewerOptions` is saved with the window.
 */
class HCWFixtureViewerField extends HCWBaseField {
    constructor(label = 'Fixture Viewer') {
        super(label);
        this.className = 'HCWFixtureViewerField';
        this._insertClassKeyword();

        this.viewerOptions = { show: 'selection' };   // 'selection' (all when nothing is selected) | 'all'
        this.scrollY = 0;
        this.titleHeight = 28;
        this.cardWidth = 230;
        this.cardHeight = 250;
        this.gap = 8;

        this._drag = null;
        this._animating = false;
        this.renderProps = { cards: [], buttons: [], contentHeight: 0 };
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.FIXTURE_VIEWER;
    }

    getExcludedJSONKeys() {
        return [...super.getExcludedJSONKeys(), '_drag', '_animating', 'renderProps', 'scrollY'];
    }

    getViewerOptions() {
        if (!this.viewerOptions) this.viewerOptions = { show: 'selection' };
        return this.viewerOptions;
    }

    setViewerOptions(changes) {
        this.viewerOptions = { ...this.getViewerOptions(), ...changes };
        this.scrollY = 0;
        this.updateFrame();
        return this;
    }

    _report(intent, data = {}) {
        if (typeof FGMFixtureViewer !== 'undefined') FGMFixtureViewer.handle(this, intent, data);
    }

    // ── interaction ──────────────────────────────────────────────────────

    _hit(list, x, y) {
        return list.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) || null;
    }

    _interaction(i) {
        if (i.type === 'mousedown') {
            this._drag = { x: i.mouseX, y: i.mouseY, lastY: i.mouseY, moved: false };
        } else if (i.type === 'mousemove' && this._drag) {
            if (Math.abs(i.mouseY - this._drag.y) > 6 || Math.abs(i.mouseX - this._drag.x) > 6) this._drag.moved = true;
            if (this._drag.moved) {
                this.scrollY = this._clamp(this.scrollY + (i.mouseY - this._drag.lastY));
                this.updateFrame();
            }
            this._drag.lastY = i.mouseY;
        } else if (i.type === 'mouseup' && this._drag) {
            const d = this._drag;
            this._drag = null;
            if (!d.moved) {
                const btn = this._hit(this.renderProps.buttons, d.x, d.y);
                if (btn) this._report('button', { key: btn.key });
                else {
                    const card = this._hit(this.renderProps.cards, d.x, d.y);
                    if (card) this._report('card', { fid: card.fid });
                }
            }
        } else if (i.type === 'scroll') {
            this.scrollY = this._clamp(this.scrollY - i.deltaY);
            this.updateFrame();
        }
    }

    _clamp(v) {
        const view = (this.renderProps.viewHeight || 0);
        return Math.min(0, Math.max(Math.min(0, view - this.renderProps.contentHeight), v));
    }

    // ── drawing ──────────────────────────────────────────────────────────

    _fit(ctx, text, maxWidth) {
        text = String(text ?? '');
        if (maxWidth <= 4) return '';
        if (ctx.measureText(text).width <= maxWidth) return text;
        while (text.length > 1 && ctx.measureText(text + '…').width > maxWidth) text = text.slice(0, -1);
        return text + '…';
    }

    render(w) {
        const ctx = HCW.ctx;
        if (!ctx) return;
        const { x, y, sx, sy } = w;
        const S = GS.FIELDS.FIXTURE_VIEWER;
        const ctl = typeof FGMFixtureViewer !== 'undefined' ? FGMFixtureViewer : null;
        this.renderProps.cards = [];
        this.renderProps.buttons = [];
        this._animating = false;

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, sx, sy);
        ctx.clip();
        ctx.textBaseline = 'middle';
        ctx.fillStyle = S.BACKGROUND;
        ctx.fillRect(x, y, sx, sy);

        // title bar
        const fixtures = ctl ? ctl.fixturesFor(this) : [];
        ctx.fillStyle = S.TITLE_BG;
        ctx.fillRect(x, y, sx, this.titleHeight);
        ctx.fillStyle = GS.UI.TITLE_BAR_LINE;
        ctx.fillRect(x, y + this.titleHeight - 2, sx, 2);
        const showAll = this.getViewerOptions().show === 'all';
        const btn = { key: 'show', label: showAll ? 'All fixtures' : 'Selection', x: x + sx - 104, y: y + 4, w: 100, h: this.titleHeight - 8 };
        ctx.fillStyle = showAll ? GS.UI.BUTTON.BG : GS.UI.BUTTON.ACTIVE_BG;
        ctx.fillRect(btn.x, btn.y, btn.w, btn.h);
        ctx.fillStyle = GS.UI.BUTTON.TEXT;
        ctx.font = GS.FONTS.SMALL_BOLD;
        ctx.textAlign = 'center';
        ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 1);
        this.renderProps.buttons.push(btn);
        ctx.textAlign = 'left';
        ctx.font = GS.FONTS.TITLE;
        ctx.fillStyle = GS.TEXT.PRIMARY;
        const live = typeof DMXOutput !== 'undefined' && DMXOutput.connected && DMXOutput.universes.size > 0;
        ctx.fillText(this._fit(ctx, `${this.getLabel()} · ${fixtures.length} fixture${fixtures.length === 1 ? '' : 's'}${live ? ' · live' : ''}`, sx - 124), x + 8, y + this.titleHeight / 2);

        // cards
        const top = y + this.titleHeight;
        const viewH = sy - this.titleHeight;
        const cols = Math.max(1, Math.floor((sx - this.gap) / (this.cardWidth + this.gap)));
        const cardW = (sx - this.gap * (cols + 1)) / cols;
        const rows = Math.ceil(fixtures.length / cols);
        this.renderProps.viewHeight = viewH;
        this.renderProps.contentHeight = rows * (this.cardHeight + this.gap) + this.gap;
        this.scrollY = this._clamp(this.scrollY);

        ctx.beginPath();
        ctx.rect(x, top, sx, viewH);
        ctx.clip();

        if (!fixtures.length) {
            ctx.font = GS.FONTS.SMALL;
            ctx.textAlign = 'center';
            ctx.fillStyle = S.EMPTY_TEXT;
            ctx.fillText('No fixtures patched — Menu → Patch', x + sx / 2, top + 30);
        }

        const now = performance.now();
        fixtures.forEach((fixture, i) => {
            const cx = x + this.gap + (i % cols) * (cardW + this.gap);
            const cy = top + this.gap + Math.floor(i / cols) * (this.cardHeight + this.gap) + this.scrollY;
            if (cy + this.cardHeight < top || cy > y + sy) return;
            const state = ctl.stateOf(fixture);
            this._drawCard(ctx, state, cx, cy, cardW, this.cardHeight, now);
            this.renderProps.cards.push({ x: cx, y: Math.max(cy, top), w: cardW, h: this.cardHeight, fid: fixture.fid });
        });

        ctx.restore();
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
    }

    _drawCard(ctx, s, x, y, w, h, now) {
        const S = GS.FIELDS.FIXTURE_VIEWER;
        ctx.fillStyle = S.CARD_BG;
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = s.selected ? S.CARD_SELECTED : S.CARD_BORDER;
        ctx.lineWidth = s.selected ? 2 : 1;
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

        // header
        const hh = 22;
        ctx.fillStyle = S.CARD_HEADER;
        ctx.fillRect(x + 1, y + 1, w - 2, hh);
        ctx.font = GS.FONTS.LABEL;
        ctx.textAlign = 'left';
        ctx.fillStyle = s.programmed ? S.CHIP_PROGRAMMED : S.FID;
        ctx.fillText(String(s.fixture.fid), x + 8, y + hh / 2 + 1);
        const fidW = ctx.measureText(String(s.fixture.fid)).width;
        ctx.font = GS.FONTS.SMALL;
        ctx.fillStyle = S.NAME;
        ctx.fillText(this._fit(ctx, s.fixture.name, w - fidW - 60), x + 14 + fidW, y + hh / 2 + 1);
        // shutter badge
        const badge = s.shutter === 'strobe' ? `⚡ ${Math.round(s.strobeHz * 10) / 10} Hz` : s.shutter === 'closed' ? 'closed' : '';
        if (badge) {
            ctx.textAlign = 'right';
            ctx.fillStyle = s.shutter === 'strobe' ? S.BADGE_STROBE : S.BADGE_TEXT;
            ctx.fillText(badge, x + w - 8, y + hh / 2 + 1);
        }

        // beam + position dial
        const stageY = y + hh + 6;
        const stageH = Math.min(130, h - hh - 70);
        const dialR = Math.min(28, stageH * 0.25);
        const beamCx = x + (w - dialR * 2 - 12) / 2;
        const beamCy = stageY + stageH / 2;
        const maxR = Math.min((w - dialR * 2 - 24) / 2, stageH / 2) - 2;
        this._drawBeam(ctx, s, beamCx, beamCy, maxR, now);
        this._drawDial(ctx, s, x + w - dialR - 10, stageY + dialR + 4, dialR);

        // value chips
        this._drawChips(ctx, s.chips, x + 6, stageY + stageH + 8, w - 12, y + h - 6);
    }

    _drawBeam(ctx, s, cx, cy, maxR, now) {
        const S = GS.FIELDS.FIXTURE_VIEWER;
        // stage
        ctx.fillStyle = S.STAGE_BG;
        ctx.beginPath();
        ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = S.BEAM_RING;
        ctx.lineWidth = 1;
        ctx.stroke();

        // shutter: closed → dark, strobe → on / off at its rate
        let on = s.shutter !== 'closed';
        if (s.shutter === 'strobe') {
            this._animating = true;
            const period = 1000 / Math.max(0.5, s.strobeHz);
            on = (now % period) < period * 0.35;
        }
        const level = on ? s.dimmer : 0;
        const r = maxR * (0.35 + 0.6 * s.zoom);

        const drawSpot = (px, py, radius) => {
            if (level <= 0.002) {
                ctx.strokeStyle = S.BEAM_OFF;
                ctx.beginPath();
                ctx.arc(px, py, radius, 0, Math.PI * 2);
                ctx.stroke();
                return;
            }
            ctx.save();
            ctx.globalAlpha = 0.15 + 0.85 * level;
            const g = ctx.createRadialGradient(px, py, radius * (1 - 0.6 * s.soft) * 0.2, px, py, radius);
            g.addColorStop(0, s.color);
            g.addColorStop(Math.max(0.05, 0.85 - 0.6 * s.soft), s.color);
            g.addColorStop(1, s.color + '00');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(px, py, radius, 0, Math.PI * 2);
            ctx.fill();
            // gobos on top, clipped to the beam
            s.gobos.forEach(gobo => this._drawGobo(ctx, gobo, px, py, radius, now));
            ctx.restore();
        };

        if (s.prism) {
            const n = s.prism.facets;
            const pr = r * 0.55;
            for (let i = 0; i < n; i++) {
                const a = (i / n) * Math.PI * 2 - Math.PI / 2;
                drawSpot(cx + Math.cos(a) * pr * 0.75, cy + Math.sin(a) * pr * 0.75, pr);
            }
        } else {
            drawSpot(cx, cy, r);
        }

        // gobo / prism names under the beam
        const names = [...s.gobos.map(g => g.name), s.prism ? s.prism.name : null].filter(Boolean);
        if (names.length) {
            ctx.font = GS.FONTS.TINY_BOLD;
            ctx.textAlign = 'center';
            ctx.fillStyle = S.BADGE_TEXT;
            ctx.fillText(this._fit(ctx, names.join(' · '), maxR * 2.4), cx, cy + maxR - 6);
        }
    }

    _drawGobo(ctx, gobo, cx, cy, r, now) {
        const S = GS.FIELDS.FIXTURE_VIEWER;
        let angle = (gobo.angle || 0) * Math.PI / 180;
        if (gobo.spin) {
            this._animating = true;
            angle += (now / 1000) * gobo.spin * Math.PI / 180;
        }
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        const img = gobo.image ? FGMFixtureViewer.image(gobo.image) : null;
        if (img) {
            // GDTF gobo images: light = open, dark = blocked → multiply darkens the beam
            ctx.globalCompositeOperation = 'multiply';
            ctx.drawImage(img, -r, -r, r * 2, r * 2);
        } else {
            // no image: a generic pattern so a gobo is visibly in
            ctx.fillStyle = S.GOBO_DARK;
            for (let i = 0; i < 6; i++) {
                ctx.rotate(Math.PI / 3);
                ctx.beginPath();
                ctx.moveTo(r * 0.18, -r * 0.08);
                ctx.lineTo(r, -r * 0.3);
                ctx.lineTo(r, r * 0.05);
                ctx.closePath();
                ctx.fill();
            }
        }
        ctx.restore();
    }

    /** Pan = direction of the needle, tilt = how far out it points. */
    _drawDial(ctx, s, cx, cy, r) {
        const S = GS.FIELDS.FIXTURE_VIEWER;
        ctx.fillStyle = S.DIAL_BG;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = S.DIAL_RING;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.font = GS.FONTS.TINY_BOLD;
        ctx.textAlign = 'center';
        if (s.pan === null && s.tilt === null) {
            ctx.fillStyle = S.BADGE_TEXT;
            ctx.fillText('no P/T', cx, cy);
            return;
        }
        const pan = (s.pan || 0) * Math.PI / 180;
        const tRange = s.tiltRange ? Math.max(Math.abs(s.tiltRange[0]), Math.abs(s.tiltRange[1])) || 1 : 1;
        const out = Math.min(1, Math.abs(s.tilt || 0) / tRange);
        const tx = cx + Math.sin(pan) * r * (0.15 + 0.8 * out) * (s.tilt < 0 ? -1 : 1);
        const ty = cy - Math.cos(pan) * r * (0.15 + 0.8 * out) * (s.tilt < 0 ? -1 : 1);
        ctx.strokeStyle = S.DIAL_PAN;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.fillStyle = S.DIAL_TILT;
        ctx.beginPath();
        ctx.arc(tx, ty, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = S.BADGE_TEXT;
        ctx.fillText(`${Math.round(s.pan ?? 0)}° / ${Math.round(s.tilt ?? 0)}°`, cx, cy + r + 9);
    }

    /** "Label value" chips, wrapped into rows until the card ends. */
    _drawChips(ctx, chips, x, y, w, bottom) {
        const S = GS.FIELDS.FIXTURE_VIEWER;
        const rowH = 18;
        let cx = x;
        let cy = y;
        ctx.textAlign = 'left';
        for (const chip of chips) {
            ctx.font = GS.FONTS.TINY_BOLD;
            const lw = ctx.measureText(chip.label).width;
            ctx.font = GS.FONTS.SMALL;
            const value = this._fit(ctx, chip.value, w - lw - 16);
            const vw = ctx.measureText(value).width;
            const cw = lw + vw + 14;
            if (cx + cw > x + w && cx > x) { cx = x; cy += rowH + 3; }
            if (cy + rowH > bottom) {
                ctx.fillStyle = S.CHIP_LABEL;
                ctx.font = GS.FONTS.TINY_BOLD;
                ctx.fillText('…', cx, cy - 10);
                break;
            }
            ctx.fillStyle = S.CHIP_BG;
            ctx.fillRect(cx, cy, cw, rowH);
            ctx.font = GS.FONTS.TINY_BOLD;
            ctx.fillStyle = S.CHIP_LABEL;
            ctx.fillText(chip.label, cx + 5, cy + rowH / 2 + 1);
            ctx.font = GS.FONTS.SMALL;
            ctx.fillStyle = chip.programmed ? S.CHIP_PROGRAMMED : S.CHIP_VALUE;
            ctx.fillText(value, cx + lw + 9, cy + rowH / 2 + 1);
            cx += cw + 4;
        }
    }
}

globalThis.HCWFixtureViewerField = HCWFixtureViewerField;
