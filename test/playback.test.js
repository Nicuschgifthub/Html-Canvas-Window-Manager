const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();
const P = bench.playback;

bench.generic('Dimmer', '16 bit', 1, 4);
bench.generic('LED', 'RGB', 11, 2);
bench.generic('LED', 'Dim RGB', 21);
bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 31);
bench.custom(Bench.pixels('Bar', Array.from({ length: 16 }, (_, i) => [i * 0.1, 0])), 41);

const dim = (fid = 1) => bench.out(fid, 'Dimmer')[0];
const store = (seq, no, line, changes = null) => {
    bench.clear();
    bench.run(line);
    bench.run(`Store Seq ${seq} Cue ${no} Overwrite`);
    if (changes) Sequences.updateCue(seq, no, changes);
    bench.clear();
};
const player = (slot = 1) => P.players.get(slot);
test.beforeEach(() => {
    bench.clear();
    P.releaseAll();
    bench.show.memory.sequences = {};
    bench.show.memory.executor = {};
    Masters.setGrandMaster(1);
    Masters.setBlackout(false);
});

test('renumber and delete cues of a running sequence', () => {
    store(1, 1, '1 Full'); store(1, 2, '1 At 50'); store(1, 3, '1 At 20'); store(1, 5, '1 At 80');
    P.goto(1, 3);
    Sequences.updateCue(1, 3, { no: 4 });
    assert.deepEqual([dim(), player().cueNo], [20, 4]);
    Sequences.updateCue(1, 4, { no: 1.5 });
    assert.deepEqual([dim(), player().cueNo, player().index], [20, 1.5, 1]);
    Sequences.updateCue(1, 1.5, { no: 3 });
    Sequences.updateCue(1, 2, { no: 2.5 });
    assert.deepEqual([dim(), player().cueNo], [20, 3]);

    Sequences.removeCue(1, 3);
    assert.deepEqual([dim(), P.runtimeJSON()[1].held, P.runtimeJSON()[1].nextNo], [20, true, 5], 'the look stays');
    Sequences.updateCue(1, 1, { name: 'x' });
    P.presetsChanged();
    assert.equal(dim(), 20, 'also after other changes');
    Sequences.updateCue(1, 5, { no: 3 });
    assert.equal(dim(), 20, 'and when another cue gets its number');
    P.go(1);
    assert.deepEqual([dim(), player().cueNo, player().held], [80, 3, false]);
    Sequences.removeCue(1, 3);
    P.back(1);
    assert.deepEqual([dim(), player().cueNo], [50, 2.5]);
    P.goto(1, 1);
    Sequences.removeCue(1, 1);
    assert.deepEqual([dim(), P.back(1)], [100, false]);
    store(1, 1, '1 At 30');
    assert.deepEqual([dim(), player().held], [30, false], 'stored again: shown');
    P.off(1);
    bench.wait(5000);
    assert.equal(P.players.size, 0);
});

test('copy, move and delete cues of a running sequence', () => {
    for (let i = 1; i <= 6; i++) store(1, i, `1 At ${i * 10}`);
    const now = () => [dim(), player().cueNo, player().held, P.runtimeJSON()[1].nextNo];
    P.goto(1, 4);
    bench.run('Move Cue 3 Thru 6 At 4');
    assert.deepEqual([now(), Sequences.get(1).cues.map(c => c.no)], [[40, 5, false, 6], [1, 2, 4, 5, 6, 7]], 'the running cue keeps running');
    bench.run('Move Cue 5 At 1.5');
    assert.deepEqual(now(), [40, 1.5, false, 2]);
    bench.run('Copy Cue 1.5 At 1.7');
    assert.deepEqual(now(), [40, 1.5, false, 1.7]);
    bench.run('Move Cue 1.5 At 3 Seq 2');
    assert.deepEqual([now(), Sequences.get(2).cues[0].no], [[40, 1.5, true, 1.7], 3], 'in another sequence: the look is held');
    bench.run('Copy Cue 2 At 1.5');
    assert.deepEqual(now().slice(0, 3), [40, 1.5, true], 'a copy in its place does not change the stage');
    P.go(1);
    assert.deepEqual(now(), [20, 1.5, false, 1.7]);
    bench.run('Delete Cue 1 Thru 6');
    assert.deepEqual(now(), [20, 1.5, true, 7]);
    P.go(1);
    assert.deepEqual(now(), [60, 7, false, null]);
});

test('editing the list starts nothing', () => {
    const cues = () => { ['Full', 'At 50', 'At 20', 'At 80'].forEach((level, i) => store(1, i + 1, `1 ${level}`, i === 2 ? { trig: 'follow' } : null)); };
    const running = (ms = 1000) => { bench.wait(ms); return [dim(), player().cueNo]; };
    cues();
    bench.run('Seq 1 Go'); bench.wait(5000);
    Sequences.updateCue(1, 2, { trig: 'follow' });
    assert.deepEqual(running(), [100, 1], 'the next cue is on Follow now');
    Sequences.updateCue(1, 2, { trig: 'go' });
    bench.run('Delete Cue 2');
    assert.deepEqual(running(), [100, 1], 'the Go cue in between is gone');
    bench.run('Move Cue 3 At 9'); bench.run('Copy Cue 9 At 2');
    assert.deepEqual(running(), [100, 1], 'a Follow cue comes in');
    P.pause(1); bench.wait(3000);
    Sequences.updateCue(1, 2, { delay: 1 });
    P.pause(1);
    assert.deepEqual(running(), [100, 1]);
    bench.run('Seq 1 Goto 1');
    assert.deepEqual(running(), [20, 2], 'the next time it follows');

    cues();
    Sequences.updateCue(1, 2, { trig: 'follow' }); Sequences.updateCue(1, 1, { delay: 5 });
    bench.run('Seq 1 Goto 1'); bench.wait(2000);
    bench.run('Copy Cue 4 At 7');
    assert.deepEqual(running(), [100, 1]);
    bench.run('Delete Cue 2');
    assert.deepEqual(running(), [100, 1]);
    assert.deepEqual(running(1100), [20, 3], 'what is waiting goes on waiting');
});

test('everything off at once', () => {
    store(1, 1, '1 Full'); store(2, 1, '2 Full'); store(3, 1, '3 Full');
    ['Seq 1 Go', 'Seq 2 Go'].forEach(line => bench.run(line));
    assert.equal(bench.run('Off All'), '2 sequences off');
    bench.wait(3000);
    assert.deepEqual([dim(1), dim(2), P.players.size], [0, 0, 0]);
    assert.equal(bench.error('Off All'), 'No sequence is on');
});

test('new timing counts from the next Go', () => {
    store(1, 1, '1 Full'); store(1, 2, '1 At 0');
    P.goto(1, 1);
    Sequences.updateCue(1, 1, { fade: 10, time: 20 });
    assert.equal(dim(), 100);
    P.goto(1, 1);
    assert.deepEqual([player().fade, player().time], [10000, 20000]);
    P.release(1);
    Sequences.updateCue(1, 1, { time: 0 });
    P.goto(1, 1);
    bench.wait(5000);
    bench.near(dim(), 50);
    Sequences.updateCue(1, 1, { fade: 20 });
    bench.near(dim(), 50);

    P.release(1);
    Sequences.updateCue(1, 1, { fade: 0, delay: 5 });
    Sequences.updateCue(1, 2, { trig: 'follow' });
    P.goto(1, 1);
    assert.equal(player().nextAt - player().goAt, 5000);
    Sequences.updateCue(1, 1, { delay: 8 });
    assert.equal(player().nextAt - player().goAt, 8000);
    bench.wait(8100);
    assert.equal(player().cueNo, 2);
});

test('several sequences on one light', () => {
    const state = () => [dim(31), bench.out(31, 'Pan')[0]];
    store(1, 1, '31 At 80 Pan At 100 %'); store(2, 1, '31 At 40 Pan At 0 %');
    bench.run('Seq 1 Go');
    assert.deepEqual(state(), [80, 100]);
    bench.run('Seq 2 Go');
    assert.deepEqual(state(), [80, 0], 'highest dimmer, last position');
    bench.run('Seq 1 At 25');
    assert.deepEqual(state(), [40, 0]);
    bench.run('Seq 1 At 100'); bench.run('Seq 2 Off'); bench.wait(3000);
    assert.deepEqual(state(), [80, 100]);
    bench.run('31 At 10');
    assert.equal(dim(31), 10, 'the programmer wins');
    bench.clear();

    Sequences.updateCue(2, 1, { fade: 2 });
    bench.run('Seq 2 Go');
    bench.near(state()[1], 100);
    bench.wait(1000);
    bench.near(state()[1], 50, 3);
    bench.wait(1100);
    assert.equal(state()[1], 0);
});

test('flash and executor faders', () => {
    store(1, 1, '1 At 80');
    bench.run('Seq 1 Go'); bench.run('Seq 1 At 50');
    bench.near(dim(), 40);
    bench.run('Seq 1 Flash on', 1); bench.run('Seq 1 Flash on', 2); bench.run('Seq 1 Flash off', 1);
    assert.equal(dim(), 80, 'the second screen still holds it');
    P.releaseFlashes(2);
    bench.near(dim(), 40);
    bench.run('Seq 1 Off'); bench.wait(3000);
    bench.run('Seq 1 Flash on');
    assert.equal(dim(), 80);
    bench.run('Seq 1 Flash off');
    assert.deepEqual([dim(), P.players.size], [0, 0]);

    bench.run('Seq 1 At 0'); bench.run('Seq 1 At 30');
    assert.deepEqual([P.players.size, dim()], [1, 24], 'a fader that leaves zero starts it');
    bench.run('Seq 1 At 0');
    assert.equal(P.players.size, 1);
    Sequences.update(1, { settings: { faderStop: true } });
    bench.run('Seq 1 At 50'); bench.run('Seq 1 At 0'); bench.wait(3000);
    assert.equal(P.players.size, 0);
    Sequences.update(1, { settings: { faderStart: false } });
    bench.run('Seq 1 At 100');
    assert.equal(P.players.size, 0);

    Mapping.set('1.001', { type: 'executor', slot: 1 });
    bench.run('Fader 1.001 At value 0.5');
    Pools.move(GLOBAL_TYPES.POOLS.TYPES.SEQUENCE, 1, GLOBAL_TYPES.POOLS.TYPES.SEQUENCE, 7);
    assert.deepEqual([Mapping.get('1.001').slot, Masters.sequence(7), Masters.sequence(1)], [7, 0.5, 1]);
});

test('grand master and blackout reach every kind of light', () => {
    const all = () => [dim(1), bench.out(11, 'ColorAdd_R')[0], dim(21), dim(31), dim(41)];
    store(1, 1, '1 + 11 + 21 + 31 + 41 At Full');
    P.goto(1, 1); bench.wait(3000);
    assert.deepEqual(all(), [100, 100, 100, 100, 100]);
    bench.run('GM At 50');
    bench.near(all(), [50, 50, 50, 50, 50]);
    assert.equal(bench.out('41.1', 'ColorAdd_R')[0], 100, 'pixels under a master are not dimmed twice');
    bench.run('Blackout');
    assert.deepEqual(all(), [0, 0, 0, 0, 0]);
    bench.run('Blackout off'); bench.run('GM Full');
    assert.deepEqual(all(), [100, 100, 100, 100, 100]);
});

test('lights without a dimmer', () => {
    assert.equal(bench.out(11, 'ColorAdd_R')[0], 0, 'dark after patching');
    bench.run('11 At 20');
    bench.near(bench.out(11, 'ColorAdd_R'), [20]);
    bench.run('11 At 40'); bench.run('Store Dimmer 1 Overwrite');
    bench.clear();
    bench.run('11 Dimmer 1');
    bench.near(bench.out(11, 'ColorAdd_R'), [40]);
    store(3, 1, '11 Red Full At Full');
    bench.run('Seq 3 Go'); bench.run('Seq 3 At 30');
    bench.near(bench.out(11, 'ColorAdd_R'), [30]);
    assert.deepEqual([31, 41].map(fid => PatchManager.getFixture(fid).virtualDimmers.length), [0, 16]);
});

test('effects in cues', () => {
    const refs = ['41.1', '41.2', '41.3', '41.4'];
    const px = () => bench.outs(refs, 'ColorAdd_R').join();
    const lit = () => bench.outs(refs, 'ColorAdd_R').filter(v => v === 100).length;
    const [effect] = Effects.create([{ name: 'Chase', attribute: 'Dimmer', wave: 'square', bpm: 60, spread: 1, duty: 0.5 }], refs, {});
    bench.run('Store Seq 4 Cue 1');
    const [stored] = Sequences.getCue(4, 1).effects;
    assert.deepEqual([stored.fids, stored.def.name, Sequences.getCue(4, 1).values.length], [refs, 'Chase', 0]);
    bench.wait(130);
    const before = px();
    bench.run('Seq 4 Go');
    assert.equal(px(), before, 'no jump when the cue takes over');
    bench.run('Clear');
    assert.equal(px(), before);
    assert.deepEqual([P.hasEffects(), P.hasRunning(bench.now)], [true, false]);
    bench.wait(500);
    assert.ok(px() !== before && lit() === 2);
    Effects.update(effect.id, { high: 0.5 });
    assert.equal(Math.max(...bench.outs(refs, 'ColorAdd_R')), 50, 'a change of the effect is live');
    Effects.update(effect.id, { high: 1 });
    bench.clear();
    P.presetsChanged();
    assert.deepEqual([Effects.get(effect.id), lit()], [null, 2], 'the cue has its own copy');

    store(4, 2, '41.1 Thru 41.4 At 30', { fade: 2 });
    bench.run('Seq 4 Go'); bench.wait(1000);
    assert.ok(bench.outs(refs, 'ColorAdd_R').every(v => (v >= 13 && v <= 17) || (v >= 63 && v <= 67)), px());
    bench.wait(1200);
    assert.deepEqual([px(), P.hasEffects()], ['30,30,30,30', false]);
});

test('merging into a cue with an effect', () => {
    const lights = () => Sequences.getCue(5, 1).effects.map(e => e.fids);
    const [wave] = Effects.create([{ name: 'Wave', attribute: 'Dimmer', wave: 'sine' }], ['41.1', '41.2', '41.3'], {});
    bench.run('Store Seq 5 Cue 1');
    bench.clear();
    bench.run('41.2 At 50'); bench.run('Store Seq 5 Cue 1 Merge');
    assert.deepEqual(lights(), [['41.1', '41.3']]);
    PatchManager.updateFixture(41, { fid: 51 });
    assert.deepEqual(lights(), [['51.1', '51.3']]);
    PatchManager.updateFixture(51, { fid: 41 });
    Sequences.removeEffect(5, 1, wave.id);
    assert.deepEqual(lights(), []);
});

test('a relative effect moves around the stored position', () => {
    Effects.create([{ name: 'Circle', attribute: 'Pan', wave: 'sine', mode: 'relative', size: 0.2, bpm: 60, spread: 0 }], [31], {});
    bench.run('31 Pan At 50 %'); bench.run('Store Seq 6 Cue 1');
    bench.clear();
    bench.run('Seq 6 Go');
    const pans = Array.from({ length: 20 }, () => { bench.wait(50); return bench.out(31, 'Pan')[0]; });
    assert.ok(Math.min(...pans) >= 39 && Math.max(...pans) <= 61 && Math.max(...pans) - Math.min(...pans) > 15, pans.join());
});
