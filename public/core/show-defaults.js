/*
 * ShowDefaults: the structure and default values of an empty show file (output
 * settings, pages, pools, …). Shared by the console server and the webpage.
 */

class ShowDefaults {
    /* Number of the show file format, see server/show-migrations.js. */
    static get FORMAT() { return 2; }

    static get ARTNET() {
        return { enabled: false, ip: '255.255.255.255', port: 6454, universeStart: 0, rate: 30, unrouted: true, routes: [] };
    }

    static get SACN() {
        return { enabled: false, mode: 'multicast', ip: '', universeStart: 1, priority: 100, sourceName: 'VT DMX Console', unrouted: true, routes: [] };
    }

    static get INPUT() {
        return { midi: false, feedback: true, osc: false, oscPort: 8000, artnet: { enabled: false, routes: [] } };
    }

    static create(name = 'My First Show') {
        return {
            version: { fgm: '0.0.1', hcw: '0.0.1', format: ShowDefaults.FORMAT },
            name,
            description: '',
            createdByHCWType: 'FullFGM',
            info: {},
            settings: {
                valueType: 'value_percent',
                colorMix: 'direct',
                artnet: ShowDefaults.ARTNET,
                sacn: ShowDefaults.SACN,
                input: ShowDefaults.INPUT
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
            layouts: {},
            memory: {
                programmer: {},
                dmxUniverses: {},
                executor: {},
                mapping: { controls: {} },
                controlValues: {},
                inputs: {},
                pools: {},
                effects: [],
                sequences: {},
                fixtureGrid: {},
                scenery: {},
                parked: {}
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
        out.settings.input = { ...ShowDefaults.INPUT, ...((show.settings || {}).input || {}) };
        out.hcwSettings = { ...base.hcwSettings, ...(show.hcwSettings || {}) };
        if (!out.pageNames || typeof out.pageNames !== 'object') out.pageNames = {};
        out.pages = { content: (show.pages && show.pages.content) || {} };
        if (!out.layouts || typeof out.layouts !== 'object') out.layouts = {};
        out.memory = { ...base.memory, ...(show.memory || {}) };
        out.memory.mapping = { controls: {}, ...(out.memory.mapping || {}) };
        if (!out.memory.mapping.controls) out.memory.mapping.controls = {};
        if (!Array.isArray(out.memory.effects)) out.memory.effects = [];
        if (!out.memory.controlValues || typeof out.memory.controlValues !== 'object') out.memory.controlValues = {};
        if (!out.memory.inputs || typeof out.memory.inputs !== 'object') out.memory.inputs = {};
        if (!out.memory.fixtureGrid || typeof out.memory.fixtureGrid !== 'object') out.memory.fixtureGrid = {};
        if (!out.memory.scenery || typeof out.memory.scenery !== 'object') out.memory.scenery = {};
        if (!out.memory.parked || typeof out.memory.parked !== 'object') out.memory.parked = {};
        if (!out.memory.pools || typeof out.memory.pools !== 'object') out.memory.pools = {};
        if (!out.memory.sequences || typeof out.memory.sequences !== 'object') out.memory.sequences = {};
        if (!out.fixtureTypes) out.fixtureTypes = {};
        if (!Array.isArray(out.patch)) out.patch = [];
        return out;
    }
}

globalThis.ShowDefaults = ShowDefaults;
if (typeof module !== 'undefined') module.exports = ShowDefaults;
