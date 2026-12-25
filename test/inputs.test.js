const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();
const CommandEngine = require('../server/command-engine.js');
const Inputs = require('../server/inputs.js');
const { MidiParser } = require('../server/midi-in.js');
const OscIn = require('../server/osc-in.js');

bench.generic('LED', 'Dim RGB', 1, 2);
bench.run('1 Thru 2'); bench.run('At 100'); bench.run('Store Cue 1 Seq 5'); bench.clear();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'midi-'));
const toScreen = [];
const inputs = new Inputs({
    toScreen: (client, msg) => { toScreen.push([client, msg.device, ...msg.data]); return true; },
    run: (line, client) => { const r = CommandEngine.run(line, { client }); assert.ok(r.ok, r.error); },
    begin() { }, changed() { }, invalidate() { }, midi: { dir, cards: dir }
});
bench.engine.dmxIn = inputs.dmx;
test.after(() => { inputs.configure({}); fs.rmSync(dir, { recursive: true, force: true }); });

const ATTRIBUTE = (attribute, more = {}) => ({ type: 'attribute', attribute, ...more });
const cc = (n, v) => inputs.receive(`midi/K/ch1/cc${n}`, v / 127, v);

test('MIDI bytes', () => {
    const got = [];
    const p = new MidiParser(m => got.push([m.control, Math.round(m.value * 100)]));
    p.push([0xb0, 7, 127, 7, 0]);            /* two values with one status */
    p.push([0x91, 60]); p.push([0xf8, 100]); /* a clock in the middle of a note */
    p.push([0x81, 60, 0, 0xe2, 0x7f, 0x7f, 0xf0, 1, 2, 3, 0xf7, 5, 5, 0x90, 1, 0]);
    assert.deepEqual(got, [['ch1/cc7', 100], ['ch1/cc7', 0], ['ch2/note60', 79], ['ch2/note60', 0], ['ch3/bend', 100], ['ch1/note1', 0]]);
});

test('faders and buttons of a controller', () => {
    inputs.assign('midi/K/ch1/cc1', { type: 'executor', slot: 5 });
    inputs.assign('midi/K/ch1/cc2', { type: 'grandMaster', invert: true });
    inputs.assign('midi/K/ch1/note10', { type: 'executorKey', slot: 5, key: 'go' });
    inputs.assign('midi/K/ch1/note11', { type: 'executorKey', slot: 5, key: 'flash' });
    inputs.assign('midi/K/ch1/note12', { type: 'command', line: '2 At 30' });
    cc(1, 64);
    bench.near(Masters.sequence(5) * 100, 50);
    cc(2, 127); assert.equal(Masters.grandMaster, 0);
    cc(2, 0); assert.equal(Masters.grandMaster, 1);

    inputs.receive('midi/K/ch1/note10', 0.2);
    bench.wait(100);
    bench.near(bench.out(1, 'Dimmer'), 50);
    inputs.receive('midi/K/ch1/note10', 0);
    inputs.receive('midi/K/ch1/note11', 1);
    bench.near(bench.out(1, 'Dimmer'), 100);
    inputs.receive('midi/K/ch1/note11', 0);
    bench.near(bench.out(1, 'Dimmer'), 50);

    /* pulled out while the flash button is held */
    inputs.receive('midi/K/ch1/note11', 1);
    inputs.midi.onGone('midi/K/');
    bench.near(bench.out(1, 'Dimmer'), 50);

    inputs.receive('midi/K/ch1/note12', 1);
    bench.near(bench.out(2, 'Dimmer'), 30);
    bench.clear(); bench.run('Seq 5 Off'); bench.wait(3000); Masters.setSequence(5, 1);
});

test('pick up: nothing jumps until the fader passes the value', () => {
    inputs.assign('midi/K/ch1/cc3', { type: 'executor', slot: 5, pickup: true });
    cc(3, 10); cc(3, 60);
    assert.equal(Masters.sequence(5), 1);
    assert.equal(inputs.list().controls.find(c => c.control.endsWith('cc3')).waits, true);
    cc(3, 126); cc(3, 80);
    bench.near(Masters.sequence(5) * 100, 63);
    /* moved on the screen in between */
    Masters.setSequence(5, 0.2);
    cc(3, 78); bench.near(Masters.sequence(5) * 100, 20);
    cc(3, 20); bench.near(Masters.sequence(5) * 100, 16);
    Masters.setSequence(5, 1);
});

test('attributes with a fader and an endless encoder', () => {
    bench.run('1 Thru 2');
    inputs.assign('midi/K/ch1/cc4', ATTRIBUTE('Dimmer'));
    cc(4, 64);
    bench.near(bench.outs([1, 2], 'Dimmer'), [50, 50]);
    bench.run('1 At 20'); bench.run('1 Thru 2');
    inputs.assign('midi/K/ch1/cc5', ATTRIBUTE('Dimmer', { relative: 'twos', step: 0.01 }));
    cc(5, 10);
    bench.near(bench.outs([1, 2], 'Dimmer'), [30, 60]);
    cc(5, 128 - 20);
    bench.near(bench.outs([1, 2], 'Dimmer'), [10, 40]);
    bench.clear();
});

test('OSC', () => {
    const pad = (s) => { const b = Buffer.from(`${s}\0`); return Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]); };
    const float = (v) => { const b = Buffer.alloc(4); b.writeFloatBE(v); return b; };
    const message = Buffer.concat([pad('/1/fader3'), pad(',f'), float(0.25)]);
    const size = Buffer.alloc(4); size.writeUInt32BE(message.length);
    const bundle = Buffer.concat([pad('#bundle'), Buffer.alloc(8), size, message, size, message]);
    assert.deepEqual(OscIn.parse(message), [{ address: '/1/fader3', args: [0.25] }]);
    assert.equal(OscIn.parse(bundle).length, 2);
    assert.throws(() => OscIn.parse(Buffer.from('hello')));

    inputs.assign('osc/1/fader3', { type: 'grandMaster' });
    OscIn.parse(message).forEach(m => inputs._osc(m));
    assert.equal(Masters.grandMaster, 0.25);
    Masters.setGrandMaster(1);
    inputs._osc({ address: '/cmd', args: ['2 At 40'] });
    bench.near(bench.out(2, 'Dimmer'), 40);
    bench.clear();
    inputs.assign('osc/go', { type: 'executorKey', slot: 5, key: 'go' });
    inputs._osc({ address: '/go', args: [] });
    bench.wait(100);
    bench.near(bench.out(2, 'Dimmer'), 100);
    bench.run('Seq 5 Off'); bench.wait(3000);
});

test('Art-Net from another console', () => {
    const packet = (universe, values) => {
        const p = Buffer.alloc(18 + 512);
        p.write('Art-Net\0', 0, 'ascii'); p.writeUInt16LE(0x5000, 8); p.writeUInt16LE(universe, 14); p.writeUInt16BE(512, 16);
        values.forEach((v, i) => { p[18 + i] = v; });
        return p;
    };
    const from = { address: '10.1.2.3', port: 6454 };
    const at = (f) => { bench.engine._render(bench.now); return [...bench.engine.universes.get(f.universe)].slice(f.address - 1, f.address + 1); };
    const f = PatchManager.getFixture(1);
    const route = { from: 4, to: f.universe, count: 1, mode: 'highest', enabled: true };
    inputs.dmx.receive(packet(4, [9, 9]), from, 6454);
    assert.equal(inputs.dmx.list().length, 0, 'off means off');

    inputs.configure({ artnet: { enabled: true, routes: [route] } });
    bench.run('1 At 50'); bench.run('Red At 100'); bench.run('Store Cue 1 Seq 9'); bench.clear();
    bench.playback.goto(9, 1); bench.wait(3000);
    inputs.dmx.receive(packet(4, [100, 0]), from, 6454);
    assert.deepEqual(at(f), [128, 255]);
    inputs.dmx.receive(packet(4, [200, 0]), from, 6454);
    assert.deepEqual(at(f), [200, 255]);
    inputs.dmx.receive(packet(4, [0, 0]), { address: '10.9.9.9', port: 6454 }, 6454);
    assert.deepEqual(at(f), [200, 255], 'a second sender does not disturb the first');

    inputs.configure({ artnet: { enabled: true, routes: [{ ...route, mode: 'replace' }] } });
    assert.deepEqual(at(f), [200, 0]);
    bench.run('1 At 20');
    assert.deepEqual(at(f), [51, 0], 'the programmer wins, but only for what it has');
    bench.clear();
    assert.deepEqual(at(f), [200, 0]);
    bench.now += 5000; inputs.dmx.tick(bench.now);
    assert.deepEqual(at(f), [128, 255], 'the sender stopped');

    inputs.configure({ artnet: { enabled: true, routes: [{ ...route, mode: 'controls' }] } });
    inputs.assign('dmx/4/2', { type: 'executor', slot: 5 });
    inputs.dmx.receive(packet(4, [0, 51]), from, 6454);
    assert.equal(Masters.sequence(5), 0.2);
    assert.deepEqual(at(f), [128, 255]);
    bench.playback.releaseAll();
    bench.clear();
});

test('a controller is found, read and missed when it is pulled out', { skip: process.platform !== 'linux' }, async () => {
    const until = async (check) => { for (let n = 0; n < 200 && !check(); n++) await new Promise(r => setTimeout(r, 10)); assert.ok(check()); };
    fs.mkdirSync(path.join(dir, 'card3'));
    fs.writeFileSync(path.join(dir, 'card3', 'id'), 'nanoKONTROL2\n');
    execFileSync('mkfifo', [path.join(dir, 'midiC3D0')]);
    inputs.assign('midi/nanoKONTROL2/ch1/cc7', { type: 'grandMaster' });
    inputs.midi.start();
    assert.deepEqual(inputs.midi.list(), [{ name: 'nanoKONTROL2', error: null }]);
    await fs.promises.writeFile(path.join(dir, 'midiC3D0'), Buffer.from([0xb0, 7, 0]));
    await until(() => Masters.grandMaster === 0);
    fs.rmSync(path.join(dir, 'midiC3D0'));
    inputs.midi._scan();
    assert.equal(inputs.midi.list().length, 0);
    Masters.setGrandMaster(1);
});

test('motor faders and button lights follow the console', async () => {
    const sent = () => toScreen.splice(0).map(([, , ...bytes]) => bytes);
    const rest = (ms = 60) => { bench.now += ms; inputs.feedback.tick(bench.now); return sent(); };
    const change = (fn) => { fn(); inputs.feedback.changed(); return rest(); };
    const from = (...bytes) => { inputs.screenMidi(7, 'X-Touch  One', bytes); };
    const M = 'midi/X-Touch One/';
    bench.clear(); bench.playback.releaseAll(); Masters.setGrandMaster(1); Masters.setBlackout(false); Masters.setSequence(5, 0.5);
    bench.show.memory.inputs = {
        [`${M}ch1/bend`]: { type: 'grandMaster' }, [`${M}ch2/cc7`]: { type: 'executor', slot: 5, invert: true },
        [`${M}ch1/cc1`]: { type: 'attribute', attribute: 'Dimmer', fids: [1] }, [`${M}ch1/cc2`]: { type: 'attribute', attribute: 'Dimmer', fids: [1], relative: 'twos' },
        [`${M}ch1/note20`]: { type: 'executorKey', slot: 5, key: 'go' }, [`${M}ch1/note21`]: { type: 'programmerKey', key: 'blackout' }, [`${M}ch1/note22`]: { type: 'executorKey', slot: 5, key: 'flash' }
    };
    bench.show.settings.input = Inputs.clean({ midi: true });
    inputs.configure(bench.show.settings.input);
    clearInterval(inputs.feedback._timer);
    try {
        assert.deepEqual(rest(), [], 'nobody is there');
        inputs.screenMidi(7, 'X-Touch  One', []);
        assert.deepEqual(rest(), [[0xe0, 127, 127], [0xb1, 7, 64], [0xb0, 1, 0], [0xb0, 2, 0], [0x90, 20, 0], [0x90, 21, 0], [0x90, 22, 0]], 'everything when it is plugged in');
        assert.equal(toScreen.length, 0);
        assert.deepEqual(rest(), [], 'and then only what changes');

        assert.deepEqual(change(() => bench.run('Go Seq 5')), [[0xb0, 1, 64], [0xb0, 2, 64], [0x90, 20, 127]], 'the dimmer of the cue and the light of Go');
        bench.wait(100);
        assert.deepEqual(change(() => Masters.setGrandMaster(0.25)), [[0xe0, 96, 31]]);
        assert.deepEqual(change(() => Masters.setSequence(5, 1)).slice(0, 1), [[0xb1, 7, 0]], 'inverted');

        /* Somebody moves the fader: no word until it rests, then once. */
        from(0xe0, 0, 64);
        bench.near(Masters.grandMaster * 100, 50);
        assert.deepEqual(rest(100), []);
        from(0xe0, 0, 80);
        assert.deepEqual(rest(250), []);
        assert.deepEqual(rest(100), [[0xe0, 0, 80]], 'exactly where it was let go');
        assert.deepEqual(rest(1000), []);

        /* A finger on the fader holds it, whatever the console does. */
        from(0x90, 104, 127);
        assert.deepEqual(change(() => Masters.setGrandMaster(0)), []);
        from(0x90, 104, 0);
        assert.deepEqual([rest(100), rest(300)], [[], [[0xe0, 0, 0]]]);

        /* A controller that sends back what it gets does not press its own buttons. */
        assert.deepEqual(change(() => Masters.setBlackout(true)), [[0x90, 21, 127]]);
        from(0x90, 21, 127);
        assert.equal(Masters.blackout, true);
        bench.now += 1000;
        from(0x90, 21, 0); from(0x90, 21, 127);
        assert.equal(Masters.blackout, false);
        assert.deepEqual(rest(), [[0x90, 21, 0]]);

        from(0x90, 22, 127);
        assert.deepEqual(rest(), [[0x90, 22, 127]], 'flash burns while it is held');
        bench.now += 500; from(0x90, 22, 0);
        assert.deepEqual(rest(), [[0x90, 22, 0]]);

        inputs.assign(`${M}ch1/note20`, null);
        assert.deepEqual(sent(), [[0x90, 20, 0]], 'a button without a function goes dark');
        inputs.clientGone(7);
        assert.deepEqual(change(() => Masters.setGrandMaster(1)), []);
        inputs.configure(Inputs.clean({ midi: true, feedback: false }));
        assert.equal(inputs.feedback._timer, null);
    } finally {
        inputs.configure({});
        bench.run('Seq 5 Release');
        Masters.setGrandMaster(1); Masters.setBlackout(false); Masters.setSequence(5, 1);
        bench.show.memory.inputs = {};
        bench.show.settings.input = ShowDefaults.INPUT;
    }
});

test('a controller at the console gets its bytes', { skip: process.platform !== 'linux' }, () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'midi-out-'));
    fs.writeFileSync(path.join(out, 'midiC4D0'), '');
    fs.mkdirSync(path.join(dir, 'card4')); fs.writeFileSync(path.join(dir, 'card4', 'id'), 'BCF\n');
    fs.mkdirSync(path.join(dir, 'card5')); fs.writeFileSync(path.join(dir, 'card5', 'id'), 'Keys\n');
    ['midiC4D0', 'midiC5D0'].forEach(f => execFileSync('mkfifo', [path.join(dir, f)]));
    inputs.midi.out = out;
    inputs.midi.start();
    try {
        assert.equal(inputs.midi.send('BCF', [0xb0, 7, 100]), true);
        assert.equal(inputs.midi.send('BCF', [0x90, 1, 127]), true);
        assert.deepEqual([...fs.readFileSync(path.join(out, 'midiC4D0'))], [0xb0, 7, 100, 0x90, 1, 127]);
        assert.deepEqual([inputs.midi.send('Keys', [1]), inputs.midi.send('nobody', [1])], [false, false], 'one that only sends');
    } finally {
        inputs.midi.stop();
        fs.rmSync(out, { recursive: true, force: true });
    }
});
