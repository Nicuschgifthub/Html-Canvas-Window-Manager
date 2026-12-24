/*
 * ConsoleEngine: output loop of the console server. Renders patch + programmer
 * + sequences + effects + masters to DMX and sends it via Art-Net / sACN, plus
 * status and monitor updates to the remotes.
 */

const ArtNetSender = require('./artnet.js');
const SACNSender = require('./sacn.js');
const ArtNetNodes = require('./artnet-nodes.js');
const EffectEngine = require('./effect-engine.js');
const PlaybackEngine = require('./playback-engine.js');

const MONITOR_INTERVAL_MS = 100;
const STATUS_INTERVAL_MS = 1000;

class ConsoleEngine {
    constructor({ broadcast, remoteCount }) {
        this.broadcast = broadcast;
        this.remoteCount = remoteCount;
        this.settings = ShowDefaults.ARTNET;
        this.sacnSettings = ShowDefaults.SACN;

        this.artnet = new ArtNetSender();
        this.nodes = new ArtNetNodes(this.artnet);
        this.sacn = new SACNSender();
        this.effects = new EffectEngine();
        this.playback = new PlaybackEngine();
        this.playback.effectStart = (id) => this.effects.startOf(id);
        globalThis.Playback = this.playback;

        this.universes = new Map();
        this._lastSent = new Map();
        this._changed = new Set();
        this._monitorDirty = true;
        this._renderNow = true;

        this._timer = null;
        this._frameMs = 0;
        this.stats = { frames: 0, renders: 0 };

        this._restartLoop();
        setInterval(() => this._sendMonitor(), MONITOR_INTERVAL_MS);
        setInterval(() => this.sendStatus(), STATUS_INTERVAL_MS);
    }

    invalidate() {
        this._renderNow = true;
    }

    monitorDirty() {
        this._monitorDirty = true;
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
        if (this._renderNow || this.effects.hasRunning() || this.playback.hasRunning(now) || this.playback.hasEffects()) {
            this._renderNow = false;
            const t0 = process.hrtime.bigint();
            this._render(now);
            this._frameMs = Number(process.hrtime.bigint() - t0) / 1e6;
            this.stats.renders++;
        }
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
        const patch = PatchManager._fixtures;

        const raws = new Map();
        patch.forEach(fixture => {
            const m = new Map();
            fixture.channels.forEach(ch => m.set(ch.key, ch.default));
            raws.set(fixture, m);
        });

        this.playback.apply((fixture, ch, raw) => { const m = raws.get(fixture); if (m) m.set(ch.key, raw); }, now);
        patch.forEach(fixture => {
            const m = raws.get(fixture);
            fixture.channels.forEach(ch => {
                if (Programmer.isChannelProgrammed(fixture.fid, ch.key)) m.set(ch.key, Programmer.resolveRaw(fixture, ch));
            });
        });

        const base = new Map();
        raws.forEach((m, fixture) => base.set(fixture, new Map(m)));
        const baseRaw = (fixture, ch) => {
            const m = base.get(fixture.root);
            return m && m.has(ch.key) ? m.get(ch.key) : ch.default;
        };
        this.effects.apply((ref) => PatchManager.getTarget(ref), baseRaw, (fixture, ch, raw) => raws.get(fixture.root).set(ch.key, raw), now);

        const highlighted = this._highlightedChannels();
        const next = new Map();
        const uni = (u) => {
            if (!next.has(u)) next.set(u, new Uint8Array(512));
            return next.get(u);
        };

        patch.forEach(fixture => {
            const m = raws.get(fixture);
            const hl = highlighted.get(fixture);
            if (hl) hl.forEach(ch => { if (ch.highlight !== null && ch.highlight !== undefined) m.set(ch.key, ch.highlight); });
            VirtualDimmer.apply(fixture, m, Masters.level);
            fixture.channels.forEach(ch => {
                if (!ch.offsets.length) return;
                const raw = fixture.outputRaw(ch, m.get(ch.key));
                const bytes = GDTFParser.splitBytes(raw, ch.bytes);
                fixture.getChannelAddresses(ch).forEach((addr, i) => {
                    if (addr.address < 1 || addr.address > 512) return;
                    uni(addr.universe)[addr.address - 1] = bytes[i];
                });
            });
        });

        const all = new Set([...this.universes.keys(), ...next.keys()]);
        all.forEach(u => {
            const before = this.universes.get(u);
            const after = next.get(u) || new Uint8Array(512);
            if (!before || before.some((v, i) => v !== after[i])) {
                this._changed.add(u);
                this._monitorDirty = true;
            }
            next.set(u, after);
        });
        this.universes = next;
    }

    _sendMonitor() {
        if (!this._monitorDirty || !this.remoteCount()) return;
        this._monitorDirty = false;
        const list = [...this.universes.entries()];
        const buf = Buffer.alloc(1 + list.length * 514);
        buf[0] = 0x44;
        list.forEach(([u, data], i) => {
            const o = 1 + i * 514;
            buf.writeUInt16LE(u, o);
            buf.set(data, o + 2);
        });
        this.broadcast(buf);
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
