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
    p.push([0xb0, 7, 127, 7, 0]);
    p.push([0x91, 60]); p.push([0xf8, 100]);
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

        from(0xe0, 0, 64);
        bench.near(Masters.grandMaster * 100, 50);
        assert.deepEqual(rest(100), []);
        from(0xe0, 0, 80);
        assert.deepEqual(rest(250), []);
        assert.deepEqual(rest(100), [[0xe0, 0, 80]], 'exactly where it was let go');
        assert.deepEqual(rest(1000), []);

        from(0x90, 104, 127);
        assert.deepEqual(change(() => Masters.setGrandMaster(0)), []);
        from(0x90, 104, 0);
        assert.deepEqual([rest(100), rest(300)], [[], [[0xe0, 0, 0]]]);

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

test('quick presses of a button with a light', () => {
    bench.show.settings.input = Inputs.clean({ midi: true });
    inputs.configure(bench.show.settings.input);
    clearInterval(inputs.feedback._timer);
    const ran = [];
    const run = inputs._run;
    inputs._run = (line) => ran.push(line);
    try {
        [['programmerKey', { key: 'clear' }], ['programmerKey', { key: 'undo' }], ['command', { line: '1 At 5' }], ['executorKey', { slot: 5, key: 'off' }]].forEach(([type, more], n) => {
            const at = [0x90, 40 + n];
            inputs.assign(`midi/Quick/ch1/note${40 + n}`, { type, ...more });
            for (let i = 0; i < 20; i++) {
                inputs.screenMidi(7, 'Quick', [...at, 127]);
                bench.now += 40; inputs.feedback.tick(bench.now);
                bench.now += 30; inputs.screenMidi(7, 'Quick', [...at, 0]);
                bench.now += 80; inputs.feedback.tick(bench.now);
            }
        });
        assert.deepEqual(ran, ['Key clear', 'Key undo', '1 At 5', 'Seq 5 off'].flatMap(line => Array(20).fill(line)));
    } finally {
        inputs._run = run;
        toScreen.splice(0);
        inputs.configure({});
        bench.show.memory.inputs = {};
        bench.show.settings.input = ShowDefaults.INPUT;
    }
});

test('buttons that only ever send 1', () => {
    const ran = [];
    const run = inputs._run;
    inputs._run = (line) => ran.push(line);
    try {
        inputs.assign('osc/one', { type: 'executorKey', slot: 5, key: 'go' });
        inputs.assign('osc/flash', { type: 'executorKey', slot: 5, key: 'flash' });
        for (let i = 0; i < 3; i++) { bench.now += 1000; inputs.receive('osc/one', 1); inputs.receive('osc/one', 1); }
        for (let i = 0; i < 3; i++) { bench.now += 1000; inputs.receive('osc/flash', 1); }
        [0.6, 0.7, 0.8, 0.9].forEach(v => { bench.now += 200; inputs.receive('osc/one', v); });
        assert.deepEqual(ran, ['Seq 5 go', 'Seq 5 go', 'Seq 5 go', 'Seq 5 Flash on', 'Seq 5 Flash off', 'Seq 5 Flash on'], 'a fader that moves on is no new press');
    } finally {
        inputs._run = run;
        inputs.recent.clear();
        bench.show.memory.inputs = {};
    }
});

test('a small desk only touches the channels it sends', () => {
    const packet = (count, values) => {
        const p = Buffer.alloc(18 + count);
        p.write('Art-Net\0', 0, 'ascii'); p.writeUInt16LE(0x5000, 8); p.writeUInt16LE(4, 14); p.writeUInt16BE(count, 16);
        values.forEach((v, i) => { p[18 + i] = v; });
        return p;
    };
    const from = { address: '10.1.2.3', port: 6454 };
    const u = PatchManager.getFixture(1).universe;
    const at = () => { bench.engine._render(bench.now); return [...bench.engine.universes.get(u)].slice(0, 4); };
    bench.run('1 At 100 Red At 100 Green At 100 Blue At 100'); bench.run('Store Cue 1 Seq 9 Overwrite'); bench.clear();
    bench.playback.goto(9, 1); bench.wait(100);
    inputs.configure({ artnet: { enabled: true, routes: [{ from: 4, to: u, count: 1, mode: 'replace', enabled: true }] } });
    inputs.dmx.receive(packet(2, [10, 20]), from, 6454);
    assert.deepEqual(at(), [10, 20, 255, 255]);

    inputs.configure({ artnet: { enabled: true, routes: [{ from: 4, to: u, count: 1, mode: 'controls', enabled: true }] } });
    inputs.assign('dmx/4/1', { type: 'executorKey', slot: 5, key: 'flash' });
    inputs.assign('dmx/4/2', { type: 'grandMaster' });
    inputs.dmx.receive(packet(2, [255, 128]), from, 6454);
    assert.equal(bench.playback._flashes.has(5), true);
    bench.now += 5000; inputs.dmx.tick(bench.now);
    assert.equal(bench.playback._flashes.has(5), false, 'the desk is gone, the button is let go');
    bench.near(Masters.grandMaster * 100, 50);
    Masters.setGrandMaster(1);
    inputs.configure({});
    bench.show.memory.inputs = {};
    bench.playback.releaseAll();
});

test('a controller that was only unplugged for a moment', { skip: process.platform !== 'linux' }, async () => {
    const until = async (check) => { for (let n = 0; n < 200 && !check(); n++) await new Promise(r => setTimeout(r, 10)); assert.ok(check()); };
    fs.mkdirSync(path.join(dir, 'card6')); fs.writeFileSync(path.join(dir, 'card6', 'id'), 'Short\n');
    const file = path.join(dir, 'midiC6D0');
    execFileSync('mkfifo', [file]);
    inputs.midi.start();
    const device = () => inputs.midi.devices.get('midiC6D0');
    const old = device();
    old.child.kill();
    await until(() => old.child === null);
    inputs.midi._scan();
    assert.ok(device().child);
    inputs.assign('midi/Short/ch1/cc7', { type: 'grandMaster' });
    await fs.promises.writeFile(file, Buffer.from([0xb0, 7, 0]));
    await until(() => Masters.grandMaster === 0);
    Masters.setGrandMaster(1);
    inputs.midi.stop();
    fs.rmSync(file);
    bench.show.memory.inputs = {};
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

test('endless encoders: fan, small functions, times and speeds', () => {
    bench.clear();
    bench.generic('Dimmer', '8 bit', 61, 5);
    bench.generic('Strobe', 'Dim Strobe', 71, 1);
    const refs = [61, 62, 63, 64, 65];
    const turn = (assignment, clicks) => {
        inputs.assign('midi/K/ch1/cc40', { relative: 'twos', ...assignment });
        for (let i = 0; i < Math.abs(clicks); i++) cc(40, clicks > 0 ? 1 : 127);
    };
    bench.run('61 Thru 65 At 50');
    turn(ATTRIBUTE('Dimmer', { mode: 'fan', step: 0.01 }), 20);
    bench.near(bench.outs(refs, 'Dimmer'), [30, 40, 50, 60, 70], 1.1);
    turn(ATTRIBUTE('Dimmer', { mode: 'relative', step: 0.0025 }), -40);
    bench.near(bench.outs(refs, 'Dimmer'), [20, 30, 40, 50, 60], 1.1);

    bench.clear();
    bench.run('61 At 50');
    turn(ATTRIBUTE('Dimmer', { step: 0.0025 }), 40);
    assert.equal(Math.round(Programmer.getAttributeState('Dimmer', [61]).norm * 255), 153, '0.1 of 255 steps');

    const time = { type: 'programmerTime', step: 0.0025 };
    Masters.setProgrammerTime(3);
    turn(time, 40);
    assert.equal(Masters.programmerTime, 4);
    turn(time, -80);
    assert.equal(Masters.programmerTime, 2);
    Masters.setProgrammerTime(0);

    Speed.set('B', 300);
    turn({ type: 'speed', group: 'B', step: 0.005 }, 10);
    assert.equal(Speed.bpm('B'), 312);
    Speed.set('B', 60);
    inputs.assign('midi/K/ch1/cc40', null);
    bench.clear();
});

test('pick up also waits when a fader works relative or as a fan', () => {
    [['relative', 41], ['fan', 42]].forEach(([mode, n]) => {
        bench.clear();
        bench.run('61 At 20'); bench.run('62 At 40'); bench.run('61 Thru 62');
        inputs.assign(`midi/K/ch1/cc${n}`, ATTRIBUTE('Dimmer', { mode, pickup: true }));
        const waits = () => inputs.list().controls.find(c => c.control.endsWith(`cc${n}`)).waits;
        cc(n, 114);
        bench.near(bench.outs([61, 62], 'Dimmer'), [20, 40], 1);
        assert.equal(waits(), true, mode);
        for (let v = 110; v >= 30; v -= 4) cc(n, v);
        assert.equal(waits(), false, mode);
        const [a, b] = bench.outs([61, 62], 'Dimmer');
        if (mode === 'relative') bench.near([a, b], [14, 34], 2); else bench.near([a, b], [56, 4], 3);
        inputs.assign(`midi/K/ch1/cc${n}`, null);
    });
    bench.clear();
});

test('one controller seen by two tabs of one computer counts once', async () => {
    const { settings } = FGMShowHandler.getShowFile(), before = settings.input;
    settings.input = { ...before, midi: true };
    inputs.assign('midi/Twin/ch1/cc1', ATTRIBUTE('Dimmer', { fids: [61], relative: 'twos', step: 0.02 }));
    const level = () => bench.out(61, 'Dimmer')[0];
    const click = (client, address) => inputs.screenMidi(client, 'Twin', [0xb0, 1, 1], address);
    bench.run('61 At 20');
    for (let i = 0; i < 5; i++) { click(91, 'pc'); click(92, 'pc'); }
    bench.near(level(), 30, 1);
    click(93, 'other pc');
    bench.near(level(), 32, 1);
    inputs.clientGone(93);
    click(91, 'pc');
    bench.near(level(), 34, 1);
    click(92, 'pc');
    await new Promise(done => setTimeout(done, 340));
    click(92, 'pc');
    bench.near(level(), 36, 1, 'the first tab sleeps, the second takes over');
    inputs.clientGone(91);
    inputs.clientGone(92);
    inputs.assign('midi/Twin/ch1/cc1', null);
    settings.input = before;
    bench.clear();
});

test('OSC values nobody uses do not take the others with them', () => {
    const pad = (s) => { const b = Buffer.from(`${s}\0`); return Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]); };
    const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatBE(v); return b; };
    const message = (address, types, ...data) => Buffer.concat([pad(address), pad(`,${types}`), ...data]);
    const bundle = (...list) => Buffer.concat([pad('#bundle'), Buffer.alloc(8), ...list.flatMap(m => { const n = Buffer.alloc(4); n.writeUInt32BE(m.length); return [n, m]; })]);
    const fader = message('/a', 'f', f32(0.5)), last = message('/z', 'i', Buffer.from([0, 0, 0, 1]));
    const blob = Buffer.from([0, 0, 0, 5, 1, 2, 3, 4, 5, 0, 0, 0]);
    const others = [['r', Buffer.alloc(4)], ['I'], ['N'], ['t', Buffer.alloc(8)], ['b', blob], ['?']];
    others.forEach(([type, ...data]) => {
        const got = OscIn.parse(bundle(fader, message('/x', type, ...data), last));
        assert.deepEqual([got[0], got.at(-1)], [{ address: '/a', args: [0.5] }, { address: '/z', args: [1] }], type);
    });
    assert.deepEqual(OscIn.parse(message('/x', 'bf', blob, f32(0.25))), [{ address: '/x', args: [null, 0.25] }]);
    assert.deepEqual(OscIn.parse(message('/go', 'I')), [{ address: '/go', args: [] }]);
});
