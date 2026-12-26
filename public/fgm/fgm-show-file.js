class FGMShowFile {
    static get PAGE_KEY() { return 'vt-dmx-console.page'; }
    static get LAYOUT_KEY() { return 'vt-dmx-console.layout'; }
    static get LAYOUT_CHECK_MS() { return 300; }

    constructor() {
        this.showFile = ShowDefaults.create();
        this.pageCursor = this._readPageCursor();
        this.HCWClass = null;
        this._synced = new Map();
        this._onTheWay = new Set();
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

    getLayoutName() {
        return this._layoutName !== null && Object.hasOwn(this.showFile.layouts || {}, this._layoutName) ? this._layoutName : null;
    }

    getPages() {
        const name = this.getLayoutName();
        return name === null ? this.showFile.pages.content : this.showFile.layouts[name];
    }

    _otherLocations() {
        const layouts = [this._shownLayout === null ? null : this.showFile.pages.content,
            ...Object.entries(this.showFile.layouts || {}).filter(([name]) => name !== this._shownLayout).map(([, pages]) => pages)];
        return layouts.filter(Boolean).flatMap(pages => Object.values(pages).flat()).map(w => w?.contextfield?.address?.locationId).filter(Boolean).map(String);
    }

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
        } catch (e) { }
        this.applyLayout(this.getPages(), true);
    }

    layoutsChanged({ pages = null, layouts = {} }) {
        this.checkLayout();
        if (pages) this.showFile.pages.content = pages;
        Object.entries(layouts).forEach(([name, content]) => {
            if (content) this.showFile.layouts[name] = content;
            else delete this.showFile.layouts[name];
        });
        const name = this.getLayoutName();
        if (name !== this._shownLayout) this.applyLayout(this.getPages(), true);
        else if (name === null ? pages : layouts[name]) this.applyLayout(this.getPages(), false);
    }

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
            f && !f.panel ? [f.label, !!f.labelCustom] : null,
            f && f.address ? f.address.locationId : null,
            f && f.sheetOptions ? f.sheetOptions : null,
            f && f.sequenceSlot ? f.sequenceSlot : null,
            f && f.viewerOptions ? f.viewerOptions : null,
            f && f.panel ? [f.panel, f.panelOptions || null, f.columnWidths || null] : null,
            f && f.className === 'HCWNetworkField' ? f.page : null,
            f && f.updateRate ? f.updateRate : null,
            f && f.className === 'HCW3DViewerField' ? [f.camera, ...FGMShowFile.VIEW_KEYS.map(k => f[k])] : null
        ];
    }

    static get VIEW_KEYS() { return ['haze', 'showNumbers', 'snap', 'turnStep', 'turnEach', 'aimShape', 'aimHigh']; }

    _signatures() {
        return new Map(this._persistentWindows().map(w => [w.getId(), JSON.stringify(this._windowSig(w))]));
    }

    layoutSignature() {
        return JSON.stringify([...this._signatures()].sort((a, b) => a[0] - b[0]));
    }

    static _movedWindow() {
        const p = (typeof HCW !== 'undefined') ? HCW.pointer : null;
        return (p && (p.draggingWindow || p.rightResizeWindow || p.multiResizeWindow || p.downResizeWindow)) || null;
    }

    _ownChanges(now = this._signatures()) {
        const changed = [...now.keys()].filter(id => now.get(id) !== this._synced.get(id));
        return { changed, added: changed.filter(id => !this._synced.has(id)), removed: [...this._synced.keys()].filter(id => !now.has(id)) };
    }

    checkLayout() {
        if (typeof ConsoleLink === 'undefined' || !ConsoleLink.ready || !ConsoleLink.connected) return;
        if (FGMShowFile._movedWindow()) return;
        const now = this._signatures();
        const own = this._ownChanges(now);
        if (!own.changed.length && !own.removed.length) return;
        this._synced = now;
        const untouched = this._defaultSig !== null && this.layoutSignature() === this._defaultSig;
        this._defaultSig = null;
        const pages = this.serializeLayout();
        this._setPages(this._shownLayout, pages);
        const windows = Object.values(pages).flat().filter(w => own.changed.includes(w.id));
        this._send(own, () => ConsoleLink.Show.changeWindows({ windows, added: own.added, removed: own.removed }, this._shownLayout, untouched), 'Windows not saved');
    }

    async _send(own, call, failed) {
        const layout = this._shownLayout;
        this._onTheWay.add(own);
        let corrected = null;
        try {
            corrected = await call();
        } catch (e) {
            FGMMessages.failed(e, failed);
        }
        const known = this._onTheWay.delete(own);
        if (known && corrected && typeof corrected === 'object' && layout === this._shownLayout) this.applyLayout(corrected, false);
    }

    removeWindow(window) {
        const id = window.getId();
        this.checkLayout();
        HCWDB.removeWindowByWindowId(id);
        this._synced.delete(id);
        this._setPages(this._shownLayout, this.serializeLayout());
        this._send({ changed: [], added: [], removed: [id] }, () => ConsoleLink.Show.removeWindow(id, this._shownLayout), 'Window not deleted');
    }

    startLayoutSync() {
        if (this._layoutTimer) return;
        this._layoutTimer = setInterval(() => this.checkLayout(), FGMShowFile.LAYOUT_CHECK_MS);
    }

    applyLayout(pages, full = false) {
        const incoming = [];
        Object.values(pages || {}).forEach(list => { if (Array.isArray(list)) incoming.push(...list); });
        const windows = HCWDB.getWindows();
        const own = full ? [] : [...this._onTheWay, this._ownChanges()];
        const mine = (kind) => new Set(own.flatMap(change => change[kind]));
        const [changed, added, removed] = [mine('changed'), mine('added'), mine('removed')];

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
                if (removed.has(data.id) && !byId.has(data.id)) return;
                seen.add(data.id);
                const existing = byId.get(data.id);
                if (existing && changed.has(data.id)) return;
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
                if (seen.has(id) || added.has(id)) return;
                if (w === FGMShowFile._movedWindow()) HCWTouch._dropWindow();
                windows.splice(windows.indexOf(w), 1);
                this._synced.delete(id);
            });
        }

        this._shownLayout = this.getLayoutName();
        this._setPages(this._shownLayout, own.some(o => o.changed.length || o.removed.length) ? this.serializeLayout() : pages || {});
        HCWDB._syncIndexes();
        this._fillMenus();
        this.applyPageNames();
        this.setPageCursor();
        const built = full && !incoming.length;
        if (full) {
            this._onTheWay.clear();
            this._synced = built ? new Map() : this._signatures();
            this._defaultSig = built ? this.layoutSignature() : null;
        } else this._signatures().forEach((sig, id) => { if (!changed.has(id)) this._synced.set(id, sig); });
        if (typeof FGMMapping !== 'undefined') FGMMapping.refreshAll(true);
        if (typeof FGMFixtureSheet !== 'undefined') FGMFixtureSheet.refreshAll();
        if (typeof HCWRender !== 'undefined') HCWRender.updateFrame();
    }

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
        field.labelCustom = !!df.labelCustom;
        const loc = df.address ? df.address.locationId : undefined;
        if (loc !== undefined && loc !== field.getLocationId()) field.setLocationId(loc);
        if (df.sheetOptions) field.sheetOptions = df.sheetOptions;
        if (df.sequenceSlot !== undefined) field.sequenceSlot = df.sequenceSlot;
        if (df.viewerOptions) field.viewerOptions = df.viewerOptions;
        if (df.updateRate) field.updateRate = df.updateRate;
        if (df.panel) Object.assign(field, { panel: df.panel, panelOptions: df.panelOptions || null, columnWidths: df.columnWidths || null, _filled: false });
        if (df.className === 'HCWNetworkField' && df.page) field.page = df.page;
        if (df.className === 'HCW3DViewerField') FGMShowFile.VIEW_KEYS.filter(k => df[k] !== undefined).forEach(k => { field[k] = df[k]; });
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
        try { data = JSON.parse(await file.text()); } catch (e) { }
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
