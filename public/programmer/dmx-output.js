/*
 * DMXOutput: the webpage's mirror of the console server's DMX output and output
 * settings (values per universe, status).
 */

class DMXOutputEngine {
    constructor() {
        this.universes = new Map();
        /* What Blind shows, null until it arrived. */
        this.preview = null;
        this.status = null;
        this.stats = { packets: 0, errors: 0, lastError: null };
        this.sacnStats = { packets: 0, errors: 0, lastError: null };
        this._listeners = [];
    }

    static get DEFAULT_SETTINGS() {
        return ShowDefaults.ARTNET;
    }

    getSettings() {
        const show = (typeof FGMShowHandler !== 'undefined' && FGMShowHandler) ? FGMShowHandler.getShowFile() : null;
        if (!show) return DMXOutputEngine.DEFAULT_SETTINGS;
        show.settings = show.settings || {};
        show.settings.artnet = { ...DMXOutputEngine.DEFAULT_SETTINGS, ...(show.settings.artnet || {}) };
        return show.settings.artnet;
    }

    async updateSettings(changes) {
        await ConsoleLink.Show.setArtnet(changes);
        this._emit('settings', this.getSettings());
    }

    getSacnSettings() {
        const show = (typeof FGMShowHandler !== 'undefined' && FGMShowHandler) ? FGMShowHandler.getShowFile() : null;
        if (!show) return ShowDefaults.SACN;
        show.settings = show.settings || {};
        show.settings.sacn = { ...ShowDefaults.SACN, ...(show.settings.sacn || {}) };
        return show.settings.sacn;
    }

    async updateSacnSettings(changes) {
        await ConsoleLink.Show.setSacn(changes);
        this._emit('settings', this.getSacnSettings());
    }

    start() {
        ConsoleLink.start();
    }

    get connected() {
        return ConsoleLink.connected;
    }

    getUniverse(u) {
        return this.universes.get(u) || new Uint8Array(512);
    }

    /* What the 3D view and the fixture viewer draw: the output, or in Blind what the programmer would make of it. */
    get shown() {
        return (Programmer.blind && this.preview) || this.universes;
    }

    readChannel(fixture, channel, universes = this.universes) {
        const uni = universes.get(fixture.getBreakStart(channel.dmxBreak).universe) || new Uint8Array(512);
        const bytes = fixture.getChannelAddresses(channel).map(a => uni[a.address - 1] || 0);
        return { raw: bytes.reduce((acc, b) => acc * 256 + b, 0), bytes };
    }

    _onFrame(buffer, preview = false) {
        const view = new DataView(buffer);
        const next = new Map();
        for (let o = 1; o + 514 <= buffer.byteLength; o += 514) {
            next.set(view.getUint16(o, true), new Uint8Array(buffer.slice(o + 2, o + 514)));
        }
        if (preview) this.preview = next;
        else {
            this.universes = next;
            if (!Programmer.blind) this.preview = null;
        }
        this._emit('frame', {});
    }

    _onStatus(status) {
        this.status = status;
        this._statusAt = performance.now();
        const a = status.artnet || {};
        this.stats = { packets: a.packets || 0, errors: a.errors || 0, lastError: a.lastError || null };
        const s = status.sacn || {};
        this.sacnStats = { packets: s.packets || 0, errors: s.errors || 0, lastError: s.lastError || null };
        this._emit('status', status);
    }

    on(callback) {
        this._listeners.push(callback);
        return () => { this._listeners = this._listeners.filter(l => l !== callback); };
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('DMXOutput listener error:', e); }
        });
    }
}

const DMXOutput = new DMXOutputEngine();
globalThis.DMXOutput = DMXOutput;
globalThis.DMXOutputEngine = DMXOutputEngine;
