/*
 * FGMPanels: the tables for patch, assignments, fixture types and a DMX
 * universe. Each one opens over the whole screen from the menu, or is a normal
 * window that stays open next to the others. A panel class has
 *   view(options) → { title, headers, rows, keys, addLabel, removable }
 *   act({ type: 'cell' | 'add' | 'delete', key, col, options }) → message or nothing
 * The show settings are a settings field instead of a table: schema(), change(), press().
 */

class FGMPanels {
    static get PANELS() {
        return { patch: FGMPatchPanel, assign: FGMAssignPanel, types: FGMLibraryPanel, universe: FGMOutputPanel, show: FGMShowSettingsPanel, inputs: FGMInputsPanel, inputSettings: FGMInputSettingsPanel };
    }

    static get LABELS() {
        return { patch: 'Patch', assign: 'Assignments', types: 'Fixture Types', universe: 'DMX Universe', show: 'Show Settings', inputs: 'Inputs', inputSettings: 'Input Settings' };
    }

    static _messages = {};
    /* The panel that is open over the whole screen: { name, options, field }. */
    static _open = null;
    static _timer = null;

    static init() {
        PatchManager.on(() => this.refresh());
        Mapping.on(() => this.refresh());
        ConsoleLink.on((event, msg) => { if (event === 'full' || (event === 'state' && msg && (msg.show || msg.file || msg.layouts))) this.refresh(); });
        let last = 0;
        DMXOutput.on(() => {
            const now = performance.now();
            if (now - last < 250) return;
            last = now;
            this.fields().filter(f => f.panel === 'universe').forEach(f => this.fill(f));
            if (this._open?.name === 'universe') this._put(this._open.field, this._view('universe', this._open.options));
        });
        setInterval(() => { if (this._isShown('assign')) this.refresh('assign'); }, 1500);
        setInterval(async () => {
            const shown = ['inputs', 'inputSettings'].filter(name => this._isShown(name));
            if (!shown.length) return;
            await FGMInputsPanel.prepare();
            shown.forEach(name => this._refill(name));
            HCWRender.updateFrame();
        }, 250);
    }

    /* Panel windows that can be seen right now. */
    static fields() {
        return HCWDB.getWindows().filter(w => !w.getHiddenStatus()).map(w => w.getContextField()).filter(f => f && f.panel);
    }

    /* Something is open over the whole screen. */
    static get busy() {
        return HCWDB.getWindows().some(w => w.getPageId() === GLOBAL_CORE.DEFS.PAGES.EMPTY);
    }

    static _isShown(name) {
        return this._open?.name === name || this.fields().some(f => f.panel === name);
    }

    static _refill(name = null) {
        const open = this._open;
        if (open && (!name || open.name === name)) {
            if (open.field instanceof HCWSettingsField) this._fillSettings(open.field);
            else this._put(open.field, this._view(open.name, open.options));
        }
        /* A hidden window fills itself when it is drawn again. */
        HCWDB.getWindows().map(w => w.getContextField()).forEach(f => { if (f && f.panel && (!name || f.panel === name)) f._filled = false; });
    }

    static refresh(name = null) {
        clearTimeout(this._timer);
        this._timer = setTimeout(() => {
            this._refill(name);
            HCWRender.updateFrame();
        }, 60);
    }

    static _view(name, options) {
        const view = this.PANELS[name].view(options || {});
        const m = this._messages[name];
        return { ...view, title: m && m.until > Date.now() ? `${view.title}  ·  ${m.text}` : view.title };
    }

    /* The title shows it for a while. An action without a message takes the one before away. */
    static say(name, text) {
        if (!text) { delete this._messages[name]; return; }
        this._messages[name] = { text, until: Date.now() + 6000 };
        setTimeout(() => this.refresh(name), 6100);
    }

    /* Puts the content into a panel window, called while it is drawn. */
    static fill(field) {
        field._filled = true;
        if (!this.PANELS[field.panel]) return;
        if (field instanceof HCWSettingsField) { this._fillSettings(field); return; }
        this._put(field, this._view(field.panel, field.panelOptions));
    }

    static _put(field, view) {
        field.label = view.title;
        field.headers = view.headers;
        field.rows = view.rows;
        field.rowKeys = view.keys;
        field.addRowLabel = view.addLabel || null;
        field.showRemoveButton = !!view.removable;
    }

    /* New values, but the folders stay as open as they are. */
    static _fillSettings(field) {
        const closed = new Map((field.schema?.items || []).filter(i => i.type === 'folder').map(i => [i.id, i.collapsed]));
        const schema = this.PANELS[field.panel].schema();
        schema.items.forEach(i => { if (closed.has(i.id)) i.collapsed = closed.get(i.id); });
        field.schema = schema;
        const m = this._messages[field.panel];
        field.label = `${this.LABELS[field.panel]}${m && m.until > Date.now() ? `  ·  ${m.text}` : ''}`;
    }

    static async _set(name, type, { id, value }) {
        try {
            const panel = this.PANELS[name];
            this.say(name, await (type === GLOBAL_TYPES.ACTIONS.SETTINGS_UPDATES.CHANGE ? panel.change(id, value) : panel.press(id)));
        } catch (e) {
            console.error(`Panel ${name}:`, e);
            this.say(name, `⚠ ${e.message || e}`);
        }
    }

    static async _act(name, action) {
        try {
            this.say(name, await this.PANELS[name].act(action));
        } catch (e) {
            console.error(`Panel ${name}:`, e);
            this.say(name, `⚠ ${e.message || e}`);
        }
    }

    /* A tap in a panel window. */
    static async pressed(field, type, data) {
        const T = GLOBAL_TYPES.ACTIONS.TABLE_UPDATES;
        const kind = { [T.CELL_PRESS]: 'cell', [T.CELL_ADD]: 'add', [T.CELL_DELETE]: 'delete' }[type];
        if (field instanceof HCWSettingsField) await this._set(field.panel, type, data);
        else if (!kind) return;
        else await this._act(field.panel, { type: kind, key: field.rowKeys[data.rowIndex], col: data.colIndex, options: field.panelOptions || {} });
        FGMShowHandler.setPageCursor();
        field._filled = false;
        HCWRender.updateFrame();
    }

    static async _openSettings(name, nested) {
        if (this.PANELS[name].prepare) await this.PANELS[name].prepare();
        const { window, field } = FGMModal.openSettings({ title: this.LABELS[name], schema: { items: [] } });
        field.panel = name;
        while (true) {
            this._fillSettings(field);
            FGMModal.showOnly(window);
            this._open = { name, options: {}, field };
            const action = await FGMModal.nextSettingsAction();
            this._open = null;
            if (action.type === 'close') {
                if (nested) HCWDB.removeWindowByWindowId(window.getId()); else FGMModal.close(window);
                return;
            }
            const A = GLOBAL_TYPES.ACTIONS.SETTINGS_UPDATES;
            await this._set(name, action.type === 'change' ? A.CHANGE : A.PRESS, action);
        }
    }

    /* The panel over the whole screen, until somebody taps next to it. */
    static async open(name, options = {}, { nested = false } = {}) {
        let scroll = 0, widths = null;
        if (this.PANELS[name].schema) return this._openSettings(name, nested);
        while (true) {
            if (this.PANELS[name].prepare) await this.PANELS[name].prepare();
            const view = this._view(name, options);
            const { window, field } = FGMModal.openTable(view);
            field.rowKeys = view.keys;
            field.scrollY = scroll;
            field.columnWidths = widths;
            HCWRender.updateFrame();
            this._open = { name, options, field };
            const action = await FGMModal.nextTableAction();
            this._open = null;
            scroll = field.scrollY;
            widths = field.columnWidths;
            if (action.type === 'close') {
                if (nested) HCWDB.removeWindowByWindowId(window.getId()); else FGMModal.close(window);
                return;
            }
            await this._act(name, { type: action.type, key: field.rowKeys[action.rowIndex], col: action.colIndex, options });
        }
    }
}

globalThis.FGMPanels = FGMPanels;
