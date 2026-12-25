/*
 * HCWPresetField: grid of preset buttons (tiles with label, colour, progress,
 * flashing / selected state). HCWPreset is a single button.
 */

class HCWPreset {
    constructor(name = "Preset") {
        this.className = 'HCWPreset';

        this.presetId = -1;
        this.name = name;
        this.color = null;
        this.defaultColor = null;
        this.data = null;
        this.progress = null;
        this.art = null;
        this.parentField = null;
        this.flashing = false;
        this.selectionState = 0;
    }

    getId() { return this.presetId; }
    getName() { return this.name; }
    getLabel() { return this.name; }
    getColor() { return this.color; }
    getDefaultColor() { return this.defaultColor; }
    getData() { return this.data; }
    getProgress() { return this.progress; }
    getType() { return GLOBAL_TYPES.CONTEXT_FIELDS.SINGLE_PRESET; }
    getParentField() { return this.parentField; }
    isFlashing() { return this.flashing; }
    getSelectionState() { return this.selectionState; }
    isSelected() { return this.selectionState > 0; }

    setId(presetId) { this.presetId = presetId; return this; }
    setName(name) { this.name = name; return this; }
    setLabel(name) { this.name = name; return this; }
    setColor(color) { this.color = color; return this; }
    setDefaultColor(color) { this.defaultColor = color; return this; }
    setData(data) { this.data = data; return this; }
    setProgress(progress) { this.progress = progress; return this; }
    /* A picture on the tile: { image } = a URL, { dots: [{ x, y }] } = places from 0 to 1 in a square. */
    setArt(art) { this.art = art; return this; }
    setParentField(field) { this.parentField = field; return this; }
    setFlashing(flashing) { this.flashing = flashing; return this; }

    setSelectionState(state) {
        this.selectionState = state;
        return this;
    }

    setSelected(selected) {
        this.selectionState = selected ? 2 : 0;
        return this;
    }

    update(updates = {}) {
        Object.keys(updates).forEach(key => {
            if (this.hasOwnProperty(key)) this[key] = updates[key];
        });
        return this;
    }

    toJSON() {
        const copy = { ...this };
        delete copy.parentField;
        delete copy.art;
        return copy;
    }

    fromJSON(json) {
        const data = typeof json === 'string' ? JSON.parse(json) : json;
        Object.assign(this, data);
        return this;
    }

    forceRerender() {
        if (this.parentField && typeof HCWRender !== 'undefined') {
            HCWRender.updateFrame();
        }
    }
}

class HCWPresetField extends HCWBaseField {
    constructor(label = 'Presets') {
        super(label);
        this.className = 'HCWPresetField';
        this._insertClassKeyword();

        this.presets = [];

        this.scrollY = 0;

        this.itemMinWidth = 80;
        this.itemHeight = 60;
        this.gap = 5;
        this.headerHeight = 30;

        this.renderProps = {
            colors: {
                background: GS.FIELDS.PRESET_GROUP.BACKGROUND,
                headerText: GS.FIELDS.PRESET_GROUP.HEADER_TEXT,
                itemText: GS.FIELDS.PRESET_GROUP.ITEM_TEXT,
                itemDefaultColor: GS.FIELDS.PRESET_GROUP.ITEM_DEFAULT_COLOR,
                itemPressedColor: GS.FIELDS.PRESET_GROUP.ITEM_PRESSED_COLOR
            },
            startX: null,
            startY: null,
            endX: null,
            endY: null,
            sx: null,
            sy: null,
            cols: 1,
            visibleItems: []
        };

        this._dragLastY = null;
        this._pressedIndex = -1;
    }

    toJSON() {
        const copy = super.toJSON();
        /* The page makes the tiles itself, from the assignment or the menu. */
        delete copy.presets;
        return copy;
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.PRESETS;
    }

    getExcludedJSONKeys() {
        return [...super.getExcludedJSONKeys(), '_pressedIndex', '_potentialClick', '_dragLastY', '_clickStartY'];
    }

    fromJSON(json) {
        try {
            const data = typeof json === 'string' ? JSON.parse(json) : json;
            Object.assign(this, data);
            this._pressedIndex = -1;
            this._potentialClick = false;
            this._dragLastY = null;
            if (data.presets) {
                this.presets = data.presets.map(p => new HCWPreset().fromJSON(p).setParentField(this));
            }
            this.updateFrame();
        } catch (e) {
            console.error("Failed to restore field:", e);
        }
        return this;
    }

    getPresetByIndex(index) {
        return this.presets[index];
    }

    addPresets(...nameOrInstances) {
        nameOrInstances.forEach(item => {
            if (item instanceof HCWPreset) {
                this._setupAndAddPreset(item);
            }
        });

        this.updateFrame();
        return this;
    }

    _setupAndAddPreset(preset) {
        preset.setParentField(this);

        if (preset.getId() === -1 || typeof preset.getId() !== 'number') {
            let nextId = 0;
            const existingIds = this.presets.map(p => p.getId()).sort((a, b) => a - b);

            for (let i = 0; i < existingIds.length; i++) {
                if (existingIds[i] !== i) {
                    nextId = i;
                    break;
                }
                nextId = i + 1;
            }

            if (existingIds.length === 0) nextId = 0;

            preset.setId(nextId);
        }

        this.presets.push(preset);
    }

    updatePreset(id, updates = {}) {
        const preset = this.presets.find(p => p.getId() == id);
        if (preset) {
            preset.update(updates);
            this.updateFrame();
        } else {
            console.warn(`HCWPresetField: Preset with id '${id}' not found.`);
        }
        return this;
    }

    updateAllPresets(updates = {}, blacklistIds = []) {
        this.presets.forEach(preset => {
            if (blacklistIds.includes(preset.getId())) return;
            preset.update(updates);
        });
        this.updateFrame();
        return this;
    }

    clearAllPresets() {
        this.presets = [];
    }

    _interaction(interaction) {
        if (interaction.type === 'mousedown') {
            const { mouseX, mouseY } = interaction;
            this._clickStartY = mouseY;
            this._dragLastY = mouseY;

            if (mouseY > this.renderProps.startY + this.headerHeight) {
                this._potentialClick = true;
                const hitItem = this._findHitItem(mouseX, mouseY);
                if (hitItem) {
                    this._pressedIndex = hitItem.index;
                    if (typeof HCWRender !== 'undefined') HCWRender.updateFrame();
                }
            }
        } else if (interaction.type === 'mousemove') {
            const { mouseX, mouseY } = interaction;

            if (this._potentialClick && Math.abs(mouseY - this._clickStartY) > 5) {
                this._potentialClick = false;
                this._pressedIndex = -1;
            }

            if (this._dragLastY !== null && mouseY) {
                const dy = mouseY - this._dragLastY;
                this._dragLastY = mouseY;

                this.scrollY += dy;
                this._clampScroll();
                if (typeof HCWRender !== 'undefined') HCWRender.updateFrame();
            }
        } else if (interaction.type === 'mouseup') {
            if (this._potentialClick && this._pressedIndex !== -1) {
                const preset = this.presets[this._pressedIndex];
                if (preset) {
                    this.emitAction(GLOBAL_TYPES.ACTIONS.PRESET_PRESS, { preset, presetData: preset.data });
                }
            }

            this._dragLastY = null;
            this._potentialClick = false;
            this._pressedIndex = -1;
            if (typeof HCWRender !== 'undefined') HCWRender.updateFrame();
        } else if (interaction.type === 'scroll') {
            this.scrollY -= interaction.deltaY;
            this._clampScroll();
            if (typeof HCWRender !== 'undefined') HCWRender.updateFrame();
        }
    }

    get holdTitleHeight() { return this.headerHeight; }

    holdAction(x, y) {
        /* Store, Delete … wait for a tap: a slow one still counts. */
        if (Pools.armed) return null;
        const hit = y > this.renderProps.startY + this.headerHeight ? this._findHitItem(x, y) : null;
        const preset = hit && this.presets[hit.index];
        const data = preset && preset.getData();
        if (!data || !(data._poolSlot || data._pageChangeTo !== undefined)) return null;
        return () => this.emitAction(GLOBAL_TYPES.ACTIONS.PRESET_HOLD, { preset, presetData: data });
    }

    _findHitItem(x, y) {
        return this.renderProps.visibleItems.find(item =>
            x >= item.x && x <= item.x + item.w &&
            y >= item.y && y <= item.y + item.h
        );
    }

    _clampScroll() {
        const contentHeight = Math.ceil(this.presets.length / this.renderProps.cols) * (this.itemHeight + this.gap);
        const viewHeight = this.renderProps.sy - this.headerHeight;

        if (contentHeight <= viewHeight) {
            this.scrollY = 0;
        } else {
            const minScroll = -(contentHeight - viewHeight + 10);
            this.scrollY = Math.min(0, Math.max(minScroll, this.scrollY));
        }
    }

    static _images = new Map();

    static _image(url) {
        let img = HCWPresetField._images.get(url);
        if (!img) {
            img = new Image();
            img.onload = () => HCWRender.updateFrame();
            img.src = url;
            HCWPresetField._images.set(url, img);
        }
        return img.complete && img.naturalWidth ? img : null;
    }

    static get ART_SIZE() { return 26; }
    static get BLINK_MS() { return 450; }

    _drawArt(ctx, art, x, y) {
        const size = HCWPresetField.ART_SIZE;
        const S = GS.FIELDS.PRESET_GROUP;
        if (art.image) {
            const img = HCWPresetField._image(art.image);
            ctx.fillStyle = S.ART_BG;
            ctx.fillRect(x, y, size, size);
            if (!img) return;
            const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
            const [w, h] = [img.naturalWidth * scale, img.naturalHeight * scale];
            ctx.drawImage(img, x + (size - w) / 2, y + (size - h) / 2, w, h);
            return;
        }
        ctx.fillStyle = S.ART_BG;
        ctx.fillRect(x, y, size, size);
        ctx.strokeStyle = S.ART_LINE;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + size / 2, y); ctx.lineTo(x + size / 2, y + size);
        ctx.moveTo(x, y + size / 2); ctx.lineTo(x + size, y + size / 2);
        ctx.stroke();
        ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
        (art.dots || []).forEach(p => {
            ctx.beginPath();
            ctx.arc(x + 2 + p.x * (size - 4), y + 2 + p.y * (size - 4), 2, 0, Math.PI * 2);
            ctx.fill();
        });
    }

    /* True in the bright half. Redraws at the next change, as long as a blinking tile is on the page. */
    static _blink() {
        const half = HCWPresetField.BLINK_MS;
        const now = Date.now();
        this._blinkTimer ??= setTimeout(() => { this._blinkTimer = null; HCWRender.updateFrame(); }, half - now % half + 5);
        return Math.floor(now / half) % 2 === 0;
    }

    render(contextwindow) {
        const ctx = HCW.ctx;
        if (!ctx) return;

        const { x, y, sx, sy } = contextwindow;

        const availWidth = sx;
        const cols = Math.max(1, Math.floor(availWidth / this.itemMinWidth));
        this.renderProps.cols = cols;
        const itemWidth = (availWidth - ((cols - 1) * this.gap)) / cols;

        this._clampScroll();

        ctx.fillStyle = this.renderProps.colors.background;
        ctx.fillRect(x, y, sx, sy);

        ctx.fillStyle = GS.FIELDS.PRESET_GROUP.HEADER_BG;
        ctx.fillRect(x, y, sx, this.headerHeight);

        ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
        ctx.fillRect(x, y + this.headerHeight - 2, sx, 2);

        ctx.fillStyle = this.renderProps.colors.headerText;
        ctx.font = GS.FONTS.TITLE;
        ctx.textAlign = "center";
        this._drawTitle(ctx, this.getLabel(), x + sx / 2, y + 18, sx - 8);
        ctx.textAlign = "start";

        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y + this.headerHeight, sx, sy - this.headerHeight);
        ctx.clip();

        this.renderProps.visibleItems = [];

        const startY = y + this.headerHeight + this.scrollY;

        this.presets.forEach((preset, index) => {
            const col = index % cols;
            const row = Math.floor(index / cols);

            const px = x + (col * (itemWidth + this.gap));
            const py = startY + (row * (this.itemHeight + this.gap));

            if (py + this.itemHeight >= y && py <= y + sy) {
                const isPressed = (index === this._pressedIndex);
                const isSelected = (preset.getSelectionState && preset.getSelectionState() > 0);

                let tileBg = preset.getColor() || preset.getDefaultColor() || GS.FIELDS.PRESETS.DEFAULT_COLOR;
                if (isPressed) {
                    tileBg = GS.FIELDS.PRESET_GROUP.TILE_PRESSED_BG;
                } else if (isSelected) {
                    tileBg = GS.FIELDS.PRESET_GROUP.TILE_SELECTED_BG;
                }

                let itemText = this.renderProps.colors.itemText;
                if (preset.isFlashing && preset.isFlashing() && HCWPresetField._blink()) {
                    tileBg = GS.FIELDS.PRESET_GROUP.TILE_PULSE;
                    itemText = GS.FIELDS.PRESET_GROUP.TILE_PULSE_TEXT;
                }

                ctx.fillStyle = tileBg;
                ctx.fillRect(px, py, itemWidth, this.itemHeight);

                ctx.strokeStyle = isSelected ? GS.PALETTE.ACCENT_GREEN : GS.FIELDS.PRESET_GROUP.TILE_BORDER;
                ctx.lineWidth = isSelected ? 2 : 1;
                ctx.strokeRect(px + 0.5, py + 0.5, itemWidth - 1, this.itemHeight - 1);

                const presetId = preset.getId ? preset.getId() : (index + 1);
                ctx.fillStyle = GS.FIELDS.PRESET_GROUP.BADGE_BG;
                ctx.fillRect(px, py, 22, 14);
                ctx.fillStyle = GS.PALETTE.TEXT_SECONDARY;
                ctx.font = GS.FONTS.SMALL;
                ctx.textAlign = "center";
                ctx.fillText(presetId.toString(), px + 11, py + 10);

                ctx.fillStyle = itemText;
                ctx.font = GS.FONTS.LABEL;
                ctx.textAlign = "center";

                const name = preset.getName();
                const padding = 6;
                const maxWidth = itemWidth - padding;
                const hasProgress = (preset.getProgress() !== undefined && preset.getProgress() !== null);
                /* Smaller before a word has to be broken. */
                const words = String(name ?? '').split(' ');
                [GS.FONTS.SMALL_BOLD, GS.FONTS.TINY_BOLD].forEach(font => {
                    if (words.some(word => ctx.measureText(word).width > maxWidth)) ctx.font = font;
                });
                const art = preset.art;
                if (art) this._drawArt(ctx, art, px + itemWidth - HCWPresetField.ART_SIZE - 3, py + 3);
                ctx.fillStyle = itemText;
                const lines = this._wrapLabel(ctx, name, maxWidth, art ? 1 : hasProgress ? 2 : 3);
                const lineHeight = 14;

                let baseY = art ? py + this.itemHeight - 10 : py + (this.itemHeight / 2) + 4;
                if (hasProgress) baseY -= 6;

                if (lines.length > 1) {
                    const startTextY = baseY - ((lines.length - 1) * lineHeight / 2);
                    lines.forEach((line, i) => {
                        ctx.fillText(line, px + (itemWidth / 2), startTextY + (i * lineHeight));
                    });
                } else {
                    ctx.fillText(lines[0], px + (itemWidth / 2), baseY);
                }

                if (hasProgress) {
                    const raw = preset.getProgress();
                    const info = typeof raw === 'object' ? raw : { value: raw };
                    const barHeight = 6;
                    const progress = Math.max(0, Math.min(1, Number(info.value) || 0));

                    ctx.fillStyle = GS.FIELDS.PRESET_GROUP.DISABLED_OVERLAY;
                    ctx.fillRect(px, py + this.itemHeight - barHeight, itemWidth, barHeight);

                    ctx.fillStyle = info.color || GS.PALETTE.ACCENT_GREEN;
                    ctx.fillRect(px, py + this.itemHeight - barHeight, itemWidth * progress, barHeight);

                    ctx.fillStyle = info.color || this.renderProps.colors.itemText;
                    ctx.font = GS.FONTS.SMALL;
                    ctx.fillText(this._fit(ctx, info.text !== undefined ? info.text : Math.round(progress * 100) + "%", itemWidth - 4), px + (itemWidth / 2), py + this.itemHeight - barHeight - 4);
                }

                ctx.textAlign = "start";

                this.renderProps.visibleItems.push({
                    index,
                    x: px,
                    y: py,
                    w: itemWidth,
                    h: this.itemHeight
                });
            }
        });
        ctx.restore();
    }
}