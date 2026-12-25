/*
 * Test bench: the console without network, page or show file. Lights are built
 * from generic types and small made-up fixtures, the clock is moved by hand.
 */

const assert = require('node:assert');
const dgram = require('node:dgram');
const { EventEmitter } = require('node:events');

/* Tests never send anything into the network. */
dgram.createSocket = () => Object.assign(new EventEmitter(), {
    bind(...args) { const done = args.find(a => typeof a === 'function'); if (done) setImmediate(done); },
    send(...args) { const done = args.find(a => typeof a === 'function'); if (done) setImmediate(done); },
    address: () => ({ address: '0.0.0.0', port: 0 }), setBroadcast() { }, setMulticastTTL() { }, setMulticastInterface() { }, addMembership() { }, close() { }, unref() { }, ref() { }
});

require('../server/console-core.js');
const ConsoleEngine = require('../server/console-engine.js');
const CommandEngine = require('../server/command-engine.js');

const quiet = console.warn;
console.warn = (...args) => { if (process.env.LOUD) quiet(...args); };
const intervals = [];
const realInterval = global.setInterval;

class Bench {
    constructor() {
        const show = this.show = ShowDefaults.create('Test');
        globalThis.FGMShowHandler = { getShowFile: () => this.show };
        this.now = 1e12;
        Date.now = () => this.now;

        global.setInterval = (...args) => { const t = realInterval(...args); intervals.push(t); t.unref(); return t; };
        this.engine = new ConsoleEngine({ broadcast() { }, remoteCount: () => 0 });
        global.setInterval = realInterval;
        clearInterval(this.engine._timer);
        this.playback = this.engine.playback;

        PatchManager.loadFromShow(show);
        Programmer.loadJSON(null);
        Pools.init();
        Pools.uiRequest = Sequences.uiRequest = (request) => { this.asked = request; };
        Effects.on(() => { this.engine.setEffects(Effects.list()); if (this.playback.hasEffects()) this.playback.presetsChanged(); });
        Masters.on((event, data) => { if (event === 'sequence') this.playback.masterChanged(data.slot, data.before, data.level); });
        Pools.on((event) => { if (event === 'presetEdited') { this.engine.setEffects(Effects.list()); this.playback.presetsChanged(); } });
        Speed.on(() => { this.engine.setEffects(Effects.list()); this.playback.presetsChanged(); });
        this._universe = 1;
    }

    generic(name, mode, fid, count = 1) {
        const typeKey = PatchManager.addType(GenericTypes.create(name));
        return PatchManager.patch({ typeKey, modeName: mode, fid, count, universe: this._universe++, address: 1 }).fixtures;
    }

    custom(xml, fid, count = 1) {
        const typeKey = PatchManager.addType(GDTFParser.parseDescription(xml));
        return PatchManager.patch({ typeKey, fid, count, universe: this._universe++, address: 1 }).fixtures;
    }

    /* Runs a typed command, a mistake in it fails the test. */
    run(line, client = 1) {
        const r = CommandEngine.run(line, { client });
        assert.ok(r.ok, `${line}: ${r.error}`);
        return r.message;
    }

    error(line) {
        const r = CommandEngine.run(line, { client: 1 });
        assert.ok(!r.ok, `${line} should not work`);
        return r.error;
    }

    wait(ms) {
        for (let left = ms; left > 0; left -= 25) {
            this.now += Math.min(25, left);
            this.playback.tick(this.now);
            if (this.playback.hasRunning(this.now)) this.playback.apply(() => { }, this.now);
        }
    }

    /* What leaves the console for an attribute, in percent, one value per channel. */
    out(ref, attribute) {
        this.engine._render(this.now);
        const target = PatchManager.getTarget(ref);
        return target.getChannelsForAttribute(attribute).filter(ch => ch.offsets.length).map(ch => {
            const raw = target.getChannelAddresses(ch).reduce((v, a) => v * 256 + (this.engine.universes.get(a.universe)?.[a.address - 1] ?? 0), 0);
            return Math.round(raw / GDTFParser.maxValue(ch.bytes) * 100);
        });
    }

    outs(refs, attribute) {
        return refs.map(ref => this.out(ref, attribute)[0]);
    }

    clear() {
        Effects.list().splice(0);
        Effects.notify();
        Programmer.clear();
        Programmer.clearSelection();
    }

    near(actual, wanted, tolerance = 1) {
        const [a, w] = [[].concat(actual), [].concat(wanted)];
        assert.ok(a.length === w.length && a.every((v, i) => Math.abs(v - w[i]) <= tolerance), `got ${JSON.stringify(actual)}, wanted about ${JSON.stringify(wanted)}`);
    }

    /* The points of a round light: one in the middle, then rings of 6, 12, … */
    static ring(...counts) {
        return [[0, 0], ...counts.flatMap((n, r) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * 2 * Math.PI) * (r + 1) * 0.05, Math.sin(i / n * 2 * Math.PI) * (r + 1) * 0.05]))];
    }

    /* Two moving heads on one base, each with its own dimmer. */
    static twin() {
        const at = (x = 0) => `{1,0,0,${x}}{0,1,0,0}{0,0,1,0}{0,0,0,1}`;
        const channel = (geometry, a, offset, start = 0) => `<DMXChannel DMXBreak="1" Offset="${offset}" Geometry="${geometry}" Highlight="${a === 'Dimmer' ? '255/1' : 'None'}"><LogicalChannel Attribute="${a}"><ChannelFunction Name="${a}" Attribute="${a}" DMXFrom="0/1" Default="${start}/1" PhysicalFrom="-90" PhysicalTo="90"/></LogicalChannel></DMXChannel>`;
        const head = (n, x) => `<Axis Name="Yoke${n}" Position="${at(x)}"><Beam Name="Beam${n}" Position="${at()}"/></Axis>`;
        return `<GDTF DataVersion="1.2"><FixtureType Name="Twin" ShortName="Twin" Manufacturer="Test"><AttributeDefinitions><Attributes><Attribute Name="Dimmer" Feature="Dimmer.Dimmer"/><Attribute Name="Pan" Feature="Position.PanTilt" PhysicalUnit="Angle"/><Attribute Name="Tilt" Feature="Position.PanTilt" PhysicalUnit="Angle"/></Attributes></AttributeDefinitions>`
            + `<Geometries><Geometry Name="Base" Position="${at()}">${head(1, -0.3)}${head(2, 0.3)}</Geometry></Geometries>`
            + `<DMXModes><DMXMode Name="Std" Geometry="Base"><DMXChannels>${channel('Base', 'Dimmer', 1)}${channel('Yoke1', 'Pan', 2, 128)}${channel('Yoke1', 'Tilt', 3, 128)}${channel('Yoke2', 'Pan', 4, 128)}${channel('Yoke2', 'Tilt', 5, 128)}${channel('Beam1', 'Dimmer', 6)}${channel('Beam2', 'Dimmer', 7)}</DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>`;
    }

    /* A light with `points.length` children (pixels) that has a master dimmer and RGB or RGBW pixels. */
    static pixels(name, points, colors = 'RGB') {
        const at = (x = 0, y = 0) => `{1,0,0,${x}}{0,1,0,${y}}{0,0,1,0}{0,0,0,1}`;
        const attribute = (a, feature) => `<Attribute Name="${a}" Pretty="${a}" Feature="${feature}"/>`;
        const channel = (geometry, a, offset, start, dmxBreak = '1') => `<DMXChannel DMXBreak="${dmxBreak}" Offset="${offset}" Geometry="${geometry}" Highlight="255/1"><LogicalChannel Attribute="${a}"><ChannelFunction Name="${a}" Attribute="${a}" DMXFrom="0/1" Default="${start}/1"/></LogicalChannel></DMXChannel>`;
        const refs = points.map(([x, y], i) => `<GeometryReference Name="Pixel ${i + 1}" Geometry="Pixel" Position="${at(x, y)}"><Break DMXBreak="1" DMXOffset="${2 + i * colors.length}"/></GeometryReference>`).join('');
        return `<GDTF DataVersion="1.2"><FixtureType Name="${name}" ShortName="${name}" Manufacturer="Test"><AttributeDefinitions><Attributes>${attribute('Dimmer', 'Dimmer.Dimmer')}${[...'RGBW'].map(c => attribute(`ColorAdd_${c}`, 'Color.RGB')).join('')}</Attributes></AttributeDefinitions>`
            + `<Geometries><Geometry Name="Base" Position="${at()}">${refs}</Geometry><Beam Name="Pixel" Position="${at()}"/></Geometries>`
            + `<DMXModes><DMXMode Name="Std" Geometry="Base"><DMXChannels>${channel('Base', 'Dimmer', 1, 0)}${[...colors].map((c, i) => channel('Pixel', `ColorAdd_${c}`, i + 1, c === 'W' ? 0 : 255, 'Overwrite')).join('')}</DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>`;
    }
}

module.exports = { Bench, assert };
