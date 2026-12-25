/*
 * WindowBin: takes a window out of a layout of the show and puts it back for
 * Undo, together with what was assigned to it. Layouts belong to the screens,
 * so a deleted window is the only change of them the server makes itself.
 */

class WindowBin {
    /* Pages of a layout, null = the one all screens share. */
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

    /* Removes the window and returns what is needed to put it back, null when it is not there. */
    static take(show, layout, id) {
        const pages = WindowBin._pages(show, layout);
        const page = Object.keys(pages || {}).find(p => Array.isArray(pages[p]) && pages[p].some(w => w.id === id));
        if (page === undefined) return null;
        const data = pages[page].find(w => w.id === id);
        pages[page] = pages[page].filter(w => w !== data);
        if (!pages[page].length) delete pages[page];

        const location = WindowBin._location(data);
        const bin = { layout, page, data, assignment: null, value: null, shared: WindowBin._locations(show).has(location) };
        /* The same control in the layout of another screen keeps its assignment. */
        if (location !== null && !bin.shared) {
            bin.assignment = Mapping.get(location);
            bin.value = Mapping.controlValues()[location] || null;
            Mapping.remove(location);
        }
        return bin;
    }

    /* Returns the window as it is now in the layout, null when there is no place for it any more. */
    static put(show, bin) {
        const pages = WindowBin._pages(show, bin.layout);
        if (!pages) return null;
        const IDS = GLOBAL_CORE.DEFS.ALL_IDS;
        const data = JSON.parse(JSON.stringify(bin.data));

        /* A window that was made in the meantime can have the same numbers. */
        const ids = new Set(WindowBin._windows(pages).map(w => w.id));
        if (ids.has(data.id)) {
            /* The menus exist only once, somebody made it again. */
            if (data.id < IDS.START_UNRESERVED_WINDOW_IDS) return null;
            data.id = IDS.START_UNRESERVED_WINDOW_IDS;
            while (ids.has(data.id)) data.id++;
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

    static _freeLocation(show) {
        const used = new Set([...WindowBin._locations(show), ...Object.keys(show.memory.mapping?.controls || {})]);
        let { MAJOR: major, MINOR: minor } = GLOBAL_CORE.DEFS.ALL_IDS.START_UNRESERVED_LOCATION_IDS;
        const text = () => `${major}.${String(minor).padStart(3, '0')}`;
        while (used.has(text())) if (++minor > 999) { minor = 1; major++; }
        return text();
    }
}

module.exports = WindowBin;
