const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const ArtNet = require('../server/artnet.js');
const SACN = require('../server/sacn.js');
const DmxIn = require('../server/dmx-in.js');
const bench = new Bench();
const { engine } = bench;

test('sACN priority and name', () => {
    const packet = (settings) => SACN.buildPacket({ cid: Buffer.alloc(16), sequence: 1, universe: 1, data: null, ...settings });
    assert.deepEqual([0, 1, 200, undefined, ''].map(priority => packet({ priority })[108]), [0, 1, 200, 100, 100]);
    const long = packet({ priority: 100, sourceName: 'ü'.repeat(63) });
    assert.equal(long[107], 0, 'the name ends with a zero');
    assert.equal(long.subarray(44, 108).toString().replace(/\0+$/, ''), 'ü'.repeat(31));
});

test('a universe that nobody uses goes dark and then ends', () => {
    const terminated = [];
    engine.sacn.terminate = (dests) => terminated.push(...dests.map(d => d.universe));
    engine.sacnSettings = { ...ShowDefaults.SACN, enabled: true };
    bench.generic('Dimmer', '8 bit', 1, 2);
    PatchManager.updateFixture(2, { universe: 40, address: 1 });
    bench.run('2 At Full');
    engine._render(bench.now);
    assert.equal(engine.universes.get(40)[0], 255);
    PatchManager.updateFixture(2, { universe: 1, address: 2 });
    engine._render(bench.now);
    assert.equal(engine.universes.get(40)[0], 0, 'dark first');
    engine._render(bench.now + 1000);
    assert.ok(engine.universes.has(40));
    engine._render(bench.now + 2500);
    assert.deepEqual([...engine.universes.keys()], [1]);
    assert.deepEqual(terminated, [40]);
    engine.sacnSettings = ShowDefaults.SACN;
    bench.clear();
});

test('an error goes away when sending works again', () => {
    const { stats } = engine.artnet;
    const say = console.error;
    console.error = () => { };
    stats.sent('10.0.0.1', new Error('no route'));
    stats.sent('10.0.0.2', null);
    console.error = say;
    assert.equal(stats.lastError, 'no route');
    stats.sent('10.0.0.1', null);
    assert.deepEqual([stats.lastError, stats.errors, stats.packets], [null, 1, 2]);
    stats._failing.set('10.0.0.3', { message: 'old', at: Date.now() - 5000 });
    assert.equal(stats.lastError, null, 'a node that is not used any more');
});

test('the macro of a light ends when the light is unpatched', () => {
    engine.macros._runs.set(1, { steps: [{ until: bench.now + 40, values: [] }] });
    PatchManager.removeFixture(1);
    engine._render(bench.now);
    assert.equal(engine.macros.running, false);
});

test('Art-Net in as controls: a desk that comes back at zero is heard', () => {
    const heard = [];
    const input = new DmxIn({ onChange() { }, onControl: (id, v) => heard.push([id, Math.round(v * 100)]) });
    input.configure({ enabled: true, routes: [{ from: 0, to: 1, count: 1, mode: 'controls' }] });
    const send = (value) => input.receive(ArtNet.buildArtDmx(0, new Uint8Array(512).fill(value, 0, 1), 1), { address: '10.0.0.9', port: 6454 }, 6454);
    send(200);
    input.tick(Date.now() + 5000);
    send(0);
    assert.deepEqual(heard, [['dmx/0/1', 78], ['dmx/0/1', 0]]);
});

test('Art-Net nodes that answer with the same numbers stay apart', () => {
    const ArtNetNodes = require('../server/artnet-nodes.js');
    const nodes = new ArtNetNodes({ socket: null, boundPort: 6454 });
    clearInterval(nodes._timer);
    const reply = ({ ip, bind = 0, sub = 0 }, from) => {
        const p = ArtNetNodes.header(0x2100, 239);
        ip.split('.').forEach((n, i) => { p[10 + i] = Number(n); });
        p[19] = sub; p[173] = 4; p[211] = bind;
        for (let i = 0; i < 4; i++) { p[174 + i] = 0x80; p[190 + i] = i; }
        nodes._receive(p, { address: from, port: 6454 });
    };
    const list = () => nodes.list().nodes.map(n => [n.ip, n.ports.map(p => p.outputAddress)]);
    reply({ ip: '2.0.0.5', sub: 0 }, '2.0.0.5');
    reply({ ip: '2.0.0.5', sub: 1 }, '2.0.0.5');
    assert.deepEqual(list(), [['2.0.0.5', [0, 1, 2, 3, 16, 17, 18, 19]]]);
    [...nodes.binds.values()][0].seenAt -= 11000;
    assert.deepEqual(list(), [['2.0.0.5', [16, 17, 18, 19]]], 'an address the node does not have any more');
    nodes.binds.clear();
    reply({ ip: '0.0.0.0' }, '192.168.1.31');
    reply({ ip: '0.0.0.0' }, '192.168.1.32');
    assert.deepEqual(list().map(([ip]) => ip), ['192.168.1.31', '192.168.1.32']);
});
