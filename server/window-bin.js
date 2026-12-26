class WindowBin {
    static _pages(show, layout) {
        if (layout === null) return show.pages.content;
        return Object.hasOwn(show.layouts, layout) ? show.layouts[layout] : null;
    }

    static _windows(pages) {
        return Object.values(pages || {}).filter(Array.isArray).flat();
    }

    static _location(window) {
        const id = window?.contextfield?.address?.locationId;
        return id === undefined || id === null ? null : String(id);
    }

    static _locations(show, layouts = [null, ...Object.keys(show.layouts)]) {
        return new Set(layouts.flatMap(name => WindowBin._windows(WindowBin._pages(show, name))).map(WindowBin._location));
    }

    static take(show, layout, id) {
        const pages = WindowBin._pages(show, layout);
        const page = Object.keys(pages || {}).find(p => Array.isArray(pages[p]) && pages[p].some(w => w.id === id));
        if (page === undefined) return null;
        const data = pages[page].find(w => w.id === id);
        pages[page] = pages[page].filter(w => w !== data);
        if (!pages[page].length) delete pages[page];

        const location = WindowBin._location(data);
        const bin = { layout, page, data, assignment: null, value: null, shared: WindowBin._locations(show).has(location) };
        if (location !== null && !bin.shared) {
            bin.assignment = Mapping.get(location);
            bin.value = Mapping.controlValues()[location] || null;
            Mapping.remove(location);
        }
        return bin;
    }

    static put(show, bin) {
        const pages = WindowBin._pages(show, bin.layout);
        if (!pages) return null;
        const IDS = GLOBAL_CORE.DEFS.ALL_IDS;
        const data = JSON.parse(JSON.stringify(bin.data));

        if (WindowBin._find(pages, data.id)) {
            if (data.id < IDS.START_UNRESERVED_WINDOW_IDS) return null;
            data.id = WindowBin._freeId(pages);
        }
        const old = WindowBin._location(data);
        const used = bin.shared ? WindowBin._locations(show, [bin.layout]) : WindowBin._locations(show);
        const location = old !== null && used.has(old) ? WindowBin._freeLocation(show) : old;
        if (location !== old) data.contextfield.address.locationId = location;

        pages[bin.page] = [...(Array.isArray(pages[bin.page]) ? pages[bin.page] : []), data];
        if (bin.value) Mapping.controlValues()[location] = bin.value;
        if (bin.assignment) Mapping.set(location, bin.assignment);
        return data;
    }

    static _find(pages, id) {
        const page = Object.keys(pages).find(p => Array.isArray(pages[p]) && pages[p].some(w => w.id === id));
        return page === undefined ? null : { page, index: pages[page].findIndex(w => w.id === id) };
    }

    static _pull(pages, id) {
        const there = WindowBin._find(pages, id);
        if (!there) return;
        pages[there.page].splice(there.index, 1);
        if (!pages[there.page].length) delete pages[there.page];
    }

    static change(show, layout, { windows = [], added = [], removed = [] }) {
        const pages = WindowBin._pages(show, layout);
        if (!pages) throw new Error(`There is no layout "${layout}"`);
        if (windows.some(w => !Number.isInteger(w?.id) || !Number.isInteger(w.pageId) || w.pageId < -1)) throw new Error('This is not a window');
        const FIRST = GLOBAL_CORE.DEFS.ALL_IDS.START_UNRESERVED_WINDOW_IDS;
        let same = true;
        removed.forEach(id => WindowBin._pull(pages, id));
        windows.forEach(window => {
            const isNew = added.includes(window.id) && window.id >= FIRST;
            const there = WindowBin._find(pages, window.id);
            if (!there && !added.includes(window.id)) { same = false; return; }
            if (isNew) {
                const location = WindowBin._location(window);
                const moved = {
                    id: there ? WindowBin._freeId(pages) : window.id,
                    location: location !== null && WindowBin._locations(show).has(location) ? WindowBin._freeLocation(show) : location
                };
                if (moved.id !== window.id || moved.location !== location) same = false;
                window.id = moved.id;
                if (location !== null) window.contextfield.address.locationId = moved.location;
            } else if (there && there.page === String(window.pageId)) {
                pages[there.page][there.index] = window;
                return;
            } else WindowBin._pull(pages, window.id);
            (pages[window.pageId] = pages[window.pageId] || []).push(window);
        });
        return same ? null : pages;
    }

    static swapSequences(show, from, to) {
        let changed = false;
        [null, ...Object.keys(show.layouts)].flatMap(name => WindowBin._windows(WindowBin._pages(show, name))).forEach(({ contextfield: field }) => {
            if (!field || (field.sequenceSlot !== from && field.sequenceSlot !== to)) return;
            field.sequenceSlot = field.sequenceSlot === from ? to : from;
            changed = true;
        });
        return changed;
    }

    static _freeId(pages) {
        const ids = new Set(WindowBin._windows(pages).map(w => w.id));
        let id = GLOBAL_CORE.DEFS.ALL_IDS.START_UNRESERVED_WINDOW_IDS;
        while (ids.has(id)) id++;
        return id;
    }

    static _freeLocation(show) {
        const used = new Set([...WindowBin._locations(show), ...Object.keys(show.memory.mapping?.controls || {})]);
        let { MAJOR: major, MINOR: minor } = GLOBAL_CORE.DEFS.ALL_IDS.START_UNRESERVED_LOCATION_IDS;
        const text = () => `${major}.${String(minor).padStart(3, '0')}`;
        while (used.has(text())) if (++minor > 999) { minor = 1; major++; }
        return text();
    }
}

module.exports = WindowBin;
