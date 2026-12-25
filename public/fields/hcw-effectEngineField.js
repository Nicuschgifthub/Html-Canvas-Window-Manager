/*
 * HCWEffectEngineField: the Effect Engine window. Draws fixture selection grid
 * (fixtures with children are split into one tile per child), effect list,
 * parameters and an embedded curve editor and reports touches to
 * FGMEffectEngine.
 */

class HCWEffectEngineField extends HCWBaseField {
    constructor(label = 'Effect Engine') {
        super(label);
        this.className = 'HCWEffectEngineField';
        this._insertClassKeyword();

        this.selectedEffectId = null;
        this.gridMode = 'select';
        this.showChildren = true;
        this.gridScrollX = 0;
        this.gridScrollY = 0;

        this.modal = false;
        this.message = '';
        this._messageUntil = 0;
        this._drag = null;
        this._listScroll = 0;
        this._curve = null;
        this._curveSig = null;

        this.titleHeight = 28;
        this.barHeight = 40;
        this.rowHeight = 32;
        this.childHeader = 16;

        this.renderProps = { zones: {}, buttons: [], tiles: [], rows: [], tracks: null, gridOrigin: null };
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.EFFECT_ENGINE;
    }

    get holdTitleHeight() { return this.titleHeight; }

    getExcludedJSONKeys() {
        return [...super.getExcludedJSONKeys(), 'modal', 'message', '_messageUntil', '_drag', '_listScroll', '_curve', '_curveSig', 'renderProps'];
    }

    static get EFFECT_COLORS() {
        return GS.EFFECTS.COLORS;
    }

    static effectColor(index) {
        return HCWEffectEngineField.EFFECT_COLORS[index % HCWEffectEngineField.EFFECT_COLORS.length];
    }

    flash(message, ms = 3500) {
        this.message = message || '';
        this._messageUntil = performance.now() + ms;
        this.updateFrame();
        if (message) setTimeout(() => this.updateFrame(), ms + 20);
    }

    get curveEditor() {
        if (!this._curve) {
            this._curve = new HCWCurveEditorField('Phaser');
            this._curve.onAction((type, data) => this._report('curve', { type, ...data }));
        }
        return this._curve;
    }

    _report(intent, data = {}) {
        if (typeof FGMEffectEngine !== 'undefined') FGMEffectEngine.handle(this, intent, data);
    }

    _zoneAt(x, y) {
        const z = this.renderProps.zones;
        const inside = (r) => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
        if (inside(z.curve)) return 'curve';
        if (inside(z.grid)) return 'grid';
        if (inside(z.list)) return 'list';
        return 'other';
    }

    _buttonAt(x, y) {
        return this.renderProps.buttons.find(b => !b.disabled && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) || null;
    }

    _tileAt(x, y) {
        return this.renderProps.tiles.find(t => x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h) || null;
    }

    _cellAt(x, y) {
        const { gridOrigin: o, tracks: t } = this.renderProps;
        if (!o || !t) return null;
        return { cx: this._trackAt(t.cols, t.size, x - o.x), cy: this._trackAt(t.rows, t.size, y - o.y) };
    }

    splitsChildren(fixtures = PatchManager.getAllFixtures()) {
        return this.showChildren && fixtures.some(f => f.cells.length > 0);
    }

    /*
     * Column widths and row heights of the grid. Without children all tiles are
     * equal squares. With children a column / row is as big as its fixtures need,
     * children as large as the panel allows but always big enough to tap.
     */
    _tracks(fixtures, positions, bounds, gw, gh, split) {
        const total = (sizes) => sizes.reduce((n, v) => n + v, 0);
        const uniform = (size) => ({
            size,
            cols: Array(bounds.maxX + 1).fill(size),
            rows: Array(bounds.maxY + 1).fill(size)
        });
        if (!split) return uniform(Math.max(38, Math.min(84, Math.floor(Math.min(gw / (bounds.maxX + 2), gh / (bounds.maxY + 2))))));

        let tracks = null;
        for (let unit = 44; unit >= 24; unit -= 2) {
            tracks = uniform(58);
            fixtures.forEach(f => {
                const p = positions[f.fid];
                if (!p || !f.cells.length) return;
                const { cols, rows } = f.cellLayout;
                tracks.cols[p.x] = Math.max(tracks.cols[p.x], Math.ceil(cols * unit) + 10);
                tracks.rows[p.y] = Math.max(tracks.rows[p.y], Math.ceil(rows * unit) + 10 + this.childHeader);
            });
            if (total(tracks.cols) <= gw - 8 && total(tracks.rows) <= gh - 8) break;
        }
        return tracks;
    }

    /* Tile number ↔ pixels along one axis; tiles outside the used ones have the standard size. */
    _trackStart(sizes, size, index) {
        let at = 0;
        for (let i = 0; i < index; i++) at += sizes[i] ?? size;
        return at;
    }

    _trackAt(sizes, size, px) {
        if (px < 0) return Math.floor(px / size);
        let i = 0;
        while (px >= (sizes[i] ?? size)) px -= sizes[i++] ?? size;
        return i;
    }

    _childRects(fixture, tile) {
        const { cols, rows, items } = fixture.cellLayout;
        const areaY = tile.y + this.childHeader;
        const areaW = tile.w - 6, areaH = tile.h - this.childHeader - 3;
        const unit = Math.min(areaW / cols, areaH / rows);
        const left = tile.x + 3 + (areaW - unit * cols) / 2;
        const top = areaY + (areaH - unit * rows) / 2;
        return items.map(i => ({ x: left + i.x * unit + 1, y: top + i.y * unit + 1, w: unit - 2, h: unit - 2 }));
    }

    /* Selection order, running effects and the open effect, looked up per fixture or child. */
    _gridState(effects, selected) {
        const selection = typeof Programmer !== 'undefined' ? Programmer.selection : [];
        const running = new Map();
        effects.forEach((e, i) => {
            if (!e.running) return;
            e.fids.forEach(ref => {
                const target = PatchManager.getTarget(ref);
                if (!target || !EffectsStore.supports(target, e.attribute)) return;
                [ref, FixturePatch.fidOf(ref)].forEach(key => {
                    if (!running.has(key)) running.set(key, HCWEffectEngineField.effectColor(i));
                });
            });
        });
        return {
            selected,
            live: selected && typeof FGMEffectEngine !== 'undefined' ? FGMEffectEngine.live(selected) : selected,
            running,
            order: new Map(selection.map((ref, i) => [ref, i])),
            phase: new Map((selected ? selected.fids : []).map((ref, i) => [ref, i])),
            color: selected ? HCWEffectEngineField.effectColor(effects.indexOf(selected)) : null,
            cycles: selected && typeof FGMEffectEngine !== 'undefined' ? FGMEffectEngine.cyclesOf(selected) : null
        };
    }

    /* One tile: a fixture, a child, or (header) the frame of a fixture around its children. */
    _drawTile(ctx, unit, { x, y, w, h }, state, { alpha = 1, header = false } = {}) {
        const S = GS.FIELDS.EFFECT_ENGINE;
        const { selected, order, phase, color } = state;
        const lookup = (map) => map.get(unit.ref) ?? (unit.parent ? map.get(unit.parent.ref) : undefined);

        const picked = unit.cells.filter(c => order.has(c.ref)).length;
        const orderIndex = lookup(order);
        const isSel = orderIndex !== undefined || (picked > 0 && picked === unit.cells.length);
        const inEffect = unit.cells.filter(c => phase.has(c.ref)).length;
        const phaseIndex = lookup(phase);
        const outlined = phaseIndex !== undefined || inEffect > 0;

        ctx.globalAlpha = alpha;
        ctx.fillStyle = isSel ? S.TILE_SELECTED_BG : S.TILE_BG;
        ctx.fillRect(x, y, w, h);

        const target = phase.has(unit.ref) ? unit : unit.parent;
        if (!header && phaseIndex !== undefined && EffectsStore.supports(target, selected.attribute) && state.cycles !== null && selected.wave !== 'random') {
            const v = EffectCurve.valueAt(state.live, phaseIndex, state.cycles) ?? 0;
            ctx.fillStyle = color;
            ctx.globalAlpha = alpha * 0.35;
            ctx.fillRect(x, y + h * (1 - v), w, h * v);
            ctx.globalAlpha = alpha;
        }

        ctx.lineWidth = outlined ? 2 : 1;
        ctx.strokeStyle = outlined ? color : (isSel || picked ? GS.PALETTE.ACCENT_GREEN : S.TILE_BORDER);
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

        if (header) {
            ctx.textAlign = 'left';
            ctx.font = GS.FONTS.SMALL_BOLD;
            ctx.fillStyle = S.TILE_TEXT;
            ctx.fillText(String(unit.fid), x + 5, y + this.childHeader / 2 + 1);
            const fidW = ctx.measureText(String(unit.fid)).width;
            ctx.font = GS.FONTS.SMALL;
            ctx.fillStyle = picked ? S.SELECT_ORDER : S.TILE_SUB;
            ctx.fillText(this._fit(ctx, picked ? `${picked}/${unit.cells.length} selected` : unit.name, w - fidW - 16), x + 11 + fidW, y + this.childHeader / 2 + 1);
            return;
        }

        const big = !unit.parent && w >= 48;
        ctx.textAlign = 'center';
        ctx.fillStyle = S.TILE_TEXT;
        ctx.font = big ? GS.FONTS.LABEL : GS.FONTS.SMALL_BOLD;
        ctx.fillText(String(unit.parent ? unit.cellIndex : unit.fid), x + w / 2, y + h / 2 - (big ? 6 : 0) + (unit.parent ? 1 : 0));
        if (big) {
            ctx.font = GS.FONTS.SMALL;
            ctx.fillStyle = picked ? S.SELECT_ORDER : S.TILE_SUB;
            ctx.fillText(this._fit(ctx, picked ? `${picked}/${unit.cells.length}` : unit.name, w - 6), x + w / 2, y + h / 2 + 10);
        }

        if (w < 34) return;
        ctx.font = GS.FONTS.SMALL;
        if (orderIndex !== undefined && order.has(unit.ref)) {
            ctx.textAlign = 'left';
            ctx.fillStyle = S.SELECT_ORDER;
            ctx.fillText(String(orderIndex + 1), x + 3, y + 8);
        }
        if (phaseIndex !== undefined) {
            ctx.textAlign = 'right';
            ctx.fillStyle = color;
            ctx.fillText(String(EffectCurve.slotOf(selected, phaseIndex) + 1), x + w - 3, y + 8);
        }
        const run = lookup(state.running);
        if (run) {
            ctx.beginPath();
            ctx.arc(x + 6, y + h - 6, 3, 0, Math.PI * 2);
            ctx.fillStyle = run;
            ctx.fill();
        }
    }

    _interaction(interaction) {
        const { type } = interaction;
        if (type === 'scroll') {
            const z = this._zoneAt(this._lastX ?? 0, this._lastY ?? 0);
            if (z === 'list') this._listScroll = Math.max(0, this._listScroll + interaction.deltaY / 2);
            else if (z === 'grid') {
                this.gridScrollX -= (interaction.deltaX || 0) / 2;
                this.gridScrollY -= interaction.deltaY / 2;
            }
            this.updateFrame();
            return;
        }

        if (interaction.mouseX !== undefined) { this._lastX = interaction.mouseX; this._lastY = interaction.mouseY; }
        const x = interaction.mouseX ?? this._lastX;
        const y = interaction.mouseY ?? this._lastY;

        if (type === 'mousedown') {
            const zone = this._zoneAt(x, y);
            if (zone === 'curve') {
                this._drag = { zone };
                this.curveEditor._interaction(interaction);
                return;
            }
            const btn = this._buttonAt(x, y);
            if (btn) {
                this._drag = { zone: 'button', key: btn.key };
                this.updateFrame();
                return;
            }
            if (zone === 'list') {
                const row = this.renderProps.rows.find(r => y >= r.y && y <= r.y + r.h);
                this._drag = { zone, row, x, y, moved: false };
                return;
            }
            if (zone === 'grid') {
                const tile = this._tileAt(x, y);
                this._drag = { zone, tile, x, y, moved: false, scrollX: this.gridScrollX, scrollY: this.gridScrollY };
            }
            return;
        }

        const d = this._drag;
        if (!d) return;

        if (type === 'mousemove') {
            if (d.zone === 'curve') { this.curveEditor._interaction(interaction); return; }
            if (d.zone === 'grid' || d.zone === 'list') {
                if (!d.moved && Math.abs(x - d.x) < 6 && Math.abs(y - d.y) < 6) return;
                d.moved = true;
                d.toX = x;
                d.toY = y;
                if (d.zone === 'grid' && this.gridMode === 'move' && !d.tile) {
                    this.gridScrollX = Math.min(0, d.scrollX + (x - d.x));
                    this.gridScrollY = Math.min(0, d.scrollY + (y - d.y));
                }
                if (d.zone === 'list') this._listScroll = Math.max(0, this._listScroll - (y - (d.lastY ?? d.y)));
                d.lastY = y;
                this.updateFrame();
            }
            return;
        }

        if (type === 'mouseup') {
            this._drag = null;
            if (d.zone === 'curve') { this.curveEditor._interaction(interaction); return; }

            if (d.zone === 'button') {
                const btn = this._buttonAt(x, y);
                if (btn && btn.key === d.key) this._report('button', { key: btn.key });
                this.updateFrame();
                return;
            }

            if (d.zone === 'list') {
                if (!d.moved && d.row) {
                    if (d.row.toggle && d.x <= d.row.toggle.x + d.row.toggle.w) this._report('effect-toggle', { id: d.row.id });
                    else this._report('effect-select', { id: d.row.id });
                }
                this.updateFrame();
                return;
            }

            if (d.zone === 'grid') {
                if (!d.moved) {
                    if (d.tile) this._report('select-toggle', { fid: d.tile.fid });
                } else if (this.gridMode === 'select') {
                    const x0 = Math.min(d.x, x), x1 = Math.max(d.x, x), y0 = Math.min(d.y, y), y1 = Math.max(d.y, y);
                    const fids = this.renderProps.tiles
                        .filter(t => !t.hasChildren && t.x + t.w >= x0 && t.x <= x1 && t.y + t.h >= y0 && t.y <= y1)
                        .map(t => t.fid);
                    if (fids.length) this._report('select-box', { fids });
                } else if (d.tile) {
                    const from = this._cellAt(d.x, d.y);
                    const to = this._cellAt(x, y);
                    if (from && to) this._report('grid-move', { fid: d.tile.fid, dx: to.cx - from.cx, dy: to.cy - from.cy, cx: to.cx, cy: to.cy });
                }
                this.updateFrame();
            }
        }
    }

    _button(ctx, b) {
        const pressed = this._drag && this._drag.zone === 'button' && this._drag.key === b.key;
        ctx.fillStyle = pressed ? GS.UI.BUTTON.PRESSED_BG : b.active ? (b.activeBg || GS.UI.BUTTON.ACTIVE_BG) : (b.bg || GS.UI.BUTTON.BG);
        ctx.fillRect(b.x, b.y, b.w, b.h);
        if (b.active) {
            ctx.fillStyle = b.accent || GS.PALETTE.ACCENT_GREEN;
            ctx.fillRect(b.x, b.y + b.h - 3, b.w, 3);
        }
        ctx.font = GS.FONTS.SMALL_BOLD;
        ctx.textAlign = 'center';
        ctx.fillStyle = b.disabled ? GS.UI.BUTTON.TEXT_DISABLED : GS.UI.BUTTON.TEXT;
        ctx.fillText(this._fit(ctx, b.label, b.w - 8), b.x + b.w / 2, b.y + b.h / 2 + 1);
        this.renderProps.buttons.push(b);
    }

    _buttonRow(ctx, x, y, w, h, list) {
        const gap = 4;
        const total = list.reduce((n, b) => n + (b.weight || 1), 0);
        const free = w - gap * (list.length - 1);
        let bx = x;
        list.forEach(b => {
            const bw = free * (b.weight || 1) / total;
            this._button(ctx, { ...b, x: bx, y, w: bw, h });
            bx += bw + gap;
        });
    }

    render(w) {
        const ctx = HCW.ctx;
        if (!ctx) return;
        const { x, y, sx, sy } = w;
        this.renderProps.buttons = [];
        this.renderProps.zones = {};

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, sx, sy);
        ctx.clip();
        ctx.textBaseline = 'middle';
        ctx.fillStyle = GS.FIELDS.EFFECT_ENGINE.BACKGROUND;
        ctx.fillRect(x, y, sx, sy);

        const ctl = typeof FGMEffectEngine !== 'undefined' ? FGMEffectEngine : null;
        const effects = typeof Effects !== 'undefined' ? Effects.list() : [];
        const selected = effects.find(e => e.id === this.selectedEffectId) || null;

        this._renderTitle(ctx, x, y, sx);

        const bodyY = y + this.titleHeight;
        const bodyH = sy - this.titleHeight;
        const leftW = Math.max(240, Math.min(sx - 320, Math.round(sx * 0.42)));
        this._renderGridPanel(ctx, x, bodyY, leftW, bodyH, effects, selected);

        ctx.fillStyle = GS.FIELDS.EFFECT_ENGINE.DIVIDER;
        ctx.fillRect(x + leftW, bodyY, 2, bodyH);

        this._renderEffectPanel(ctx, x + leftW + 2, bodyY, sx - leftW - 2, bodyH, effects, selected, ctl);

        ctx.restore();
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
    }

    _renderTitle(ctx, x, y, sx) {
        ctx.fillStyle = GS.FIELDS.EFFECT_ENGINE.TITLE_BG;
        ctx.fillRect(x, y, sx, this.titleHeight);
        ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
        ctx.fillRect(x, y + this.titleHeight - 2, sx, 2);
        ctx.font = GS.FONTS.TITLE;
        ctx.textAlign = 'left';
        ctx.fillStyle = GS.PALETTE.TEXT_PRIMARY;
        ctx.fillText(this._fit(ctx, this.getLabel(), sx * 0.4), x + 8, y + this.titleHeight / 2);

        let right = this.modal ? 86 : 8;
        if (this.modal) this._button(ctx, { key: 'close', label: '✕ Close', x: x + sx - 80, y: y + 3, w: 76, h: this.titleHeight - 7, bg: GS.UI.BUTTON.CLOSE_BG });

        const showMessage = this.message && performance.now() < this._messageUntil;
        const sel = typeof Programmer !== 'undefined' ? Programmer.selection.length : 0;
        const connected = typeof DMXOutput !== 'undefined' && DMXOutput.connected;
        const text = showMessage ? this.message : `${sel} selected  ·  ${connected ? 'server ●' : '⚠ server not connected'}`;
        ctx.font = GS.FONTS.SMALL;
        ctx.textAlign = 'right';
        ctx.fillStyle = showMessage ? GS.FIELDS.EFFECT_ENGINE.MESSAGE : (connected ? GS.PALETTE.TEXT_SECONDARY : GS.FIELDS.EFFECT_ENGINE.OFFLINE);
        ctx.fillText(this._fit(ctx, text, sx * 0.55), x + sx - right, y + this.titleHeight / 2);
    }

    _renderGridPanel(ctx, x, y, w, h, effects, selected) {
        const pad = 6;
        this._buttonRow(ctx, x + pad, y + pad, w - pad * 2, this.barHeight - pad, [
            { key: 'mode-select', label: 'Select', active: this.gridMode === 'select' },
            { key: 'mode-move', label: 'Move', active: this.gridMode === 'move' },
            ...(PatchManager.getAllFixtures().some(f => f.cells.length) ? [{ key: 'children', label: 'Children', active: this.showChildren }] : []),
            { key: 'select-all', label: 'All' },
            { key: 'select-none', label: 'None' },
            { key: 'select-effect', label: 'FX fixtures', disabled: !selected },
            { key: 'arrange', label: 'Arrange ▾' }
        ]);

        const gx = x + pad;
        const gy = y + this.barHeight + pad;
        const gw = w - pad * 2;
        const gh = h - this.barHeight - pad * 2 - 18;
        this.renderProps.zones.grid = { x: gx, y: gy, w: gw, h: gh };
        ctx.fillStyle = GS.FIELDS.EFFECT_ENGINE.PANEL_BG;
        ctx.fillRect(gx, gy, gw, gh);

        this.renderProps.tiles = [];
        if (typeof FixtureGrid === 'undefined' || typeof PatchManager === 'undefined') return;
        const fixtures = PatchManager.getAllFixtures();
        if (!fixtures.length) {
            ctx.font = GS.FONTS.SMALL;
            ctx.textAlign = 'center';
            ctx.fillStyle = GS.FIELDS.EFFECT_ENGINE.FOOTER_TEXT;
            ctx.fillText('No fixtures patched — Menu → Patch', gx + gw / 2, gy + 30);
            return;
        }

        const pos = FixtureGrid.positions();
        const b = FixtureGrid.bounds();
        const split = this.splitsChildren(fixtures);
        const tracks = this._tracks(fixtures, pos, b, gw, gh, split);
        this.renderProps.tracks = tracks;
        const colX = (cx) => this._trackStart(tracks.cols, tracks.size, cx);
        const rowY = (cy) => this._trackStart(tracks.rows, tracks.size, cy);
        const cellRect = (cx, cy) => ({ x: ox + colX(cx), y: oy + rowY(cy), w: tracks.cols[cx] ?? tracks.size, h: tracks.rows[cy] ?? tracks.size });
        this.gridScrollX = Math.max(-colX(b.maxX), Math.min(0, this.gridScrollX));
        this.gridScrollY = Math.max(-rowY(b.maxY), Math.min(0, this.gridScrollY));
        const ox = gx + 4 + this.gridScrollX;
        const oy = gy + 4 + this.gridScrollY;
        this.renderProps.gridOrigin = { x: ox, y: oy };

        ctx.save();
        ctx.beginPath();
        ctx.rect(gx, gy, gw, gh);
        ctx.clip();

        ctx.strokeStyle = GS.FIELDS.EFFECT_ENGINE.BAR_LINE;
        ctx.lineWidth = 1;
        const vCols = this._trackAt(tracks.cols, tracks.size, gw - this.gridScrollX) + 1;
        const vRows = this._trackAt(tracks.rows, tracks.size, gh - this.gridScrollY) + 1;
        for (let cx = 0; cx < vCols; cx++) for (let cy = 0; cy < vRows; cy++) {
            const r = cellRect(cx, cy);
            ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
        }

        const state = this._gridState(effects, selected);
        const d = this._drag;
        const dragging = d && d.zone === 'grid' && d.moved && this.gridMode === 'move' && d.tile;
        let dragSet = null;
        if (dragging) {
            const fid = FixturePatch.fidOf(d.tile.fid);
            const selectedFids = FixturePatch.fidsOf([...state.order.keys()]);
            dragSet = new Set(selectedFids.includes(fid) ? selectedFids : [fid]);
        }

        fixtures.forEach(f => {
            const p = pos[f.fid];
            if (!p) return;
            const r = cellRect(p.x, p.y);
            const home = { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: r.h - 4 };
            const moved = !!dragSet && dragSet.has(f.fid);
            const dx = moved ? d.toX - d.x : 0;
            const dy = moved ? d.toY - d.y : 0;
            if (!moved && (home.x > gx + gw || home.y > gy + gh || home.x + home.w < gx || home.y + home.h < gy)) return;

            const alpha = moved ? 0.75 : 1;
            const children = split ? f.cells : [];
            this._drawTile(ctx, f, { ...home, x: home.x + dx, y: home.y + dy }, state, { alpha, header: children.length > 0 });
            if (children.length) {
                this._childRects(f, home).forEach((c, i) => {
                    this._drawTile(ctx, children[i], { ...c, x: c.x + dx, y: c.y + dy }, state, { alpha });
                    this.renderProps.tiles.push({ fid: children[i].ref, ...c });
                });
            }
            this.renderProps.tiles.push({ fid: f.fid, ...home, hasChildren: children.length > 0 });
        });
        ctx.globalAlpha = 1;

        if (dragging) {
            const c = this._cellAt(d.toX, d.toY);
            if (c && c.cx >= 0 && c.cy >= 0) {
                ctx.strokeStyle = GS.FIELDS.EFFECT_ENGINE.DROP_TARGET;
                ctx.setLineDash([4, 3]);
                const r = cellRect(c.cx, c.cy);
                ctx.strokeRect(r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3);
                ctx.setLineDash([]);
            }
        }
        if (d && d.zone === 'grid' && d.moved && this.gridMode === 'select') {
            ctx.fillStyle = GS.FIELDS.EFFECT_ENGINE.SELECTION_BOX;
            ctx.strokeStyle = GS.PALETTE.ACCENT_GREEN;
            const bx = Math.min(d.x, d.toX), by = Math.min(d.y, d.toY);
            ctx.fillRect(bx, by, Math.abs(d.toX - d.x), Math.abs(d.toY - d.y));
            ctx.strokeRect(bx + 0.5, by + 0.5, Math.abs(d.toX - d.x), Math.abs(d.toY - d.y));
        }
        ctx.restore();

        ctx.font = GS.FONTS.SMALL;
        ctx.textAlign = 'left';
        ctx.fillStyle = GS.FIELDS.EFFECT_ENGINE.FOOTER_TEXT;
        ctx.fillText(this.gridMode === 'select'
            ? (split ? 'Tap a child or a fixture header = select · drag = box select · wheel / Move = scroll' : 'Tap = select · drag = box select')
            : 'Drag a fixture (or the selection) to another cell · drag empty space to scroll',
        x + pad, y + h - 11);
    }

    _renderEffectPanel(ctx, x, y, w, h, effects, selected, ctl) {
        const pad = 6;
        ctx.font = GS.FONTS.LABEL;
        ctx.textAlign = 'left';
        ctx.fillStyle = GS.PALETTE.TEXT_PRIMARY;
        ctx.fillText(`Effects (${effects.filter(e => e.running).length}/${effects.length} running)`, x + pad + 2, y + pad + (this.barHeight - pad) / 2);
        const addW = Math.min(150, w * 0.3);
        this._button(ctx, { key: 'new', label: '+ New effect', x: x + w - pad - addW, y: y + pad, w: addW, h: this.barHeight - pad, bg: GS.UI.BUTTON.CREATE_BG });
        const stopW = Math.min(90, w * 0.18);
        this._button(ctx, { key: 'stop-all', label: 'Stop all', x: x + w - pad * 2 - addW - stopW, y: y + pad, w: stopW, h: this.barHeight - pad, disabled: !effects.some(e => e.running) });

        const listY = y + this.barHeight + pad;
        const listH = Math.max(this.rowHeight * 2, Math.min(effects.length || 2, Math.floor((h * 0.32) / this.rowHeight)) * this.rowHeight);
        this.renderProps.zones.list = { x: x + pad, y: listY, w: w - pad * 2, h: listH };
        ctx.fillStyle = GS.FIELDS.EFFECT_ENGINE.PANEL_BG;
        ctx.fillRect(x + pad, listY, w - pad * 2, listH);
        this.renderProps.rows = [];

        const maxScroll = Math.max(0, effects.length * this.rowHeight - listH);
        this._listScroll = Math.min(this._listScroll, maxScroll);

        ctx.save();
        ctx.beginPath();
        ctx.rect(x + pad, listY, w - pad * 2, listH);
        ctx.clip();
        if (!effects.length) {
            ctx.font = GS.FONTS.SMALL;
            ctx.textAlign = 'center';
            ctx.fillStyle = GS.FIELDS.EFFECT_ENGINE.EMPTY_TEXT;
            ctx.fillText('No effects yet — MAKE + tap an Effects pool slot, or + New effect', x + w / 2, listY + listH / 2);
        }
        effects.forEach((e, i) => {
            const ry = listY + i * this.rowHeight - this._listScroll;
            if (ry + this.rowHeight < listY || ry > listY + listH) return;
            const rx = x + pad, rw = w - pad * 2;
            const color = HCWEffectEngineField.effectColor(i);
            const isSel = selected && e.id === selected.id;
            ctx.fillStyle = isSel ? GS.FIELDS.EFFECT_ENGINE.ROW_SELECTED : (i % 2 ? GS.FIELDS.EFFECT_ENGINE.ROW_ODD : GS.FIELDS.EFFECT_ENGINE.ROW_EVEN);
            ctx.fillRect(rx, ry, rw, this.rowHeight);
            ctx.fillStyle = color;
            ctx.fillRect(rx, ry, 4, this.rowHeight);

            const tw = 46;
            ctx.fillStyle = e.running ? GS.FIELDS.EFFECT_ENGINE.RUN_ON_BG : GS.FIELDS.EFFECT_ENGINE.RUN_OFF_BG;
            ctx.fillRect(rx + 8, ry + 4, tw, this.rowHeight - 8);
            ctx.font = GS.FONTS.SMALL_BOLD;
            ctx.textAlign = 'center';
            ctx.fillStyle = e.running ? GS.FIELDS.EFFECT_ENGINE.RUN_ON_TEXT : GS.FIELDS.EFFECT_ENGINE.RUN_OFF_TEXT;
            ctx.fillText(e.running ? '▶ ON' : 'off', rx + 8 + tw / 2, ry + this.rowHeight / 2 + 1);

            const cols = [
                { text: `${e.preset ? e.preset + '  ' : ''}${e.name}`, w: 0.36, color: GS.FIELDS.EFFECT_ENGINE.ROW_TEXT, font: GS.FONTS.LABEL },
                { text: ctl ? ctl.prettyAttribute(e.attribute) : e.attribute, w: 0.2 },
                { text: ctl ? ctl.waveLabel(e) : e.wave, w: 0.2 },
                { text: `${e.fids.length} fx`, w: 0.12 },
                { text: FixtureGridStore.directionIcon(e.direction), w: 0.12, color: color }
            ];
            let cx = rx + 8 + tw + 8;
            const cw = rw - (cx - rx) - 4;
            ctx.textAlign = 'left';
            cols.forEach(c => {
                ctx.font = c.font || GS.FONTS.SMALL;
                ctx.fillStyle = c.color || GS.FIELDS.EFFECT_ENGINE.ROW_SUB;
                ctx.fillText(this._fit(ctx, c.text, cw * c.w - 6), cx, ry + this.rowHeight / 2 + 1);
                cx += cw * c.w;
            });
            if (isSel) {
                ctx.strokeStyle = color;
                ctx.lineWidth = 1;
                ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, this.rowHeight - 1);
            }
            this.renderProps.rows.push({ id: e.id, y: ry, h: this.rowHeight, toggle: { x: rx + 8, w: tw } });
        });
        ctx.restore();

        let sy = listY + listH + pad;
        const settings = ctl ? ctl.settingsButtons(selected) : [];
        settings.forEach(row => {
            this._buttonRow(ctx, x + pad, sy, w - pad * 2, this.barHeight - pad, row);
            sy += this.barHeight;
        });

        const cy = sy + 2;
        const ch = y + h - cy - pad;
        if (!selected || ch < 120) {
            this.renderProps.zones.curve = null;
            if (!selected && effects.length) {
                ctx.font = GS.FONTS.SMALL;
                ctx.textAlign = 'center';
                ctx.fillStyle = GS.FIELDS.EFFECT_ENGINE.EMPTY_TEXT;
                ctx.fillText('Tap an effect to edit its curve', x + w / 2, cy + Math.max(20, ch / 2));
            }
            return;
        }
        if (ctl) ctl.syncCurve(this, selected);
        const rect = { x: x + pad, y: cy, sx: w - pad * 2, sy: ch };
        this.renderProps.zones.curve = { x: rect.x, y: rect.y, w: rect.sx, h: rect.sy };
        this.curveEditor.render(rect);
    }
}

globalThis.HCWEffectEngineField = HCWEffectEngineField;
