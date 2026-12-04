/**
 * ShowDefaults — the empty show file. Shared by the console server (which owns
 * the show) and the webpage (which starts with it until the server's state
 * arrives).
 *
 * The page a remote is looking at is NOT part of the show: every browser keeps
 * its own (see FGMShowFile.getPageCursor).
 */
class ShowDefaults {

    static get ARTNET() {
        // ip + universeStart = default for universes no route covers (only while unrouted) — see OutputRouting
        return { enabled: false, ip: '255.255.255.255', port: 6454, universeStart: 0, rate: 30, unrouted: true, routes: [] };
    }

    /**
     * sACN (E1.31). mode: 'multicast' (239.255.x.y per universe) | 'unicast' (to ip).
     * universeStart = sACN universe of patch universe 1. priority 0..200 (receivers
     * take the highest priority source per universe).
     */
    static get SACN() {
        return { enabled: false, mode: 'multicast', ip: '', universeStart: 1, priority: 100, sourceName: 'VT DMX Console', unrouted: true, routes: [] };
    }

    static create(name = 'My First Show') {
        return {
            version: { fgm: '0.0.1', hcw: '0.0.1' },
            name,
            description: '',
            createdByHCWType: 'FullFGM', // FullFGM, CustomFGM, 12Channel, 6Channel
            info: {},
            settings: {
                valueType: 'value_percent', // GLOBAL_TYPES.DMX_VALUE_TYPE.PERCENT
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
            // names of the pages in the page menu, page number → name (LABEL + tap a page)
            pageNames: {},
            // parsed GDTF fixture types, key → model (see GDTFParser)
            fixtureTypes: {},
            // patched fixtures: [{ fid, name, typeKey, modeName, universe, address, invertPan, invertTilt }]
            patch: [],
            // window layout per page id → [serialized HCWWindow]
            pages: { content: {} },
            memory: {
                // programmer content, saved so a server restart keeps it (see ShowStore)
                programmer: {},
                dmxUniverses: {},
                executor: {},
                // what each control does, location id → assignment (see MappingCore)
                mapping: { controls: {} },
                // last value of every control, location id → { k: keyword, v: values } (see MappingCore)
                controlValues: {},
                pools: {},
                // effect definitions — evaluated by the console server (server/effect-engine.js)
                effects: [],
                // cue lists, pool slot → { name, settings, cues } (see SequencesCore) — played back by the server
                sequences: {},
                fixtureGrid: {}
            }
        };
    }

    /** Fill in everything an older or hand-made show file is missing. */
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
