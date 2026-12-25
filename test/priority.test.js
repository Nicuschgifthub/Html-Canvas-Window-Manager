/* The programmer wins against everything: cues, masters, Blackout, another console. Only parked channels stay as they are. */
const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();
const P = bench.playback;

bench.generic('Dimmer', '16 bit', 1, 6);
bench.generic('LED', 'RGB', 11, 2);
bench.generic('LED', 'Dim RGB', 21, 2);
bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 31);
bench.custom(Bench.pixels('Bar', Array.from({ length: 4 }, (_, i) => [i * 0.1, 0])), 41);

const dim = (...fids) => bench.outs(fids, 'Dimmer');
const rgb = (ref) => ['ColorAdd_R', 'ColorAdd_G', 'ColorAdd_B'].map(a => bench.out(ref, a)[0]);
/* Another console that sends the same value on every channel. */
const other = (value, mode = 'replace') => {
    const universes = [...new Set(PatchManager.getAllFixtures().map(f => f.universe))];
    bench.engine.dmxIn = value === null ? null : { apply: (uni) => universes.forEach(u => { const out = uni(u); out.forEach((v, i) => { out[i] = mode === 'replace' ? value : Math.max(v, value); }); }) };
};
const play = (line, seq = 1) => {
    bench.clear();
    bench.run(line);
    bench.run(`Store Seq ${seq} Cue 1 Overwrite`);
    bench.clear();
    P.goto(seq, 1);
    bench.wait(5000);
};
test.beforeEach(() => {
    other(null);
    bench.clear();
    P.releaseAll();
    Object.assign(bench.show.memory, { parked: {}, sequences: {}, executor: {}, effects: [] });
    Effects.notify();
    Programmer.setHighlight(false);
    Programmer.setIsolate(null);
    Programmer.setBlind(false);
    Masters.setGrandMaster(1);
    Masters.setBlackout(false);
    Masters.setProgrammerTime(0);
});

test('Grand Master and Blackout scale the cues, not the programmer', () => {
    play('1 Thru 4 At 80');
    bench.run('1 At 60');
    bench.run('GM At 50');
    assert.deepEqual(dim(1, 2), [60, 40]);
    bench.run('Blackout On');
    assert.deepEqual(dim(1, 2), [60, 0]);
    bench.run('Clear');
    assert.deepEqual(dim(1, 2), [0, 0], 'Clear gives it back');
    bench.run('Blackout Off');
    assert.deepEqual(dim(1, 2), [40, 40]);
});

test('every kind of light, and only what is in the programmer', () => {
    const all = () => [dim(1)[0], rgb(11)[0], dim(21)[0], dim(31)[0], dim(41)[0]];
    bench.run('1 + 11 + 21 + 31 + 41 At Full');
    bench.run('Blackout On');
    assert.deepEqual(all(), [100, 100, 100, 100, 100]);
    bench.clear();
    assert.deepEqual(all(), [0, 0, 0, 0, 0]);

    bench.run('Blackout Off');
    play('11 + 21 At 100');
    bench.run('11 + 21 Red At 100 Green At 0 Blue At 0');
    bench.run('Blackout On');
    assert.deepEqual([rgb(11), dim(21)], [[0, 0, 0], [0]], 'a colour alone does not light up a dark stage');
});

test('its effects and Highlight too', () => {
    Effects.create([{ attribute: 'Dimmer', wave: 'square', low: 1, high: 1 }], [1]);
    bench.run('2');
    Programmer.setHighlight(true);
    bench.run('Blackout On');
    assert.deepEqual(dim(1, 2, 3), [100, 100, 0]);
    other(0);
    assert.deepEqual(dim(1, 2, 3), [100, 100, 0]);
    Programmer.setHighlight(false);
    Effects.releaseAll();
    assert.deepEqual(dim(1, 2, 3), [0, 0, 0]);
});

test('an effect of a cue is not the programmer', () => {
    Effects.create([{ attribute: 'Dimmer', wave: 'square', low: 1, high: 1 }], [1]);
    bench.run('Store Seq 1 Cue 1 Overwrite');
    Effects.releaseAll(); bench.clear();
    P.goto(1, 1); bench.wait(3000);
    assert.deepEqual(dim(1), [100]);
    bench.run('Blackout On');
    assert.deepEqual(dim(1), [0]);
});

test('DMX of another console', () => {
    play('1 + 2 At 50');
    other(255);
    assert.deepEqual(dim(1, 2), [100, 100]);
    bench.run('1 At 20');
    assert.deepEqual(dim(1, 2), [20, 100]);
    other(255, 'highest');
    assert.deepEqual(dim(1, 2), [20, 100], 'also when it is lower');
    bench.run('1 At 0');
    assert.deepEqual(dim(1), [0]);

    other(0);
    bench.run('11 At 60 Red At 100 Green At 50 Blue At 0');
    bench.run('12 At 100');
    assert.deepEqual([rgb(11), rgb(12)], [[60, 30, 0], [100, 100, 100]], 'a dimmer without an address works through the colours');
    bench.run('31 Pan At 30');
    const [pan] = PatchManager.getFixture(31).getChannelsForAttribute('Pan');
    assert.ok(Math.abs(bench.out(31, 'Pan')[0] - FixturePatch.physicalToRaw(pan.functions[0], 30) / 655.35) <= 1);
    assert.deepEqual([bench.out(31, 'Tilt'), dim(31)], [[0], [0]], 'the rest stays with the other console');
});

test('a parked light is the only thing it cannot touch, until it lets go of it', () => {
    bench.run('Park 1 At 30');
    bench.run('1 + 2 At 90');
    Programmer.setHighlight(true);
    assert.deepEqual(dim(1, 2), [30, 100]);
    Programmer.setHighlight(false);
    Effects.create([{ attribute: 'Dimmer', wave: 'square', low: 1, high: 1 }], [1]);
    other(255);
    assert.deepEqual(dim(1, 2), [30, 90]);
    Effects.releaseAll();
    bench.run('Unpark 1');
    assert.deepEqual(dim(1, 2), [90, 90]);
});

test('Solo is a tool of the programmer and still works on it', () => {
    bench.run('1 + 2 At 80');
    bench.run('1');
    Programmer.setIsolate('solo');
    assert.deepEqual(dim(1, 2), [80, 0]);
    bench.run('Blackout On');
    assert.deepEqual(dim(1, 2), [80, 0]);
    other(255);
    bench.run('11 At 40'); bench.run('1 + 11');
    assert.deepEqual([dim(1, 2), rgb(11), rgb(12)], [[80, 0], [40, 40, 40], [0, 0, 0]], 'also lights another console has on');
});

test('a macro is started by hand: over the programmer and another console, not over Park', () => {
    const [ch] = PatchManager.getFixture(1).getChannelsForAttribute('Dimmer');
    const lampOn = (fid) => bench.engine.macros._runs.set(fid, { steps: [{ until: bench.now + 3000, values: [[ch.key, 0]] }] });
    bench.run('Park 3 At 70');
    bench.run('1 At 90');
    other(255);
    [1, 2, 3].forEach(lampOn);
    assert.deepEqual(dim(1, 2, 3), [0, 0, 70]);
    bench.wait(3100);
    assert.deepEqual(dim(1, 2, 3), [90, 100, 70]);
});

test('Blind takes it off the stage, there the masters count again', () => {
    play('1 At 80');
    bench.run('1 At 60');
    bench.run('GM At 50');
    bench.run('Blind');
    assert.deepEqual(dim(1), [40]);
    other(255);
    assert.deepEqual(dim(1), [100]);
    const f = PatchManager.getFixture(1);
    assert.equal(Math.round(bench.engine.preview.get(f.universe)[f.address - 1] / 2.55), 60, 'the preview shows the programmer');
    other(null);
    bench.run('Blind Off');
    assert.deepEqual(dim(1), [60]);
});

test('with a programmer time nothing jumps on the way in and out', () => {
    const steps = (ms, count) => Array.from({ length: count }, () => { bench.wait(ms); return dim(1)[0]; });
    const smooth = (list, from, to) => {
        const all = [from, ...list];
        assert.equal(all.at(-1), to);
        all.slice(1).forEach((v, i) => assert.ok(Math.abs(v - all[i]) <= Math.abs(to - from) * 0.25 + 2, `${all}`));
    };
    play('1 At 80');
    bench.run('GM At 25');
    assert.deepEqual(dim(1), [20]);
    bench.run('Programmer Time 2');
    bench.run('1 At 100');
    assert.deepEqual(dim(1), [20]);
    smooth(steps(200, 11), 20, 100);
    bench.run('Clear');
    assert.deepEqual(dim(1), [100]);
    smooth(steps(200, 11), 100, 20);

    bench.run('GM At 100');
    other(0);
    assert.deepEqual(dim(1), [0]);
    bench.run('1 At 100');
    assert.deepEqual(dim(1), [0]);
    smooth(steps(200, 11), 0, 100);
    bench.run('Clear');
    smooth(steps(200, 11), 100, 0);
});

test('Blackout says which lights stay on', () => {
    assert.equal(bench.run('Blackout On'), 'Blackout on');
    bench.run('Blackout Off');
    bench.run('1 + 2 + 3 At 50'); bench.run('3 At 0'); bench.run('31 Pan At 20');
    assert.equal(bench.run('Blackout On'), 'Blackout on, 2 lights in the programmer stay on');
    bench.run('Blackout Off');
    bench.run('Park 1');
    assert.equal(bench.run('Blackout On'), 'Blackout on, 1 parked light stays as it is, 1 light in the programmer stays on');
    bench.run('Blackout Off');
    bench.run('Clear'); bench.run('Unpark All');
    Effects.create([{ attribute: 'Dimmer', wave: 'sine' }], [4, 5]);
    bench.run('6'); Programmer.setHighlight(true);
    assert.equal(bench.run('Blackout On'), 'Blackout on, 3 lights in the programmer stay on');
    bench.run('Blackout Off');
    Programmer.setBlind(true);
    assert.equal(bench.run('Blackout On'), 'Blackout on');
});
