const MidiIn = require('./midi-in.js');
const OscIn = require('./osc-in.js');
const DmxIn = require('./dmx-in.js');
const MidiFeedback = require('./midi-feedback.js');

const RECENT_MS = 60000;
const MAX_RECENT = 60;
const AGAIN_MS = 100;
const TAKE_OVER_MS = 300;

class Inputs {
    constructor({ run, begin, changed, invalidate, toScreen = () => false, midi = {} }) {
        this._run = run;
        this._begin = begin;
        this._changed = changed;
        this.recent = new Map();
        this._parsers = new Map();
        this.midi = new MidiIn((control, m) => this.receive(control, m.value, m.ticks), midi);
        this._screens = new Map();
        this._toScreen = toScreen;
        this.feedback = new MidiFeedback({
            controls: () => this._memory(),
            isButton: Inputs.isButton,
            valueOf: (a, read) => (Inputs.isButton(a) ? Number(Inputs.isLit(a)) : Inputs.current(a, read)),
            send: (name, bytes) => this.midi.send(name, bytes) || this._sendToScreen(name, bytes)
        });
        this.midi.onFound = (prefix) => this.feedback.forget(prefix);
        this.midi.onGone = (prefix) => { this.feedback.forget(prefix); this._release(c => c.startsWith(prefix)); };
        this.osc = new OscIn((m) => this._osc(m));
        this.dmx = new DmxIn({
            onChange: invalidate,
            onControl: (control, value) => this.receive(control, value),
            onGone: (prefix) => this._release(c => c.startsWith(prefix))
        });
        setInterval(() => this.dmx.tick(), 1000).unref();
    }

    configure(settings) {
        const s = { ...ShowDefaults.INPUT, ...(settings || {}) };
        if (s.midi) this.midi.start(); else this.midi.stop();
        this.feedback.run(s.midi && s.feedback);
        this.feedback.forget('');
        this.osc.listen(s.osc ? s.oscPort : null);
        if (!s.osc) this._release(c => c.startsWith('osc/'));
        this.dmx.configure(s.artnet);
    }

    static clean(settings) {
        const s = { ...ShowDefaults.INPUT, ...(settings || {}) };
        const port = Math.round(Number(s.oscPort));
        return {
            midi: !!s.midi, feedback: !!s.feedback, osc: !!s.osc, oscPort: port >= 1024 && port <= 65535 ? port : ShowDefaults.INPUT.oscPort,
            artnet: { enabled: !!s.artnet?.enabled, routes: DmxIn.cleanRoutes(s.artnet?.routes) }
        };
    }

    static get RELATIVE() {
        return {
            twos: (n) => (n < 64 ? n : n - 128),
            offset: (n) => n - 64,
            sign: (n) => (n < 64 ? n : 64 - n)
        };
    }

    _memory() {
        const memory = FGMShowHandler.getShowFile().memory;
        return memory.inputs || (memory.inputs = {});
    }

    assign(control, assignment) {
        control = String(control || '');
        if (!/^(midi|osc|dmx)\/./.test(control)) throw new Error('Unknown control');
        this._release(c => c === control);
        if (assignment && assignment.type && assignment.type !== 'none') this._memory()[control] = JSON.parse(JSON.stringify(assignment));
        else delete this._memory()[control];
        const known = this.recent.get(control);
        if (known) { known.caught = false; known.wrote = null; known.turned = null; }
        this.feedback.assigned(control, this._memory()[control]);
        return true;
    }

    clearRecent() {
        this.recent.clear();
        return true;
    }

    _osc({ address, args }) {
        if (address === '/cmd' && typeof args[0] === 'string') {
            this._begin(args[0]);
            this._run(args[0], 'osc');
            this._changed();
            return;
        }
        const control = `osc${address}`;
        const value = args.find(a => typeof a === 'number');
        if (value !== undefined) { this.receive(control, value); return; }
        if (args.length) return;
        this.receive(control, 1);
        this.receive(control, 0);
    }

    _heardTwice(name, client, address) {
        const at = this._screens.get(name), now = performance.now();
        if (!at) return false;
        if (at.client === client) { at.silentSince = null; return false; }
        if (at.address !== address) return false;
        at.silentSince ??= now;
        return now - at.silentSince < TAKE_OVER_MS;
    }

    screenMidi(client, device, bytes, address = '') {
        if (!Array.isArray(bytes)) return;
        const name = String(device || 'MIDI').replace(/[\/\s]+/g, ' ').trim().slice(0, 40);
        const key = `${client}|${name}`;
        if (this._heardTwice(name, client, address)) return;
        const at = this._screens.get(name);
        if (!bytes.length) this._release(c => c.startsWith(`midi/${name}/`));
        if (!at || at.client !== client || !bytes.length) {
            this._screens.set(name, { client, address, device: String(device || ''), silentSince: null });
            this.feedback.forget(`midi/${name}/`);
        }
        if (!FGMShowHandler.getShowFile().settings.input?.midi) return;
        if (!this._parsers.has(key)) this._parsers.set(key, new MidiIn.MidiParser((m) => this.receive(`midi/${name}/${m.control}`, m.value, m.ticks)));
        this._parsers.get(key).push(bytes.slice(0, 1024).map(b => Number(b) & 0xff));
    }

    releaseScreen(client) {
        const prefixes = [...this._screens].filter(([, at]) => at.client === client).map(([name]) => `midi/${name}/`);
        this._release(c => prefixes.some(prefix => c.startsWith(prefix)));
    }

    clientGone(client) {
        this.releaseScreen(client);
        [...this._parsers.keys()].filter(k => k.startsWith(`${client}|`)).forEach(k => this._parsers.delete(k));
        [...this._screens].filter(([, at]) => at.client === client).forEach(([name]) => {
            this._screens.delete(name);
            this.feedback.forget(`midi/${name}/`);
        });
    }

    _sendToScreen(name, bytes) {
        const at = this._screens.get(name);
        return !!at && this._toScreen(at.client, { type: 'midi', device: at.device, data: bytes }) !== false;
    }

    receive(control, value, ticks = null) {
        value = Math.max(0, Math.min(1, Number(value) || 0));
        if (this.feedback.heard(control, value)) return;
        const known = this.recent.get(control) || { value: null, down: false, caught: false, wrote: null, at: 0 };
        const before = known.value;
        const now = Date.now();
        const again = now - known.at >= AGAIN_MS && (value === before || /\/note\d+$/.test(control));
        Object.assign(known, { value, at: now });
        this.recent.delete(control);
        this.recent.set(control, known);
        if (this.recent.size > MAX_RECENT * 2) this._forget();

        const a = this._memory()[control];
        if (!a) return;
        const label = `${control.split('/').slice(1).join(' ')}`;
        const own = a.type === MappingCore.TYPES.ATTRIBUTE || Inputs.isButton(a);
        this._begin(null, { key: own ? `input ${control}` : 'input', label, moving: true });
        if (Inputs.isButton(a)) this._button(control, a, known, value, again);
        else if (a.relative && ticks !== null) this._turn(control, a, known, Inputs.RELATIVE[a.relative]?.(ticks) || 0);
        else this._move(control, a, known, before, a.invert ? 1 - value : value);
        this._changed();
    }

    _forget() {
        const mapped = this._memory();
        [...this.recent.keys()].filter(k => !mapped[k]).slice(0, MAX_RECENT / 2).forEach(k => this.recent.delete(k));
    }

    static isButton(a) {
        return ['command', 'executorKey', 'programmerKey'].includes(a.type);
    }

    _button(control, a, known, value, again) {
        const flash = a.type === 'executorKey' && a.key === 'flash';
        let down = value >= 0.5 || (value > 0 && /\/note\d+$/.test(control));
        if (down === known.down) {
            if (!down || !again) return;
            if (flash) down = false;
        }
        known.down = down;
        const client = `input:${control}`;
        if (flash) this._run(`Seq ${a.slot} Flash ${down ? 'on' : 'off'}`, client);
        else if (!down) return;
        else if (a.type === 'executorKey') this._run(`Seq ${a.slot} ${a.key}`, client);
        else if (a.type === 'programmerKey') this._run(`Key ${a.key}`, client);
        else this._run(a.line, client);
    }

    _release(match) {
        this.recent.forEach((known, control) => {
            if (!known.down || !match(control)) return;
            known.down = false;
            const a = this._memory()[control];
            if (a && a.type === 'executorKey' && a.key === 'flash') this._run(`Seq ${a.slot} Flash off`, `input:${control}`);
        });
    }

    static isLit(a) {
        if (a.type === 'programmerKey') return Mapping.keyIsOn(a.key);
        const run = a.type === 'executorKey' ? Sequences.playbackOf(a.slot) : null;
        if (!run) return false;
        return a.key === 'flash' ? run.flash : a.key === 'pause' ? run.paused : a.key === 'go' ? !run.releasing : false;
    }

    static current(a, read = null) {
        const T = MappingCore.TYPES;
        switch (a.type) {
            case T.EXECUTOR: return Masters.sequence(a.slot);
            case T.GRAND_MASTER: return Masters.grandMaster;
            case T.PROGRAMMER_TIME: return Masters.programmerTime / MastersCore.MAX_PROGRAMMER_TIME;
            case T.SPEED: return Math.min(1, Speed.bpm(a.group) / SpeedGroups.FADER_BPM);
            case T.ATTRIBUTE: return MappingCore.modeOf(a).key === 'absolute' ? MappingCore.controlNorm(a, MappingCore.attributeOf(a), read || Programmer.stageReader()) : null;
            default: return null;
        }
    }

    static position(a) {
        if (a.type !== MappingCore.TYPES.ATTRIBUTE) return Inputs.current(a);
        return MappingCore.controlNorm(a, MappingCore.attributeOf(a), Programmer.stageReader());
    }

    _move(control, a, known, before, value) {
        const moves = a.type === MappingCore.TYPES.ATTRIBUTE && MappingCore.modeOf(a).key !== 'absolute';
        if (a.pickup) {
            const now = Inputs.position(a);
            if (now !== null) {
                if (known.wrote === null || Math.abs(now - known.wrote) > 0.02) known.caught = false;
                if (!known.caught) {
                    const last = before === null ? null : a.invert ? 1 - before : before;
                    const passed = last !== null && (last - now) * (value - now) <= 0;
                    if (!passed && Math.abs(value - now) > 0.03) return;
                    known.caught = true;
                }
            }
            known.wrote = value;
        }
        this._apply(control, a, value);
        if (a.pickup && moves) known.wrote = Inputs.position(a);
    }

    _turn(control, a, known, ticks) {
        const by = (a.invert ? -1 : 1) * ticks * (a.step || 0.005);
        if (!by) return;
        if (a.type === MappingCore.TYPES.ATTRIBUTE) {
            Programmer.live(() => Mapping.turnAttribute(control, a, MappingCore.attributeOf(a), by, a.fids && a.fids.length ? a.fids : null));
            return;
        }
        const speed = a.type === MappingCore.TYPES.SPEED;
        const read = () => (speed ? Speed.bpm(a.group) / SpeedGroups.FADER_BPM : Inputs.current(a));
        const now = read();
        if (now === null) return;
        const from = known.turned && known.turned.now === now ? known.turned.wanted : now;
        const wanted = Math.max(0, speed ? from + by : Math.min(1, from + by));
        if (speed) Speed.set(a.group, wanted * SpeedGroups.FADER_BPM); else this._apply(control, a, wanted);
        known.turned = { wanted, now: read() };
    }

    _apply(control, a, value) {
        Programmer.live(() => Mapping._applyValues(control, a, { value }));
    }

    list() {
        const now = Date.now();
        const mapped = this._memory();
        const controls = [...new Set([...this.recent.keys(), ...Object.keys(mapped)])]
            .filter(c => mapped[c] || now - this.recent.get(c).at < RECENT_MS)
            .map(control => {
                const known = this.recent.get(control);
                const a = mapped[control] || null;
                const waits = !!(a && a.pickup && known && !known.caught && !Inputs.isButton(a) && Inputs.position(a) !== null);
                return { control, assignment: a, value: known ? known.value : null, ago: known ? now - known.at : null, waits };
            });
        return {
            controls,
            midi: this.midi.list(),
            osc: { port: this.osc.port, error: this.osc.error },
            dmx: this.dmx.list()
        };
    }
}

module.exports = Inputs;
