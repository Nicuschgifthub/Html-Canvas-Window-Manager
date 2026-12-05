/*
 * ShowDefaults: the structure and default values of an empty show file (output
 * settings, pages, pools, …). Shared by the console server and the webpage.
 */

class ShowDefaults {
    static get ARTNET() {
        return { enabled: false, ip: '255.255.255.255', port: 6454, universeStart: 0, rate: 30, unrouted: true, routes: [] };
    }

    static get SACN() {
        return { enabled: false, mode: 'multicast', ip: '', universeStart: 1, priority: 100, sourceName: 'VT DMX Console', unrouted: true, routes: [] };
    }

    static create(name = 'My First Show') {
        return {
            version: { fgm: '0.0.1', hcw: '0.0.1' },
            name,
            description: '',
            createdByHCWType: 'FullFGM',
            info: {},
            settings: {
                valueType: 'value_percent',
                artnet: ShowDefaults.ARTNET,
                sacn: ShowDefaults.SACN
            },
            hcwSettings: {
                everyPixelX: 100,
                everyPixelY: 100,
                crossLineLength: 0.1,
                lineColor: '#00ff95'
            },
            media: {},
            pageNames: {},
            fixtureTypes: {},
            patch: [],
            pages: { content: {} },
            memory: {
                programmer: {},
                dmxUniverses: {},
                executor: {},
                mapping: { controls: {} },
                controlValues: {},
                pools: {},
                effects: [],
                sequences: {},
                fixtureGrid: {}
            }
        };
    }

    static normalise(show) {
        const base = ShowDefaults.create(show && show.name ? show.name : undefined);
        if (!show || typeof show !== 'object') return base;
        const out = { ...base, ...show };
        out.settings = { ...base.settings, ...(show.settings || {}) };
        out.settings.artnet = { ...ShowDefaults.ARTNET, ...((show.settings || {}).artnet || {}) };
        out.settings.sacn = { ...ShowDefaults.SACN, ...((show.settings || {}).sacn || {}) };
        out.hcwSettings = { ...base.hcwSettings, ...(show.hcwSettings || {}) };
        if (!out.pageNames || typeof out.pageNames !== 'object') out.pageNames = {};
        out.pages = { content: (show.pages && show.pages.content) || {} };
        out.memory = { ...base.memory, ...(show.memory || {}) };
        out.memory.mapping = { controls: {}, ...(out.memory.mapping || {}) };
        if (!out.memory.mapping.controls) out.memory.mapping.controls = {};
        if (!Array.isArray(out.memory.effects)) out.memory.effects = [];
        if (!out.memory.controlValues || typeof out.memory.controlValues !== 'object') out.memory.controlValues = {};
        if (!out.memory.fixtureGrid || typeof out.memory.fixtureGrid !== 'object') out.memory.fixtureGrid = {};
        if (!out.memory.pools || typeof out.memory.pools !== 'object') out.memory.pools = {};
        if (!out.memory.sequences || typeof out.memory.sequences !== 'object') out.memory.sequences = {};
        if (!out.fixtureTypes) out.fixtureTypes = {};
        if (!Array.isArray(out.patch)) out.patch = [];
        return out;
    }
}

globalThis.ShowDefaults = ShowDefaults;
if (typeof module !== 'undefined') module.exports = ShowDefaults;
