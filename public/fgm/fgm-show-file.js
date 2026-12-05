/*
 * FGMShowFile (FGMShowHandler): the webpage copy of the show file received from
 * the server, plus building the windows and pages of the layout from it.
 */

class FGMShowFile {
    static get PAGE_KEY() { return 'vt-dmx-console.page'; }
    static get LAYOUT_CHECK_MS() { return 300; }

    constructor() {
        this.showFile = ShowDefaults.create();
        this.pageCursor = this._readPageCursor();
        this.HCWClass = null;
        this._layoutSig = null;
        this._layoutTimer = null;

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

    getPages() {
        return this.showFile.pages.content;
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
        const names = this.showFile.pageNames || {};
        menu.presets.forEach(p => {
            const d = p.getData && p.getData();
            if (!d || d._pageChangeTo === undefined) return;
            const n = Number(d._pageChangeTo);
            p.setLabel(names[n] || (n === 0 ? 'Menu' : `Page ${n}`));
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
            f ? f.label : null,
            f && f.address ? f.address.locationId : null,
            f && f.sheetOptions ? f.sheetOptions : null,
            f && f.sequenceSlot ? f.sequenceSlot : null,
            f && f.viewerOptions ? f.viewerOptions : null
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
        const pages = this.serializeLayout();
        this.showFile.pages.content = pages;
        ConsoleLink.Show.setLayout(pages).catch(e => console.warn('Layout not sent:', e.message));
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

        this.showFile.pages.content = pages || {};
        HCWDB._syncIndexes();
        this.applyPageNames();
        this.setPageCursor();
        this._layoutSig = full && !incoming.length ? null : this.layoutSignature();
        if (typeof FGMMapping !== 'undefined') FGMMapping.refreshAll(true);
        if (typeof FGMFixtureSheet !== 'undefined') FGMFixtureSheet.refreshAll();
        if (typeof HCWRender !== 'undefined') HCWRender.updateFrame();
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

    async importShowJSON(json) {
        const data = typeof json === 'string' ? JSON.parse(json) : json;
        if (!data || typeof data !== 'object' || !data.pages) throw new Error('Invalid show file structure');
        return ConsoleLink.Show.upload(data);
    }

    importShowFromFile(file) {
        return new Promise((resolve, reject) => {
            if (!file) return reject(new Error('No file provided'));
            const reader = new FileReader();
            reader.onload = (e) => {
                this.importShowJSON(e.target.result).then(resolve, reject);
            };
            reader.onerror = (err) => reject(err);
            reader.readAsText(file);
        });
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
