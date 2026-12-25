class HCWBaseField {
    constructor(label) {
        this.label = label;
        this.labelCustom = false;
        this.parentWindow = null;
        this.renderProps = {};
        this.actionFunction = null;
        this.className = 'HCWBaseField';

        this.address = {
            keyword: "placeholder",
            childKeyword: null,
            locationId: null
        };
    }

    getKeyword() {
        return this.address.keyword;
    }

    getLocationId() {
        return this.address.locationId;
    }

    getSecondKeyword() {
        return this.address.secondKeyword;
    }

    getLabel() {
        return this.label;
    }

    setLocationId(locationString) {
        this.address.locationId = locationString;
        return this;
    }

    setLabel(label) {
        this.label = label;
        this.updateFrame();
        return this;
    }

    setUserLabel(label) {
        this.labelCustom = true;
        return this.setLabel(label);
    }

    setAutoLabel(label) {
        if (label && !this.labelCustom) this.setLabel(label);
        return this;
    }

    setParentWindow(win) {
        this.parentWindow = win;
        return this;
    }

    getParentWindow() {
        return this.parentWindow;
    }

    setTag(text = null, color = null) {
        this.tag = text ? { text: String(text), color } : null;
        return this;
    }

    getTag() {
        return this.tag || null;
    }

    _fit(ctx, text, maxWidth) {
        text = String(text ?? '');
        if (maxWidth <= 4) return '';
        if (ctx.measureText(text).width <= maxWidth) return text;
        while (text.length > 1 && ctx.measureText(text + '…').width > maxWidth) text = text.slice(0, -1);
        return text + '…';
    }

    _wrapLabel(ctx, name, maxWidth, maxLines) {
        const fits = (text) => ctx.measureText(text).width <= maxWidth;
        const lines = [];
        let line = '';
        String(name ?? '').split(' ').forEach(word => {
            const joined = line ? `${line} ${word}` : word;
            if (fits(joined)) { line = joined; return; }
            if (line) lines.push(line);
            line = word;
            while (!fits(line) && line.length > 1) {
                let n = line.length - 1;
                while (n > 1 && !fits(line.slice(0, n))) n--;
                lines.push(line.slice(0, n));
                line = line.slice(n);
            }
        });
        lines.push(line);
        if (lines.length <= maxLines) return lines;

        const shown = lines.slice(0, maxLines);
        let last = shown[maxLines - 1];
        while (last.length > 1 && !fits(`${last}…`)) last = last.slice(0, -1);
        shown[maxLines - 1] = `${last}…`;
        return shown;
    }

    _drawTitle(ctx, text, cx, y, maxWidth) {
        text = String(text ?? '');
        const fits = (t) => ctx.measureText(t).width <= maxWidth;
        const font = ctx.font;
        const words = text.split(' ').filter(Boolean);
        if (!fits(text)) ctx.font = GS.FONTS.SMALL_BOLD;
        if (fits(text) || words.length < 2) {
            ctx.fillText(this._fit(ctx, text, maxWidth), cx, y);
        } else {
            ctx.font = GS.FONTS.TINY_BOLD;
            let n = 1;
            while (n < words.length - 1 && fits(words.slice(0, n + 1).join(' '))) n++;
            ctx.fillText(this._fit(ctx, words.slice(0, n).join(' '), maxWidth), cx, y - 6);
            ctx.fillText(this._fit(ctx, words.slice(n).join(' '), maxWidth), cx, y + 5);
        }
        ctx.font = font;
    }

    updateFrame() {
        if (typeof HCWRender !== 'undefined') {
            HCWRender.updateFrame();
        }
    }

    getExcludedJSONKeys() {
        return ['parentWindow', 'renderProps', 'tag', 'actionFunction', ...Object.keys(this).filter(k => k.startsWith('_'))];
    }

    getActionFunction() {
        return this.actionFunction;
    }

    onAction(newFunction) {
        this.actionFunction = newFunction;
        return this;
    }

    get canPinch() { return false; }

    get canLook() { return false; }

    get holdTitleHeight() { return 0; }

    holdAction(x, y, rightClick = false) { return null; }

    cancelPress() {
        this._muted = true;
        if (this._report) this._report = () => {};
        try { this._interaction({ type: 'mouseup' }); } finally {
            this._muted = false;
            if (Object.hasOwn(this, '_report')) delete this._report;
        }
    }

    emitAction(type, data = {}) {
        if (this._muted) return;
        if (typeof this.actionFunction !== 'function' && typeof FGMEvents !== 'undefined') {
            this.actionFunction = FGMEvents.onAction;
        }

        if (typeof this.actionFunction === 'function') {
            data.parentWindow = this.parentWindow;
            data.actionType = this.getType();
            data.fieldClass = this;

            this.actionFunction(type, data);
        } else {
            console.warn(`Action ${type} skipped: No handler found locally or in FGMEvents.`);
        }
    }

    toJSON() {
        const copy = { ...this };
        this.getExcludedJSONKeys().forEach(key => delete copy[key]);
        return copy;
    }

    fromJSON(json) {
        try {
            const data = typeof json === 'string' ? JSON.parse(json) : json;
            Object.assign(this, data);
            this.updateFrame();
        } catch (e) {
            console.error("Failed to restore field:", e);
        }
        return this;
    }

    _insertClassKeyword() {
        if (!this.className) return;

        switch (this.className) {
            case "HCWFaderField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.FADER;
                break;
            case "HCWEncoderField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.ENCODER;
                break;
            case "HCWPresetField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.PRESET_GROUP;
                this.address.childKeyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.PRESET;
                break;
            case "HCWNumberField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.NONE;
                break;
            case "HCWKeyboardField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.NONE;
                break;
            case "HCWColorMapField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.COLOR_MAP;
                break;
            case "HCWTableField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.TABLE;
                break;
            case "HCWSearchField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.NONE;
                break;
            case "HCWCustomEncoderField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.C_ENCODER;
                break;
            case "HCWXYPadField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.XY_PAD;
                break;
            case "HCW3DViewerField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.VIEWER_3D;
                break;
            case "HCWFixtureSheetField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.FIXTURE_SHEET;
                break;
            case "HCWSettingsField":
                this.address.keyword = GLOBAL_TYPES.CONSOLE.KEYWORDS.SETTINGS;
                break;
            default:
                break;
        }
    }
}

globalThis.HCWBaseField = HCWBaseField;
