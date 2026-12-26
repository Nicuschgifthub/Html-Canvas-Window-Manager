const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();
const P = bench.playback;

bench.generic('Dimmer', '16 bit', 1, 4);
bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim RGBW', 11, 1);
const dims = () => bench.outs([1, 2, 3, 4], 'Dimmer');
const running = () => [...P.players.values()].map(p => `${p.slot}/${p.cueNo}${p.flashed ? ' flash' : ''}${p.releasing ? ' off' : ''}`);
const cues = (slot, count, settings = {}, changes = {}) => {
    for (let i = 1; i <= count; i++) { bench.run(`${i} At 100`); bench.run(`Store Seq ${slot} Cue ${i} Overwrite`); bench.clear(); }
    Sequences.update(slot, { settings: { tracking: false, ...settings } });
    for (let i = 1; i <= count; i++) Sequences.updateCue(slot, i, changes);
};
test.afterEach(() => { P.releaseAll(); bench.clear(); [1, 2, 3].forEach(slot => Masters.setSequence(slot, 1)); bench.show.memory.sequences = {}; });

test('Flash on a chase shows cue 1 and goes off again', () => {
    cues(1, 4, {}, { trig: 'follow', delay: 0.5 });
    P.flash(1, true, 'a'); bench.wait(1500);
    assert.deepEqual([dims(), running()], [[100, 0, 0, 0], ['1/1 flash']]);
    P.flash(1, false, 'a'); bench.wait(100);
    assert.deepEqual([dims(), running()], [[0, 0, 0, 0], []]);
    bench.run('Go Seq 1'); bench.wait(700);
    assert.deepEqual(running(), ['1/2'], 'the chase itself still runs');
});

test('Go while Flash is held starts with cue 1 and stays on', () => {
    cues(2, 2);
    P.flash(2, true, 'a'); bench.wait(200);
    P.go(2); bench.wait(100);
    assert.deepEqual(running(), ['2/1']);
    P.flash(2, false, 'a'); bench.wait(100);
    assert.deepEqual([dims(), running()], [[100, 0, 0, 0], ['2/1']]);

    cues(3, 1, { wrap: false });
    P.flash(3, true, 'a');
    assert.equal(P.go(3), true, 'one cue without wrap');
    P.flash(3, false, 'a');
    assert.ok(running().includes('3/1'));
});

test('the fader while Flash is held', () => {
    cues(1, 1, { faderStop: true });
    Masters.setSequence(1, 0);
    P.flash(1, true, 'a'); bench.wait(100);
    Masters.setSequence(1, 0.5); bench.wait(100);
    assert.equal(dims()[0], 100);
    P.flash(1, false, 'a'); bench.wait(100);
    assert.deepEqual([dims()[0], running()], [50, ['1/1']], 'the fader is up, so it stays on');

    P.flash(1, true, 'a'); Masters.setSequence(1, 0); bench.wait(3000);
    assert.equal(dims()[0], 100, 'on as long as Flash is held');
    P.flash(1, false, 'a'); bench.wait(100);
    assert.deepEqual([dims()[0], running()], [0, []]);
});

test('Flash after everything was switched off', () => {
    cues(1, 1);
    P.flash(1, true, 'a');
    P.releaseAll();
    assert.equal(P._flashes.size, 0);
    P.flash(1, true, 'a'); bench.wait(50);
    assert.equal(dims()[0], 100);
});

test('Go and Off of a sequence that is covered by another one do not jump', () => {
    const pan = () => bench.out(11, 'Pan')[0];
    [[1, 1, 10], [1, 2, 30], [2, 1, 90]].forEach(([slot, no, at]) => { bench.run(`11 Pan At ${at}%`); bench.run(`Store Seq ${slot} Cue ${no} Overwrite`); bench.clear(); });
    Sequences.updateCue(1, 2, { fade: 4 });
    P.go(1); bench.wait(100); P.go(2); bench.wait(100);
    bench.near(pan(), 90);
    P.go(1); bench.wait(25);
    bench.near(pan(), 90, 2);
    bench.wait(2000);
    bench.near(pan(), 60, 2);
    bench.wait(2500);
    bench.near(pan(), 30);

    P.releaseAll();
    P.go(1); bench.wait(100); P.go(2); bench.wait(100);
    P.off(1);
    const seen = [100, 500, 1000, 1000].map(ms => { bench.wait(ms); return pan(); });
    bench.near(seen, [90, 90, 90, 90]);
    assert.deepEqual(running(), ['2/1']);
});

test('Pause does not stop a sequence that is going off', () => {
    cues(1, 1);
    P.go(1); bench.wait(100); P.off(1); bench.wait(500);
    assert.equal(P.pause(1), false);
    bench.wait(3000);
    assert.deepEqual([dims()[0], running()], [0, []]);
});

test('the light stays when the clock of the computer goes back', () => {
    cues(1, 2, {}, { fade: 2 });
    const { engine } = bench;
    const step = (ms) => { bench.now += ms; engine._frame(); };
    const first = () => { const f = PatchManager.getFixture(1); return Math.round(engine.universes.get(f.universe)[f.address - 1] / 2.55); };
    P.go(1);
    for (let i = 0; i < 100; i++) step(25);
    assert.equal(first(), 100);
    bench.now -= 60000;
    step(25); step(25);
    assert.equal(first(), 100);
    P.go(1);
    for (let i = 0; i < 40; i++) step(25);
    bench.near(first(), 50, 3);
    for (let i = 0; i < 60; i++) step(25);
    assert.equal(first(), 0);
});
