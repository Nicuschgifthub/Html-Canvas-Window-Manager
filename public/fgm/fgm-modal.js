/*
 * FGMModal: helpers for full-screen modal flows (tables, settings menus,
 * keyboards, pickers) built on GlobalInterrupter. Used by the patch, assign,
 * library and other panels.
 */

class FGMModal {
    static get TABLE() { return { ID: 1010, LOCATION_ID: '0.010' }; }
    static get MENU() { return { ID: 1011, LOCATION_ID: '0.011' }; }
    static get SETTINGS() { return { ID: 1012, LOCATION_ID: '0.012' }; }
    static get SETTINGS_WIDTH() { return 1000; }

    static _focusRect() {
        return HCWPositions.getMiddleUserFocusPosition(1) || { x: 100, y: 100, sx: 600, sy: 400 };
    }

    static showOnly(win) {
        FGMShowHandler.setPageEmpty();
        if (win) win.setHidden(false);
        HCWRender.updateFrame();
    }

    static close(win) {
        if (win) HCWDB.removeWindowByWindowId(win.getId());
        FGMShowHandler.setPageCursor();
        HCWRender.updateFrame();
    }

    static openTable({ title, headers, rows, addLabel = null, addColor = null, removable = false, slot = FGMModal.TABLE }) {
        const existing = HCWDB.getWindowById(slot.ID);
        if (existing) HCWDB.removeWindowByWindowId(slot.ID);

        const { x, y, sx, sy } = this._focusRect();
        const field = new HCWTableField(title)
            .setLocationId(slot.LOCATION_ID)
            .setHeaders(headers)
            .setRows(rows)
            .setButtonRemoveRow(removable)
            .setTitleBar(true);

        if (addLabel) {
            field.setButtonAddRowLabel(addLabel);
            if (addColor) field.setButtonAddRowLabelBGColor(addColor);
        }

        const window = new HCWWindow()
            .setTouchZoneColor(GLOBAL_STYLES.FIELDS_GLOBAL.TEMP_TOUCH_ZONE_COLOR)
            .setPosition(x, y)
            .setSize(sx, sy)
            .setContextField(field)
            .setPageId(GLOBAL_CORE.DEFS.PAGES.EMPTY)
            .setId(slot.ID);

        FGMShowHandler.setPageEmpty();
        HCWDB.addWindows([window]);
        HCWRender.updateFrame();
        return { window, field };
    }

    static async nextTableAction() {
        while (true) {
            const { GlobalActionType, resolvedAction } = await GlobalInterrupter.waitForSome(
                GLOBAL_TYPES.ACTIONS.TABLE_UPDATES.CELL_PRESS,
                GLOBAL_TYPES.ACTIONS.TABLE_UPDATES.CELL_ADD,
                GLOBAL_TYPES.ACTIONS.TABLE_UPDATES.CELL_DELETE,
                GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED,
                GLOBAL_TYPES.ACTIONS.BACKGROUND_DRAG,
                GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED
            );

            switch (GlobalActionType) {
                case GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED:
                    continue;
                case GLOBAL_TYPES.ACTIONS.TABLE_UPDATES.CELL_PRESS:
                    return { type: 'cell', rowIndex: resolvedAction.rowIndex, colIndex: resolvedAction.colIndex };
                case GLOBAL_TYPES.ACTIONS.TABLE_UPDATES.CELL_ADD:
                    return { type: 'add' };
                case GLOBAL_TYPES.ACTIONS.TABLE_UPDATES.CELL_DELETE:
                    return { type: 'delete', rowIndex: resolvedAction.rowIndex };
                default:
                    return { type: 'close' };
            }
        }
    }

    static openSettings({ title, schema, slot = FGMModal.SETTINGS }) {
        const existing = HCWDB.getWindowById(slot.ID);
        if (existing) HCWDB.removeWindowByWindowId(slot.ID);

        const { x, y, sx: free, sy } = this._focusRect();
        const sx = Math.min(free, FGMModal.SETTINGS_WIDTH);
        const field = new HCWSettingsField(title)
            .setLocationId(slot.LOCATION_ID)
            .setMaxWindowHeight(sy)
            .setSchema(schema);

        const window = new HCWWindow()
            .setTouchZoneColor(GLOBAL_STYLES.FIELDS_GLOBAL.TEMP_TOUCH_ZONE_COLOR)
            .setPosition(x + (free - sx) / 2, y)
            .setSize(sx, sy)
            .setContextField(field)
            .setPageId(GLOBAL_CORE.DEFS.PAGES.EMPTY)
            .setId(slot.ID);

        FGMShowHandler.setPageEmpty();
        HCWDB.addWindows([window]);
        HCWRender.updateFrame();
        return { window, field };
    }

    static async nextSettingsAction() {
        const A = GLOBAL_TYPES.ACTIONS.SETTINGS_UPDATES;
        while (true) {
            const { GlobalActionType, resolvedAction } = await GlobalInterrupter.waitForSome(
                A.CHANGE,
                A.PRESS,
                GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED,
                GLOBAL_TYPES.ACTIONS.BACKGROUND_DRAG,
                GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED
            );

            switch (GlobalActionType) {
                case GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED:
                    continue;
                case A.CHANGE:
                    return { type: 'change', id: resolvedAction.id, value: resolvedAction.value, item: resolvedAction.item };
                case A.PRESS:
                    return { type: 'press', id: resolvedAction.id, item: resolvedAction.item };
                default:
                    return { type: 'close' };
            }
        }
    }

    /* `ordered`: with `multi`, the chosen ones show their place in the order they were tapped. */
    static async choose({ title, options, multi = false, ordered = false, selected = [], doneLabel = 'Done' }) {
        const { x, y, sx, sy } = this._focusRect();
        const field = new HCWPresetField(title).setLocationId(FGMModal.MENU.LOCATION_ID);
        const chosen = new Set(selected);
        const longest = Math.max(0, ...options.map(o => String(o.label).length));
        field.itemMinWidth = longest > 40 ? 240 : longest > 16 ? 160 : field.itemMinWidth;

        const rebuild = () => {
            field.clearAllPresets();
            const presets = options.map((opt, i) => {
                const place = ordered && chosen.has(opt.value) ? `${[...chosen].indexOf(opt.value) + 1}. ` : '';
                const p = new HCWPreset(place + opt.label)
                    .setDefaultColor(opt.color || GS.FIELDS.PRESETS.DEFAULT_COLOR)
                    .setArt(opt.art || null)
                    .setData({ _modalIndex: i });
                if (multi ? chosen.has(opt.value) : opt.selected) p.setSelected(true);
                return p;
            });
            if (multi) presets.push(new HCWPreset(doneLabel).setDefaultColor(GS.MENU_BUTTONS.CONFIRM).setData({ _modalDone: true }));
            field.addPresets(...presets);
            HCWRender.updateFrame();
        };

        const window = new HCWWindow()
            .setTouchZoneColor(GLOBAL_STYLES.FIELDS_GLOBAL.TEMP_TOUCH_ZONE_COLOR)
            .setPosition(x, y)
            .setSize(sx, sy)
            .setContextField(field)
            .setPageId(GLOBAL_CORE.DEFS.PAGES.EMPTY)
            .setId(FGMModal.MENU.ID);

        FGMShowHandler.setPageEmpty();
        HCWDB.addWindows([window]);
        rebuild();

        let result = null;
        while (true) {
            const { GlobalActionType, resolvedAction } = await GlobalInterrupter.waitForSome(
                GLOBAL_TYPES.ACTIONS.PRESET_PRESS,
                GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED,
                GLOBAL_TYPES.ACTIONS.BACKGROUND_DRAG,
                GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED
            );
            if (GlobalActionType === GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED) continue;
            if (GlobalActionType !== GLOBAL_TYPES.ACTIONS.PRESET_PRESS) break;

            const data = resolvedAction.presetData || {};
            if (data._modalDone) { result = [...chosen]; break; }
            const opt = options[data._modalIndex];
            if (!opt) continue;

            if (!multi) { result = opt.value; break; }
            if (chosen.has(opt.value)) chosen.delete(opt.value); else chosen.add(opt.value);
            rebuild();
        }

        HCWDB.removeWindowByWindowId(window.getId());
        HCWRender.updateFrame();
        return result;
    }

    /*
     * Asks for a text. Numbers get a numpad: with `numeric`, or by themselves when
     * `verify` is one of the number checks. `keys: 'lights'` = 1 Thru 5 + 7.
     */
    static async input({ label, initial = '', verify = null, numeric = !!(verify && verify.numeric), keys = null, secret = false }) {
        const settings = FGMKeyboardInteractionSettings.create()
            .setLabel(label)
            .setInitialValue(String(initial));
        if (verify) settings.setVerify(verify);
        if (numeric || keys) settings.setNumpad(keys || 'number');
        if (secret) settings.setSecret();
        return FGMKeyboardInteraction.openKeyboard(settings);
    }

    /* A check for numbers, inputs with it show the numpad. */
    static _numeric(verify) {
        return Object.assign(verify, { numeric: true });
    }

    static verifyInt(min, max) {
        return FGMModal._numeric((v) => {
            const s = String(v).trim();
            if (!/^\d+$/.test(s)) return { valid: false, infoText: 'Whole number' };
            const n = Number(s);
            if (n < min || n > max) return { valid: false, infoText: `${min} - ${max}` };
            return { valid: true, infoText: '' };
        });
    }

    /* "1 Thru 5 + 7 - 3" → FIDs of patched lights, null when it is not a list. */
    static parseLights(text) {
        const s = String(text).toLowerCase().replace(/thru|through/g, '>').replace(/\s*([>+-])\s*/g, '$1').replace(/[\s,]+/g, '+').replace(/^\+|\+$/g, '');
        if (!/^\d+(>\d+)?([+-]\d+(>\d+)?)*$/.test(s)) return null;
        let out = [];
        s.match(/[+-]?\d+(>\d+)?/g).forEach(part => {
            const [a, b = null] = part.replace(/^[+-]/, '').split('>').map(Number);
            const [low, high] = [Math.min(a, b ?? a), Math.max(a, b ?? a)];
            const fids = PatchManager.getAllFixtures().map(f => f.fid).filter(fid => fid >= low && fid <= high);
            if (part.startsWith('-')) out = out.filter(fid => !fids.includes(fid));
            else out.push(...(b !== null && b < a ? fids.reverse() : fids).filter(fid => !out.includes(fid)));
        });
        return out;
    }

    static verifyLights(max = Infinity) {
        return (v) => {
            const fids = FGMModal.parseLights(v);
            if (!fids) return { valid: false, infoText: 'e.g. 1 Thru 5 + 7' };
            if (!fids.length) return { valid: false, infoText: 'not patched' };
            return fids.length > max ? { valid: false, infoText: 'only one light' } : { valid: true, infoText: `${fids.length} light${fids.length === 1 ? '' : 's'}` };
        };
    }

    static parseAddress(text) {
        const s = String(text).trim();
        const m = /^(?:(\d+)[./])?(\d+)$/.exec(s);
        if (!m) return null;
        const universe = m[1] ? Number(m[1]) : 1;
        const address = Number(m[2]);
        if (universe < 1 || universe > 32768 || address < 1 || address > 512) return null;
        return { universe, address };
    }

    static verifyAddress() {
        return FGMModal._numeric((v) => FGMModal.parseAddress(v)
            ? { valid: true, infoText: '' }
            : { valid: false, infoText: 'Universe.Address e.g. 1.001' });
    }
}

globalThis.FGMModal = FGMModal;
