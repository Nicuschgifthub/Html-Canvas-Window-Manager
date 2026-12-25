/* Cue times that run over the lights: "0 Thru 2" starts one light after the other. */
const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();
const P = bench.playback;

bench.generic('Dimmer', '16 bit', 1, 5);
bench.generic('LED', 'Dim RGB', 21);
bench.custom(Bench.pixels('Bar', [[0, 0], [0.1, 0], [0.2, 0], [0.3, 0], [0.4, 0]]), 41);

const ALL = [1, 2, 3, 4, 5];
const dims = () => bench.outs(ALL, 'Dimmer');
const store = (no, line, more = '') => { bench.clear(); bench.run(line); bench.run(`Store Cue ${no} Seq 1 Overwrite ${more}`); bench.clear(); };
const cue = (no) => Sequences.getCue(1, no);

test.beforeEach(() => {
    bench.clear();
    P.releaseAll();
    bench.show.memory.sequences = {};
    bench.show.memory.fixtureGrid = {};
});

test('typed times', () => {
    const p = (text) => SequencesCore.parseTime(text);
    assert.deepEqual([p('2'), p('0 Thru 2'), p('1,5 thru .5 s'), p('3-1'), p('0 > 4')], [[2, 2], [0, 2], [1.5, 0.5], [3, 1], [0, 4]]);
    assert.deepEqual([p(''), p('x'), p('1 Thru'), p('4000')], [null, null, null, null]);
    store(1, '1 Thru 5 Full', 'Time 0 Thru 4 Fade 1');
    assert.deepEqual([cue(1).time, cue(1).timeTo, cue(1).fade, cue(1).fadeTo], [0, 4, 1, undefined]);
    assert.equal(bench.run('Cue 1 Seq 1 Fade 2 Thru 0 Delay 3'), 'Seq 1 cue 1: fade 2 Thru 0 s, delay 3 s');
    bench.run('Cue 1 Seq 1 Time 3 Fade 2 Thru 2');
    assert.deepEqual([cue(1).time, 'timeTo' in cue(1), cue(1).fade, 'fadeTo' in cue(1)], [3, false, 2, false]);
    assert.match(bench.error('Cue 1 Seq 1 Delay 0 Thru 2'), /Time 0 Thru 2/);
    assert.match(bench.error('Cue 9 Seq 1 Fade 2'), /no cue 9/);
    assert.equal(P.players.size, 0, 'setting a time does not start the cue');
});

test('one light after the other', () => {
    store(1, '1 Thru 5 Full', 'Time 0 Thru 4 Fade 2');
    P.go(1);
    bench.wait(1000);
    bench.near(dims(), [50, 0, 0, 0, 0]);
    bench.wait(2000);
    bench.near(dims(), [100, 100, 50, 0, 0]);
    assert.equal(P.runtimeJSON()[1].phase, 'fade');
    bench.wait(2900);
    assert.equal(P.runtimeJSON()[1].fading, true, 'the cue is done with its last light');
    bench.wait(200);
    bench.near(dims(), [100, 100, 100, 100, 100]);
    assert.equal(P.runtimeJSON()[1].fading, false);
});

test('backwards, an own fade for every light and a first wait', () => {
    store(1, '1 Thru 5 Full', 'Time 5 Thru 1 Fade 1 Thru 5');
    P.go(1);
    bench.wait(900);
    assert.equal(P.runtimeJSON()[1].phase, 'time');
    bench.wait(2600);
    bench.near(dims(), [0, 0, 100 * 0.5 / 3, 100 * 1.5 / 4, 50]);
    bench.wait(2600);
    assert.equal(P.runtimeJSON()[1].fading, false);
    bench.near(dims(), [100, 100, 100, 100, 100]);
});

test('the next cue follows the last light', () => {
    store(1, '1 Thru 5 Full', 'Time 0 Thru 2 Fade 1 Delay 1');
    store(2, '1 Thru 5 At 0');
    Sequences.updateCue(1, 2, { trig: 'follow' });
    P.go(1);
    bench.wait(3900);
    assert.equal(P.players.get(1).cueNo, 1);
    bench.wait(200);
    assert.equal(P.players.get(1).cueNo, 2);
});

test('orders: as selected, by the grid, from the middle', () => {
    store(1, '1 Thru 5 Full');
    Programmer.select([4, 2, 5, 1, 3]);
    Sequences.updateCue(1, 1, { time: [0, 4] });
    assert.deepEqual(cue(1).spread, { direction: 'selection', refs: [4, 2, 5, 1, 3] });
    const first = (at) => { P.releaseAll(); P.go(1); bench.wait(at); return ALL.filter((_, i) => dims()[i] > 99); };
    assert.deepEqual([first(50), first(1050), first(3050)], [[4], [2, 4], [1, 2, 4, 5]]);
    Sequences.updateCue(1, 1, { spread: { direction: 'left' } });
    assert.deepEqual([first(50), first(2050)], [[5], [3, 4, 5]]);
    Sequences.updateCue(1, 1, { spread: { direction: 'out' } });
    assert.deepEqual([first(50), first(2050), first(4050)], [[3], [2, 3, 4], ALL]);
    Sequences.updateCue(1, 1, { spread: { direction: 'nonsense', refs: ['x', 2] } });
    assert.deepEqual(cue(1).spread, { direction: 'selection', refs: [2] });
    assert.deepEqual(first(50), [2], 'lights nobody put in order come behind');
});

test('every pixel by itself, their shared dimmer goes first', () => {
    store(1, '41 Full ColorAdd_R At 0', 'Time 0 Thru 4');
    const red = () => bench.out(41, 'ColorAdd_R').map(v => (v ? 1 : 0));
    P.go(1); bench.wait(50);
    assert.deepEqual(red(), [0, 0, 0, 0, 0], 'one light, one time');
    P.releaseAll();
    Sequences.updateCue(1, 1, { spread: { direction: 'selection', pixels: true } });
    P.go(1); bench.wait(50);
    assert.deepEqual([bench.out(41, 'Dimmer'), red()], [[100], [0, 1, 1, 1, 1]]);
    bench.wait(2000);
    assert.deepEqual(red(), [0, 0, 0, 1, 1]);
});

test('a Go in the middle starts every light where it is', () => {
    store(1, '1 Thru 5 Full', 'Time 0 Thru 4 Fade 2');
    store(2, '1 Thru 5 At 0', 'Fade 2');
    P.go(1);
    bench.wait(3000);
    bench.near(dims(), [100, 100, 50, 0, 0]);
    P.go(1);
    bench.wait(1000);
    bench.near(dims(), [50, 50, 25, 0, 0]);
    P.back(1);
    bench.wait(25);
    bench.near(dims(), [51, 50, 25, 0, 0], 2);
    P.pause(1); bench.wait(5000); P.pause(1);
    bench.near(dims(), [51, 50, 25, 0, 0], 2);
    bench.run('Off Seq 1');
    bench.wait(2100);
    assert.deepEqual(dims(), [0, 0, 0, 0, 0]);
});

test('an own fade per attribute group counts for every light', () => {
    store(1, '1 Thru 5 Full', 'Time 0 Thru 4 Fade 9');
    Sequences.updateCue(1, 1, { fades: { Dimmer: 1 } });
    P.go(1);
    bench.wait(1000);
    bench.near(dims(), [100, 0, 0, 0, 0]);
    bench.wait(500);
    bench.near(dims(), [100, 50, 0, 0, 0]);
});

test('effects of a cue start one light after the other', () => {
    bench.run('1 Thru 5 Full');
    Effects.create([{ name: 'Half', attribute: 'Dimmer', wave: 'sine', mode: 'absolute', low: 0.5, high: 0.5 }], ALL);
    bench.run('Store Cue 1 Seq 1 Overwrite Time 0 Thru 4');
    bench.clear();
    P.go(1);
    bench.wait(1050);
    bench.near(dims(), [50, 50, 0, 0, 0]);
});

test('the order goes along when a light is renumbered, cloned or changed', () => {
    store(1, '1 Thru 3 Full');
    Programmer.select([3, 1, 2]);
    Sequences.updateCue(1, 1, { fade: [0, 2] });
    PatchTools.renumber([3], 9);
    assert.deepEqual(cue(1).spread.refs, [9, 1, 2]);
    PatchTools.copyData(1, 4);
    assert.deepEqual(cue(1).spread.refs, [9, 1, 2, 4]);
    PatchManager.removeFixture(9);
    assert.deepEqual([...SequencesCore.lightOrder(cue(1)).keys()], [1, 2, 4]);
});
