/*
 * FGMShowFile (FGMShowHandler): the webpage copy of the show file received from
 * the server, plus building the windows and pages of the layout from it.
 */

class FGMShowFile {
    static get PAGE_KEY() { return 'vt-dmx-console.page'; }
    static get LAYOUT_KEY() { return 'vt-dmx-console.layout'; }
    static get LAYOUT_CHECK_MS() { return 300; }

    constructor() {
        this.showFile = ShowDefaults.create();
        this.pageCursor = this._readPageCursor();
        this.HCWClass = null;
        this._layoutSig = null;
        this._defaultSig = null;
        this._layoutTimer = null;
        this._layoutName = this._readLayoutName();
        this._shownLayout = null;

        this.loadShow();
    }

    getShowFile() {
        return this.showFile;
    }

    setShowData(show) {
        const before = JSON.stringify(this.showFile.hcwSettings);
        this.showFile = ShowDefaults.normalise(show);
        if (JSON.stringify(this.showFile.hcwSettings) !== before && this.HCWClass) this.HCWClass.setGrid(this.getHCWSettings());
    }

    getName() {
        return this.showFile.name;
    }

    getDescription() {
        return this.showFile.description;
    }

    getValueTypeSettings() {
        return this.showFile.settings.valueType;
    }

    getHCWSettings() {
        return this.getShowFile().hcwSettings;
    }

    getHCW() {
        return HCWDB.getHCW();
    }

    getHCWClass() {
        return this.HCWClass;
    }

    /* Name of the layout this screen uses, null = the one all screens share. */
    getLayoutName() {
        return this._layoutName !== null && Object.hasOwn(this.showFile.layouts || {}, this._layoutName) ? this._layoutName : null;
    }

    getPages() {
        const name = this.getLayoutName();
        return name === null ? this.showFile.pages.content : this.showFile.layouts[name];
    }

    /* Location ids of the windows in the layouts of other screens. */
    _otherLocations() {
        const layouts = [this._shownLayout === null ? null : this.showFile.pages.content,
            ...Object.entries(this.showFile.layouts || {}).filter(([name]) => name !== this._shownLayout).map(([, pages]) => pages)];
        return layouts.filter(Boolean).flatMap(pages => Object.values(pages).flat()).map(w => w?.contextfield?.address?.locationId).filter(Boolean).map(String);
    }

    /* A new window must not get the id of a control of another screen, or an assignment nobody sees. */
    usedLocationIds() {
        return new Set([...this._otherLocations(), ...Object.keys(this.showFile.memory?.mapping?.controls || {})]);
    }

    usedOnOtherScreen(locationId) {
        return this._otherLocations().includes(String(locationId));
    }

    _setPages(name, pages) {
        if (name === null) this.showFile.pages.content = pages;
        else this.showFile.layouts[name] = pages;
    }

    /* A tab remembers its own layout, a new one takes the last choice made on this computer. */
    _readLayoutName() {
        try {
            const own = sessionStorage.getItem(FGMShowFile.LAYOUT_KEY);
            return (own !== null ? own : localStorage.getItem(FGMShowFile.LAYOUT_KEY)) || null;
        } catch (e) {
            return null;
        }
    }

    setLayoutName(name) {
        this.checkLayout();
        this._layoutName = name || null;
        try {
            sessionStorage.setItem(FGMShowFile.LAYOUT_KEY, name || '');
            localStorage.setItem(FGMShowFile.LAYOUT_KEY, name || '');
        } catch (e) { /* only for this visit then */ }
        this.applyLayout(this.getPages(), true);
    }

    /* Windows changed on another screen: only drawn when this screen uses the same layout. */
    layoutsChanged({ pages = null, layouts = {} }) {
        if (pages) this.showFile.pages.content = pages;
        Object.entries(layouts).forEach(([name, content]) => {
            if (content) this.showFile.layouts[name] = content;
            else delete this.showFile.layouts[name];
        });
        const name = this.getLayoutName();
        if (name !== this._shownLayout) this.applyLayout(this.getPages(), true);
        else if (name === null ? pages : layouts[name]) this.applyLayout(this.getPages(), false);
    }

    /* Name of a page for the user, 0 is the menu page. */
    pageName(page) {
        const n = Number(page);
        return (this.showFile.pageNames || {})[n] || (n === 0 ? 'Menu' : n < 0 ? 'All pages' : `Page ${n}`);
    }

    _readPageCursor() {
        try {
            const v = Number(sessionStorage.getItem(FGMShowFile.PAGE_KEY));
            return Number.isFinite(v) && v >= 0 ? v : 0;
        } catch (e) {
            return 0;
        }
    }

    getPageCursor() {
        return this.pageCursor;
    }

    setPageEmpty() {
        HCWDB.getWindows().forEach(window => window.setHidden(true));
    }

    setPagePresetGroupHighlight(pageNumber) {
        if (pageNumber < 0) return;
        const presetGroup = HCWDB.getContextFieldByLocationId(GLOBAL_CORE.CONTEXT_FIELDS.PAGE_MENU.LOCATION_ID);
        if (!presetGroup) return;
        presetGroup.updateAllPresets({ color: null }, [pageNumber]);
        presetGroup.updatePreset(pageNumber, { color: GLOBAL_STYLES.FIELDS.PRESETS.HIGHLIGHT_COLOR });
    }

    applyPageNames() {
        const menu = HCWDB.getContextFieldByLocationId(GLOBAL_CORE.CONTEXT_FIELDS.PAGE_MENU.LOCATION_ID);
        if (!menu || !Array.isArray(menu.presets)) return;
        menu.presets.forEach(p => {
            const d = p.getData && p.getData();
            if (!d || d._pageChangeTo === undefined) return;
            p.setLabel(this.pageName(d._pageChangeTo));
        });
        if (typeof HCWRender !== 'undefined') HCWRender.updateFrame();
    }

    isModalOpen() {
        return HCWDB.getWindows().some(w => !w.getHiddenStatus() && !FGMShowFile.isPersistentWindow(w));
    }

    setPageCursor(pageNumber = this.pageCursor) {
        this.pageCursor = pageNumber;
        try { sessionStorage.setItem(FGMShowFile.PAGE_KEY, String(pageNumber)); } catch (e) {   }

        this.setPagePresetGroupHighlight(pageNumber);

        if (this.isModalOpen()) {
            HCWDB.getWindows().forEach(window => {
                if (FGMShowFile.isPersistentWindow(window) && !window.getHiddenStatus()) window.setHidden(true);
            });
            return;
        }

        HCWDB.getWindows().forEach(window => {
            const pageId = window.getPageId();
            if (pageId == -3 || pageId == -2 || pageId == -1 || pageId == pageNumber) {
                window.setHidden(false);
            } else if (window.getHiddenStatus() == false) {
                window.setHidden(true);
            }
        });
    }

    static isPersistentWindow(window) {
        if (!window) return false;
        const page = window.getPageId();
        return page !== GLOBAL_CORE.DEFS.PAGES.EMPTY && page !== GLOBAL_CORE.DEFS.PAGES.INPUT_PAGE;
    }

    _persistentWindows() {
        const windows = (typeof HCWDB !== 'undefined' && HCWDB.getWindows) ? HCWDB.getWindows() : [];
        return windows.filter(w => FGMShowFile.isPersistentWindow(w));
    }

    serializeLayout() {
        const pages = {};
        this._persistentWindows().forEach(window => {
            let data = HCWFactory.serialize(window);
            if (typeof data === 'string') {
                try { data = JSON.parse(data); } catch (e) { return; }
            }
            const pageId = window.getPageId();
            (pages[pageId] = pages[pageId] || []).push(data);
        });
        return pages;
    }

    _windowSig(w) {
        const f = w.getContextField ? w.getContextField() : w.contextfield;
        return [
            w.getId(), w.getPageId(), w.x, w.y, w.sx, w.sy, w.minsizex, w.minsizey,
            f ? f.className : null,
            f && !f.panel ? f.label : null,
            f && f.address ? f.address.locationId : null,
            f && f.sheetOptions ? f.sheetOptions : null,
            f && f.sequenceSlot ? f.sequenceSlot : null,
            f && f.viewerOptions ? f.viewerOptions : null,
            f && f.panel ? [f.panel, f.panelOptions || null, f.columnWidths || null] : null,
            f && f.className === 'HCWNetworkField' ? f.page : null,
            f && f.updateRate ? f.updateRate : null
        ];
    }

    layoutSignature() {
        return JSON.stringify(this._persistentWindows().map(w => this._windowSig(w)).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
    }

    _userIsMovingWindows() {
        const p = (typeof HCW !== 'undefined') ? HCW.pointer : null;
        return !!(p && (p.draggingWindow || p.rightResizeWindow || p.multiResizeWindow || p.downResizeWindow));
    }

    checkLayout() {
        if (typeof ConsoleLink === 'undefined' || !ConsoleLink.ready || !ConsoleLink.connected) return;
        if (this._userIsMovingWindows()) return;
        const sig = this.layoutSignature();
        if (sig === this._layoutSig) return;
        this._layoutSig = sig;
        const untouched = sig === this._defaultSig;
        this._defaultSig = null;
        const pages = this.serializeLayout();
        this._setPages(this._shownLayout, pages);
        ConsoleLink.Show.setLayout(pages, this._shownLayout, untouched).catch(e => console.warn('Layout not sent:', e.message));
    }

    /* The server does this one itself, so that Undo brings the window back with what was assigned to it. */
    removeWindow(window) {
        this.checkLayout();
        HCWDB.removeWindowByWindowId(window.getId());
        this._layoutSig = this.layoutSignature();
        this._setPages(this._shownLayout, this.serializeLayout());
        ConsoleLink.Show.removeWindow(window.getId(), this._shownLayout)
            .then(found => { if (!found) this._layoutSig = null; })
            .catch(e => console.warn('Window not deleted:', e.message));
    }

    startLayoutSync() {
        if (this._layoutTimer) return;
        this._layoutTimer = setInterval(() => this.checkLayout(), FGMShowFile.LAYOUT_CHECK_MS);
    }

    applyLayout(pages, full = false) {
        const incoming = [];
        Object.values(pages || {}).forEach(list => { if (Array.isArray(list)) incoming.push(...list); });
        const windows = HCWDB.getWindows();

        if (full) {
            for (let i = windows.length - 1; i >= 0; i--) {
                if (FGMShowFile.isPersistentWindow(windows[i])) windows.splice(i, 1);
            }
            incoming.forEach(data => {
                const w = HCWFactory.reconstruct(data);
                if (w) windows.push(w);
            });
            if (!incoming.length && typeof FGMWindowManager !== 'undefined') {
                FGMWindowManager.buildDefaultSetup(true).forEach(w => windows.push(w));
            }
        } else {
            const byId = new Map(this._persistentWindows().map(w => [w.getId(), w]));
            const seen = new Set();
            incoming.forEach(data => {
                seen.add(data.id);
                const existing = byId.get(data.id);
                const df = data.contextfield || {};
                const field = existing && existing.getContextField();
                if (existing && field && field.className === df.className) {
                    this._updateWindow(existing, data);
                } else {
                    if (existing) windows.splice(windows.indexOf(existing), 1);
                    const w = HCWFactory.reconstruct(data);
                    if (w) windows.push(w);
                }
            });
            byId.forEach((w, id) => {
                if (!seen.has(id)) windows.splice(windows.indexOf(w), 1);
            });
        }

        this._shownLayout = this.getLayoutName();
        this._setPages(this._shownLayout, pages || {});
        HCWDB._syncIndexes();
        this._fillMenus();
        this.applyPageNames();
        this.setPageCursor();
        const sig = this.layoutSignature();
        /* An empty show gets the two menus from here, the server does not have them yet. */
        const built = full && !incoming.length;
        this._layoutSig = built ? null : sig;
        this._defaultSig = built ? sig : null;
        if (typeof FGMMapping !== 'undefined') FGMMapping.refreshAll(true);
        if (typeof FGMFixtureSheet !== 'undefined') FGMFixtureSheet.refreshAll();
        if (typeof HCWRender !== 'undefined') HCWRender.updateFrame();
    }

    /* The tiles of the page and config menu are not saved, they come fresh from their builders. */
    _fillMenus() {
        const M = GLOBAL_CORE.CONTEXT_FIELDS;
        [[M.PAGE_MENU, 'window-page-menu'], [M.SETTINGS_MENU, 'window-config-menu']].forEach(([menu, key]) => {
            const field = HCWDB.getContextFieldByLocationId(menu.LOCATION_ID);
            if (!field || !Array.isArray(field.presets) || field.presets.length) return;
            field.addPresets(...FGMBuildStructs.build(key).getContextField().presets);
        });
    }

    _updateWindow(w, data) {
        ['x', 'y', 'sx', 'sy', 'minsizex', 'minsizey', 'pageId'].forEach(k => { if (data[k] !== undefined) w[k] = data[k]; });
        if (typeof w._init === 'function') w._init();
        const field = w.getContextField();
        const df = data.contextfield || {};
        if (df.label !== undefined && df.label !== field.label) field.label = df.label;
        const loc = df.address ? df.address.locationId : undefined;
        if (loc !== undefined && loc !== field.getLocationId()) field.setLocationId(loc);
        if (df.sheetOptions) field.sheetOptions = df.sheetOptions;
        if (df.sequenceSlot !== undefined) field.sequenceSlot = df.sequenceSlot;
        if (df.viewerOptions) field.viewerOptions = df.viewerOptions;
        if (df.updateRate) field.updateRate = df.updateRate;
        if (df.panel) Object.assign(field, { panel: df.panel, panelOptions: df.panelOptions || null, columnWidths: df.columnWidths || null, _filled: false });
        if (df.className === 'HCWNetworkField' && df.page) field.page = df.page;
    }

    async exportShowToFile(filename = null) {
        const jsonStr = await ConsoleLink.Show.export();
        const defaultName = (this.getName() || 'show').toLowerCase().replace(/\s+/g, '_');
        const name = filename || `${defaultName}_show.json`;

        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return jsonStr;
    }

    async readShowFile(file) {
        let data = null;
        try { data = JSON.parse(await file.text()); } catch (e) { /* no JSON, told below */ }
        if (!data || typeof data !== 'object' || !data.pages) throw new Error(`${file.name} is not a show file`);
        return data;
    }

    loadShow() {
        const grid = this.getHCWSettings();
        this.HCWClass = new HCWSetup('hcw-canvas', '/').setGrid({
            everyPixelX: grid.everyPixelX,
            everyPixelY: grid.everyPixelY,
            crossLineLength: grid.crossLineLength,
            lineColor: grid.lineColor
        });
    }
}
