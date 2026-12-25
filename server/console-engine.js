/*
 * ConsoleEngine: output loop of the console server. Renders patch + programmer
 * + sequences + effects + masters + parked channels to DMX and sends it via Art-Net / sACN, plus
 * status and monitor updates to the remotes.
 *
 * What the programmer has (its values, its effects, Highlight and Solo) wins against
 * everything: cues, Grand Master, Blackout and DMX from another console. Only
 * parked channels stay as they are, and a macro runs over it, because it is
 * started by hand for the selected lights.
 */

const ArtNetSender = require('./artnet.js');
const SACNSender = require('./sacn.js');
const ArtNetNodes = require('./artnet-nodes.js');
const EffectEngine = require('./effect-engine.js');
const PlaybackEngine = require('./playback-engine.js');
const ProgrammerFader = require('./programmer-fader.js');
const MacroRunner = require('./macro-runner.js');

const STATUS_INTERVAL_MS = 1000;

class ConsoleEngine {
    /* `screens` = who gets the light values: [{ view: { rate, seen, next }, send }], see ConsoleServer. */
    constructor({ broadcast, remoteCount, screens = () => [] }) {
        this.broadcast = broadcast;
        this.remoteCount = remoteCount;
        this.screens = screens;
        this.settings = ShowDefaults.ARTNET;
        this.sacnSettings = ShowDefaults.SACN;

        this.artnet = new ArtNetSender();
        this.nodes = new ArtNetNodes(this.artnet);
        this.sacn = new SACNSender();
        this.effects = new EffectEngine();
        this.playback = new PlaybackEngine();
        this.playback.effectStart = (id) => this.effects.startOf(id);
        globalThis.Playback = this.playback;
        this.programmer = new ProgrammerFader();
        this.playback.programmerFade = (key) => this.programmer.fading(key);
        this.macros = globalThis.Macros = new MacroRunner();
        Park.stage = () => this.stageValues();

        /* DMX of another console that is mixed in, see DmxIn. */
        this.dmxIn = null;

        this.universes = new Map();
        /* What the programmer would make of it while Blind keeps it off the stage, null without Blind. */
        this.preview = null;
        this._lastSent = new Map();
        this._changed = new Set();
        /* Counts up whenever the light values are different. */
        this._monitorVersion = 1;
        this._renderNow = true;

        this._timer = null;
        this._frameMs = 0;
        this.stats = { frames: 0, renders: 0 };

        this._restartLoop();
        setInterval(() => this.sendStatus(), STATUS_INTERVAL_MS);
    }

    invalidate() {
        this._renderNow = true;
    }

    monitorDirty() {
        this._monitorVersion++;
    }

    setSettings(artnet) {
        this.settings = { ...ShowDefaults.ARTNET, ...(artnet || {}) };
        this.universes.forEach((_, u) => this._changed.add(u));
        this._restartLoop();
        this.invalidate();
    }

    _sacnStreams(settings) {
        const out = new Map();
        if (!settings.enabled) return out;
        this.universes.forEach((_, u) => OutputRouting.sacnDestinations(u, settings).forEach(d => out.set(`${d.ip}/${d.universe}`, d)));
        return out;
    }

    setSacnSettings(sacn) {
        const before = this.sacnSettings;
        const next = { ...ShowDefaults.SACN, ...(sacn || {}) };
        const now = this._sacnStreams(next);
        const gone = [...this._sacnStreams(before).entries()].filter(([k]) => !now.has(k)).map(([, d]) => d);
        if (gone.length) this.sacn.terminate(gone, before);
        this.sacnSettings = next;
        this.universes.forEach((_, u) => this._changed.add(u));
        this.invalidate();
    }

    setEffects(list) {
        this.effects.setEffects(list);
        this.invalidate();
    }

    _restartLoop() {
        if (this._timer) clearInterval(this._timer);
        const rate = Math.max(1, Math.min(44, Number(this.settings.rate) || 30));
        this._timer = setInterval(() => this._frame(), 1000 / rate);
    }

    _frame() {
        const now = Date.now();
        this.stats.frames++;
        this.playback.tick(now);
        if (this._renderNow || this.effects.hasRunning() || this.playback.hasRunning(now) || this.playback.hasEffects() || this.programmer.running || this.macros.running) {
            this._renderNow = false;
            const t0 = process.hrtime.bigint();
            this._render(now);
            this._frameMs = Number(process.hrtime.bigint() - t0) / 1e6;
            this.stats.renders++;
        }
        this._sendDmx(now);
        this._sendMonitor(now);
    }

    _sendDmx(now) {
        const artnet = !!this.settings.enabled;
        const sacn = !!this.sacnSettings.enabled;
        if (!artnet && !sacn) return;

        this.universes.forEach((data, u) => {
            const stale = now - (this._lastSent.get(u) || 0) > 800;
            if (this._changed.has(u) || stale) {
                this._changed.delete(u);
                this._lastSent.set(u, now);
                if (artnet) OutputRouting.artnetDestinations(u, this.settings).forEach(d => this.artnet.sendTo(d.portAddress, data, d.ip, d.port, u));
                if (sacn) OutputRouting.sacnDestinations(u, this.sacnSettings).forEach(d => this.sacn.send(d, data, this.sacnSettings));
            }
        });
    }

    /* Fixture → highlighted channels. A cell also needs the shared ones (master dimmer) to be seen. */
    _highlightedChannels() {
        const out = new Map();
        if (!Programmer.highlight) return out;
        Programmer.getSelectedFixtures().forEach(target => {
            const set = out.get(target.root) || new Set(target.parent ? target.sharedChannels : []);
            target.channels.forEach(ch => set.add(ch));
            out.set(target.root, set);
        });
        return out;
    }

    _render(now) {
        const blind = !!Programmer.blind;
        const raws = this._defaults();
        this.playback.apply((fixture, ch, raw) => { const m = raws.get(fixture); if (m) m.set(ch.key, raw); }, now);
        const fading = this.programmer.running;
        const own = new Map();
        this.programmer.apply(raws, now, blind, (fixture, ch, part) => ConsoleEngine._claim(own, fixture, ch, part));
        /* A light that is dark now can move in the next frame. */
        if (fading && !this.programmer.running) this.invalidate();
        if (!blind) this._addEffects(raws, now, own);
        const next = this._toUniverses(raws, {
            own,
            highlighted: blind ? new Map() : this._highlightedChannels(),
            master: Masters.level,
            isolate: (fixture) => (blind ? 1 : Programmer.isolateLevel(fixture)),
            finish: (fixture, m, held) => this.macros.apply(fixture, m, now, held, (ch) => ConsoleEngine._claim(own, fixture, ch))
        });

        const all = new Set([...this.universes.keys(), ...next.keys()]);
        all.forEach(u => {
            const before = this.universes.get(u);
            const after = next.get(u) || new Uint8Array(512);
            if (ConsoleEngine._differs(before, after)) {
                this._changed.add(u);
                this.monitorDirty();
            }
            next.set(u, after);
        });
        this.universes = next;
        this._renderPreview(now);
    }

    static _differs(a, b) {
        return !a || a.some((v, i) => v !== b[i]);
    }

    /* Blind: the cue it shows (or the stage) with the programmer, as bright as it gets. */
    _renderPreview(now) {
        const before = this.preview;
        let next = null;
        if (Programmer.blind) {
            const raws = this._defaults();
            this.playback.preview((fixture, ch, raw) => { const m = raws.get(fixture); if (m) m.set(ch.key, raw); }, now);
            const own = new Map();
            this._addProgrammer(raws, own);
            this._addEffects(raws, now, own);
            next = this._toUniverses(raws, { own, highlighted: this._highlightedChannels(), isolate: (fixture) => Programmer.isolateLevel(fixture) });
        }
        this.preview = next;
        if (next ? !before || next.size !== before.size || [...next].some(([u, data]) => ConsoleEngine._differs(before.get(u), data)) : before) this.monitorDirty();
    }

    /* What every light does when nobody asks for anything: Map fixture → Map channelKey → raw. */
    _defaults() {
        const raws = new Map();
        PatchManager._fixtures.forEach(fixture => {
            const m = new Map();
            fixture.channels.forEach(ch => m.set(ch.key, ch.default));
            raws.set(fixture, m);
        });
        return raws;
    }

    /* What Park holds: the stage as it is, with Grand Master and Blackout for what the programmer does not have, without Highlight, Solo and macros. */
    stageValues(now = Date.now()) {
        const raws = this._defaults();
        this.playback.apply((fixture, ch, raw) => { const m = raws.get(fixture); if (m) m.set(ch.key, raw); }, now);
        const own = new Map();
        if (!Programmer.blind) {
            this._addProgrammer(raws, own);
            this._addEffects(raws, now, own);
        }
        raws.forEach((m, fixture) => {
            const held = ConsoleEngine._hold(fixture, m);
            VirtualDimmer.dim(fixture, m, ConsoleEngine._masterFor(own.get(fixture), Masters.level), held);
        });
        return raws;
    }

    /* Notes in `own` that the programmer has a channel: Map fixture → Map channelKey → 0 – 1, less than 1 while it fades in or out. */
    static _claim(own, fixture, ch, part = 1) {
        let mine = own.get(fixture);
        if (!mine) own.set(fixture, mine = new Map());
        mine.set(ch.key, Math.max(part, mine.get(ch.key) || 0));
    }

    /* The grand master for every dimmer of a light: none for those the programmer has. */
    static _masterFor(mine, master, isolate = 1) {
        return (ch) => isolate * (master + (1 - master) * (mine?.get(ch.key) || 0));
    }

    /* Parked channels get their value back. Returns them: { channelKey: { raw } }, null when there are none. */
    static _hold(fixture, values) {
        const held = Park.of(fixture.fid);
        if (held) Object.keys(held).forEach(key => { if (values.has(key)) values.set(key, held[key].raw); });
        return held;
    }

    /* The values of the programmer on top of `raws`, without fading. */
    _addProgrammer(raws, own) {
        Programmer._values.forEach((map, fid) => {
            const fixture = PatchManager.getFixture(fid);
            const m = raws.get(fixture);
            if (m) map.forEach((e, key) => {
                if (!m.has(key)) return;
                m.set(key, e.raw);
                ConsoleEngine._claim(own, fixture, { key });
            });
        });
    }

    /* The effects of the programmer on top of `raws`. */
    _addEffects(raws, now, own) {
        const base = new Map();
        raws.forEach((m, fixture) => base.set(fixture, new Map(m)));
        const baseRaw = (fixture, ch) => {
            const m = base.get(fixture.root);
            return m && m.has(ch.key) ? m.get(ch.key) : ch.default;
        };
        this.effects.apply((ref) => PatchManager.getTarget(ref), baseRaw, (fixture, ch, raw) => {
            raws.get(fixture.root).set(ch.key, raw);
            ConsoleEngine._claim(own, fixture.root, ch);
        }, now);
    }

    /*
     * `raws` as DMX: Map universe → 512 bytes. `own` = the channels of the programmer,
     * `master` = the grand master, `isolate(fixture)` = Lowlight / Solo.
     */
    _toUniverses(raws, { own, highlighted, isolate, master = 1, finish = null }) {
        const next = new Map();
        const uni = (u) => {
            if (!next.has(u)) next.set(u, new Uint8Array(512));
            return next.get(u);
        };
        /* `part` below 1 = on the way between what is there already and the value. */
        const write = (fixture, m, ch, part = 1) => {
            if (!ch.offsets.length) return;
            const places = fixture.getChannelAddresses(ch);
            let raw = fixture.outputRaw(ch, m.get(ch.key));
            if (part < 1) {
                const there = places.reduce((v, addr) => v * 256 + (uni(addr.universe)[addr.address - 1] || 0), 0);
                raw = Math.round(there + (raw - there) * part);
            }
            const bytes = GDTFParser.splitBytes(raw, ch.bytes);
            places.forEach((addr, i) => {
                if (addr.address < 1 || addr.address > 512) return;
                uni(addr.universe)[addr.address - 1] = bytes[i];
            });
        };
        /* What DMX from another console must not touch. */
        const kept = [];

        raws.forEach((m, fixture) => {
            const hl = highlighted.get(fixture);
            if (hl) hl.forEach(ch => {
                if (ch.highlight === null || ch.highlight === undefined) return;
                m.set(ch.key, ch.highlight);
                ConsoleEngine._claim(own, fixture, ch);
            });
            const held = ConsoleEngine._hold(fixture, m);
            const isolated = isolate(fixture);
            if (isolated <= 0) fixture.masterDimmers.forEach(ch => ConsoleEngine._claim(own, fixture, ch));
            const mine = own.get(fixture);
            /* A dimmer without an address works through the colours. */
            if (mine) fixture.virtualDimmers.forEach(({ channel, colors }) => {
                if (mine.has(channel.key)) colors.forEach(ch => ConsoleEngine._claim(own, fixture, ch, mine.get(channel.key)));
            });
            VirtualDimmer.apply(fixture, m, ConsoleEngine._masterFor(mine, master, isolated), held);
            if (finish) finish(fixture, m, held);
            if (held || own.has(fixture)) kept.push([fixture, m, held, own.get(fixture)]);
            fixture.channels.forEach(ch => write(fixture, m, ch));
        });

        if (this.dmxIn) {
            this.dmxIn.apply(uni);
            kept.forEach(([fixture, m, held, mine]) => fixture.channels.forEach(ch => {
                const part = held?.[ch.key] ? 1 : mine?.get(ch.key) || 0;
                if (part > 0) write(fixture, m, ch, part);
            }));
        }
        return next;
    }

    /*
     * The light values for the screens: 'D' = what goes out, 'P' = what Blind shows.
     * Each screen gets them as often as it wants, at most with every DMX frame.
     */
    _sendMonitor(now) {
        const every = (rate) => rate >= Math.min(44, Number(this.settings.rate) || 30);
        const due = this.screens().filter(({ view }) => view.seen !== this._monitorVersion && (every(view.rate) || now >= view.next - 2));
        if (!due.length) return;
        const data = [ConsoleEngine._pack(0x44, this.universes)];
        if (this.preview) data.push(ConsoleEngine._pack(0x50, this.preview));
        due.forEach(({ view, send }) => {
            const step = 1000 / view.rate;
            view.next = now - view.next > step ? now + step : view.next + step;
            view.seen = this._monitorVersion;
            data.forEach(send);
        });
    }

    static _pack(kind, universes) {
        const list = [...universes.entries()];
        const buf = Buffer.alloc(1 + list.length * 514);
        buf[0] = kind;
        list.forEach(([u, data], i) => {
            const o = 1 + i * 514;
            buf.writeUInt16LE(u, o);
            buf.set(data, o + 2);
        });
        return buf;
    }

    sendStatus() {
        if (!this.remoteCount()) return;
        this.broadcast({
            type: 'status',
            artnet: {
                enabled: !!this.settings.enabled,
                packets: this.artnet.stats.packets,
                errors: this.artnet.stats.errors,
                lastError: this.artnet.stats.lastError,
                sourcePort: this.artnet.boundPort
            },
            sacn: {
                enabled: !!this.sacnSettings.enabled,
                packets: this.sacn.stats.packets,
                errors: this.sacn.stats.errors,
                lastError: this.sacn.stats.lastError
            },
            fixtures: PatchManager._fixtures.size,
            universes: this.universes.size,
            effectsRunning: this.effects.runningCount(),
            effectCycles: Object.fromEntries(this.effects.effects.filter(e => e.running).map(e => [e.id, this.effects.cyclesFor(e)])),
            frameMs: Math.round(this._frameMs * 100) / 100,
            remotes: this.remoteCount()
        });
    }
}

module.exports = ConsoleEngine;
