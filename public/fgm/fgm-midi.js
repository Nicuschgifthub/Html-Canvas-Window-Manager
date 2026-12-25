/*
 * FGMMidi: MIDI controllers that are plugged into this screen instead of the
 * console. Their messages go to the server as they are, and what the server sends
 * back moves their faders and lights. Browsers only allow it on http://localhost
 * or https, and ask the user first.
 */

class FGMMidi {
    static get KEY() { return 'vt-dmx-console.midi'; }

    static _access = null;
    static error = null;

    static get supported() {
        return typeof navigator.requestMIDIAccess === 'function';
    }

    static isOn() {
        try { return localStorage.getItem(this.KEY) === 'on'; } catch (e) { return false; }
    }

    static init() {
        ConsoleLink.on((event) => { if (event === 'full') this._announce(); });
        if (this.isOn()) this.start();
    }

    static async set(on) {
        try { localStorage.setItem(this.KEY, on ? 'on' : 'off'); } catch (e) { /* only for this visit then */ }
        if (on) await this.start(); else this.stop();
    }

    static async start() {
        if (!this.supported) { this.error = 'only works on http://localhost or https'; return; }
        try {
            this._access = await navigator.requestMIDIAccess();
            this.error = null;
            this._access.onstatechange = () => this._listen();
            this._listen();
        } catch (e) {
            this.error = 'the browser does not allow it';
        }
    }

    static stop() {
        this.devices().forEach(d => { d.onmidimessage = null; });
        if (this._access) this._access.onstatechange = null;
        this._access = null;
        this.error = null;
    }

    static devices() {
        return this._access ? [...this._access.inputs.values()] : [];
    }

    static _listen() {
        this.devices().forEach(d => {
            d.onmidimessage = (e) => ConsoleLink.send({ type: 'midi', device: d.name, data: [...e.data] });
        });
        this._announce();
    }

    /* Tells the server which controllers are here, so it sends them where their faders belong. */
    static _announce() {
        if (ConsoleLink.ready) this.devices().forEach(d => ConsoleLink.send({ type: 'midi', device: d.name, data: [] }));
    }

    /* Some systems call the two ends of one controller "… IN" and "… OUT". */
    static send(device, data) {
        if (!this._access) return;
        const plain = (name) => String(name || '').replace(/\b(midi)?(in|out|input|output)(\d*)\b/gi, '$3').replace(/\W+/g, ' ').trim().toLowerCase();
        const outputs = [...this._access.outputs.values()];
        const out = outputs.find(o => o.name === device) || outputs.find(o => plain(o.name) === plain(device));
        try { if (out) out.send(data); } catch (e) { /* pulled out just now */ }
    }
}

globalThis.FGMMidi = FGMMidi;
