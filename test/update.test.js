const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();
const P = bench.playback;

bench.generic('LED', 'Dim RGB', 1, 4);
bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 11, 2);
bench.custom(Bench.twin(), 31);
const COLOR = GLOBAL_TYPES.POOLS.TYPES.COLOR;

const dim = (fid) => bench.out(fid, 'Dimmer')[0];
const store = (line, target) => { bench.clear(); line.split('|').forEach(part => bench.run(part)); bench.run(`Store ${target} Overwrite`); bench.clear(); };
const cue = (seq, no, line, changes = null) => { store(line, `Seq ${seq} Cue ${no}`); if (changes) Sequences.updateCue(seq, no, changes); };
const rgb = (fid) => ['ColorAdd_R', 'ColorAdd_G', 'ColorAdd_B'].map(a => bench.out(fid, a)[0]);
const seen = (ref, attribute) => {
    bench.engine._render(bench.now);
    const { universes } = bench.engine;
    bench.engine.universes = bench.engine.preview || universes;
    const target = PatchManager.getTarget(ref);
    const [ch] = target.getChannelsForAttribute(attribute);
    const raw = target.getChannelAddresses(ch).reduce((v, a) => v * 256 + (bench.engine.universes.get(a.universe)?.[a.address - 1] ?? 0), 0);
    bench.engine.universes = universes;
    return Math.round(raw / GDTFParser.maxValue(ch.bytes) * 100);
};

test.beforeEach(() => {
    Programmer.setBlind(false);
    Programmer.setHighlight(false);
    Programmer.setIsolate(null);
    bench.clear();
    P.releaseAll();
    bench.show.memory.sequences = {};
    bench.show.memory.pools = {};
    bench.show.memory.executor = {};
    Masters.setGrandMaster(1);
    Masters.setBlackout(false);
});

test('update writes a value into the cue it comes from', () => {
    cue(1, 1, '1 Thru 2 At 40'); cue(1, 2, '3 At 70'); cue(1, 3, '4 At 10');
    P.goto(1, 3);
    bench.run('1 At 55'); bench.run('3 At 80');
    assert.equal(bench.run('Update'), 'Updated Seq 1 cue 1, Seq 1 cue 2');
    assert.deepEqual([Programmer.hasValues(), bench.outs([1, 2, 3, 4], 'Dimmer')], [false, [55, 40, 80, 10]], 'the look is the same without the programmer');
    P.goto(1, 1);
    assert.deepEqual(bench.outs([1, 2, 3], 'Dimmer'), [55, 40, 0]);
    assert.equal(Sequences.getCue(1, 3).values.length, 1, 'the running cue did not get them');
});

test('update writes a value into the preset it comes from', () => {
    store('1 Thru 2 Red Full Green At 0 Blue At 0', 'Color 3 "Deep"');
    cue(1, 1, '1 Thru 2 Full Color 3'); cue(1, 2, '1 At 50 Color 3');
    P.goto(1, 1);
    bench.run('1 Blue At 60');
    assert.equal(bench.run('Update'), 'Updated Color 3 "Deep" (used in 2 cues)');
    assert.deepEqual([rgb(1), rgb(2)], [[100, 0, 60], [100, 0, 0]]);
    assert.equal(Sequences.getCue(1, 1).values.some(v => v.attribute === 'ColorAdd_B'), false, 'no hard value in the cue');
    P.goto(1, 2);
    assert.deepEqual(rgb(1), [100, 0, 60], 'the other cue has it too');
});

test('update of a preset lights share or borrow', () => {
    store('1 Red Full Green At 0 Blue At 0', 'Color 1');
    cue(1, 1, '1 Thru 4 Full Color 1');
    P.goto(1, 1);
    bench.run('1 Thru 4 Green At 50');
    bench.run('Update');
    assert.deepEqual([1, 2, 3, 4].map(rgb), Array(4).fill([100, 50, 0]));
    assert.deepEqual([...new Set(Pools.getSlot(COLOR, 1).values.map(v => v.fid))], [1], 'the others still use the values of light 1');
    bench.run('3 Green At 0');
    bench.run('Update');
    assert.deepEqual([1, 2, 3, 4].map(rgb), [[100, 50, 0], [100, 50, 0], [100, 0, 0], [100, 50, 0]], 'red of light 3 stays');

    store('1 Red Full Green At 0 Blue At 0', 'Color 2');
    Pools.presetToGlobal(COLOR, 2, 1);
    cue(1, 2, '1 Thru 4 Full Color 2');
    P.goto(1, 2);
    bench.run('1 Thru 2 Blue At 30'); bench.run('Update');
    assert.deepEqual([[1, 2, 3, 4].map(rgb), Pools.getSlot(COLOR, 2).values.length], [Array(4).fill([100, 0, 30]), 0], 'the shared value changed');
    bench.run('1 Blue At 10'); bench.run('+ 2 Blue At 20'); bench.run('1 Blue At 10'); bench.run('Update');
    assert.deepEqual([1, 2, 3].map(rgb), [[100, 0, 10], [100, 0, 20], [100, 0, 30]], 'different values: own ones');
});

test('update with another preset, an effect and values of no cue', () => {
    store('1 Red Full Green At 0 Blue At 0', 'Color 1'); store('1 Red At 0 Green At 0 Blue Full', 'Color 2');
    cue(1, 1, '1 Full Color 1');
    P.goto(1, 1);
    bench.run('1 Color 2');
    assert.equal(bench.run('Update'), 'Updated Seq 1 cue 1');
    assert.deepEqual([rgb(1), Sequences.getCue(1, 1).links.map(l => l.slot)], [[0, 0, 100], [2]]);
    bench.run('1 Red At 5');
    bench.run('Update');
    assert.deepEqual(Pools.getSlot(COLOR, 1).values.find(v => v.attribute === 'ColorAdd_R').raw, 255, 'preset 1 did not change');

    assert.match(bench.error('Update'), /programmer is empty/);
    bench.run('11 At 50');
    assert.match(bench.error('Update'), /no running cue/);
    bench.run('1 At 20');
    assert.match(bench.run('Update'), /Seq 1 cue 1 · 1 value is in no running cue/);
    assert.deepEqual([dim(1), dim(11), Programmer.getEntries().length], [20, 50, 1], 'what has no cue stays in the programmer');

    bench.clear();
    P.off(1);
    bench.run('1 At 30');
    assert.match(bench.error('Update'), /no running cue/, 'a sequence that is off does not count');
});

test('update takes a light out of an effect from this cue on', () => {
    bench.clear();
    Effects.create([{ attribute: 'Dimmer', wave: 'sine' }], [1, 2]);
    bench.run('Store Seq 1 Cue 1');
    bench.clear();
    cue(1, 2, '4 Full');
    P.goto(1, 2);
    assert.ok(P.hasEffects());
    bench.run('1 At 35');
    assert.equal(bench.run('Update'), 'Updated Seq 1 cue 2');
    assert.equal(dim(1), 35);
    assert.equal(Sequences.getCue(1, 1).effects[0].fids.length, 2, 'cue 1 still has it');
});

test('blind keeps the programmer off the stage', () => {
    cue(1, 1, '1 At 40');
    P.goto(1, 1);
    bench.run('1 Full'); bench.run('2 At 70');
    assert.equal(bench.run('Blind'), 'Blind on: the programmer is not on stage');
    assert.deepEqual([bench.outs([1, 2], 'Dimmer'), seen(1, 'Dimmer'), seen(2, 'Dimmer')], [[40, 0], 100, 70]);
    Programmer.setHighlight(true);
    Programmer.setIsolate('solo');
    assert.deepEqual([bench.outs([1, 2], 'Dimmer'), seen(1, 'Dimmer'), seen(2, 'Dimmer')], [[40, 0], 0, 100], 'highlight and solo too');
    Programmer.setHighlight(false);
    Programmer.setIsolate(null);
    Masters.setBlackout(true);
    assert.deepEqual([dim(1), seen(2, 'Dimmer')], [0, 70], 'it can be seen during a blackout');
    Masters.setBlackout(false);
    Effects.create([{ attribute: 'Dimmer', wave: 'square', low: 1, high: 1 }], [3]);
    assert.deepEqual([dim(3), seen(3, 'Dimmer')], [0, 100], 'effects too');
    P.go(1);
    assert.equal(bench.run('Blind Off'), 'Blind off: the programmer is on stage');
    assert.deepEqual([bench.outs([1, 2, 3], 'Dimmer'), bench.engine.preview], [[100, 70, 100], null]);
});

test('blind comes back with the programmer time', () => {
    bench.run('Blind On');
    Programmer.select([1]);
    Programmer.live(() => Programmer.setAttribute('Dimmer', 1));
    dim(1);
    bench.run('Programmer Time 2');
    bench.run('Blind Off');
    assert.equal(dim(1), 0);
    bench.wait(1000);
    bench.near(dim(1), 50, 2);
    bench.wait(1500);
    assert.equal(dim(1), 100);
    bench.run('Programmer Time 0');
});

test('change a cue in blind while another one is on', () => {
    cue(1, 1, '1 At 40'); cue(1, 2, '1 At 80 | 2 At 60'); cue(2, 1, '3 At 90');
    P.goto(1, 1);
    assert.equal(bench.run('Blind Cue 2 Seq 1'), 'Blind: cue 2 of sequence 1');
    assert.deepEqual([bench.outs([1, 2], 'Dimmer'), seen(1, 'Dimmer'), seen(2, 'Dimmer')], [[40, 0], 80, 60]);
    bench.run('1 At + 10');
    assert.deepEqual([dim(1), seen(1, 'Dimmer')], [40, 90], 'counts from the cue that is shown');
    assert.equal(bench.run('Update'), 'Updated Seq 1 cue 2');
    assert.deepEqual([dim(1), seen(1, 'Dimmer')], [40, 90], 'the stage did not change');
    bench.run('4 At 25');
    assert.equal(bench.run('Update'), 'Updated Seq 1 cue 2', 'a new light goes into the cue');
    assert.deepEqual([dim(4), seen(4, 'Dimmer'), Programmer.hasValues()], [0, 25, false]);
    Sequences.updateCue(1, 2, { no: 5 });
    assert.equal(Programmer.blindCue.no, 5);
    P.go(1);
    assert.equal(dim(1), 90);
    assert.match(bench.error('Blind Cue 9'), /no cue 9/);
    assert.equal(bench.run('Blind Seq 2 Cue 1'), 'Blind: cue 1 of sequence 2');
    assert.deepEqual([seen(1, 'Dimmer'), seen(3, 'Dimmer')], [0, 90]);
    Sequences.remove(2);
    assert.deepEqual([!!Programmer.blind, Programmer.blindCue, seen(1, 'Dimmer')], [true, null, 90], 'a deleted cue: blind shows the stage');
});

const pan = (ref) => bench.out(ref, 'Pan')[0];
const black = (seq = 1) => Sequences.update(seq, { settings: { moveInBlack: true } });

test('move in black: dark lights go to the next cue already', () => {
    cue(1, 1, '11 Full Pan At 0 %'); cue(1, 2, '11 At 0', { fade: 2 }); cue(1, 3, '11 Full Pan At 100 % Cyan At 50', { fade: 4 });
    P.goto(1, 1); bench.wait(100);
    P.go(1); bench.wait(3000);
    assert.equal(pan(11), 0, 'not without the setting');
    black();
    P.goto(1, 1); bench.wait(3000);
    assert.equal(pan(11), 0, 'the next cue is dark');
    P.go(1); bench.wait(1900);
    assert.deepEqual([pan(11), dim(11) > 0], [0, true], 'waits until the fade is done');
    bench.wait(600);
    assert.ok(pan(11) > 10 && pan(11) < 90, 'on its way');
    bench.wait(1000);
    assert.deepEqual([pan(11), dim(11), bench.out(11, 'ColorSub_C')[0]], [100, 0, 50]);
    P.go(1);
    bench.wait(500);
    assert.deepEqual([pan(11), dim(11) > 0], [100, true], 'nobody sees it move');
    bench.wait(5000);
    assert.equal(P.hasRunning(bench.now), false, 'nothing to do any more');
});

test('move in black: a light that is lit by something else stays', () => {
    cue(1, 1, '11 At 0 Pan At 0 %'); cue(1, 2, '11 Full Pan At 100 %'); cue(2, 1, '11 At 30');
    black();
    P.goto(2, 1);
    P.goto(1, 1); bench.wait(3000);
    assert.deepEqual([pan(11), dim(11)], [0, 30], 'lit by another sequence');
    P.release(2);
    dim(11); bench.wait(2000);
    assert.equal(pan(11), 100);
    bench.run('11 At 20');
    assert.deepEqual([pan(11), dim(11)], [0, 20], 'lit by the programmer: back at once');
    bench.clear();
    dim(11); bench.wait(2000);
    assert.equal(pan(11), 100);
    Programmer.select([11]);
    Programmer.setHighlight(true);
    assert.equal(pan(11), 0, 'highlighted');
    Programmer.setHighlight(false);
    dim(11); bench.wait(2000);
    bench.run('11 Pan At 25 %');
    assert.equal(pan(11), 25, 'the programmer wins');
    bench.clear();
    dim(11); bench.wait(2000);
    Sequences.updateCue(1, 1, { name: 'x' });
    assert.equal(pan(11), 100, 'an edit does not send it back');
    Sequences.update(1, { settings: { moveInBlack: false } });
    dim(11); bench.wait(100);
    assert.equal(pan(11), 0);
});

test('move in black: heads with their own dimmer, wrap and what never moves', () => {
    cue(1, 1, '31 Full | 31.2 At 0 | 31 Pan At 0 %'); cue(1, 2, '31 Full | 31.1 At 0 | 31.2 Pan At 80 % | 31.1 Pan At 60 %');
    black();
    bench.run('Seq 1 Goto 1'); bench.wait(2500);
    assert.deepEqual([pan('31.1'), pan('31.2')], [0, 80], 'only the dark head moves');
    P.go(1); bench.wait(2500);
    assert.deepEqual([pan('31.1'), pan('31.2')], [0, 80], 'dark now and on in cue 1 again: it waits there');
    Sequences.update(1, { settings: { wrap: false } });
    bench.wait(100);
    assert.equal(pan('31.1'), 60, 'no cue follows');

    cue(2, 1, '1 Red At 0 Green At 0 Blue At 0 At Full'); cue(2, 2, '1 Red Full');
    black(2);
    P.goto(2, 1); bench.wait(2500);
    assert.deepEqual(rgb(1), [0, 0, 0]);
});

test('update, blind and move in black survive an undo and a new show', () => {
    cue(1, 1, '1 At 40');
    bench.run('Blind Cue 1 Seq 1');
    const saved = JSON.parse(JSON.stringify(Programmer.toJSON()));
    bench.show.memory.sequences = {};
    P.refresh();
    assert.deepEqual([!!Programmer.blind, Programmer.blindCue], [true, null]);
    Programmer.loadJSON(null);
    assert.equal(Programmer.blind, null);
    Programmer.loadJSON(saved);
    assert.deepEqual(Programmer.blind, { slot: null, no: null }, 'a show saved in blind opens in blind, nothing jumps on stage');
});

test('merge into a preset that a light only borrows keeps the rest of the colour', () => {
    store('1 Red At 80 Green At 40 Blue At 0', 'Color 1');
    bench.run('1 Thru 4 At 100');
    bench.run('3 Blue At 30');
    bench.run('Store Color 1 Merge');
    bench.clear();
    bench.run('1 Thru 4 At 100');
    bench.run('1 Thru 4 Color 1');
    bench.near([rgb(2), rgb(3)].flat(), [80, 40, 0, 80, 40, 30]);
    bench.clear();
});

test('a light that lends its preset values gets another type', () => {
    bench.generic('LED', 'Dim RGB', 61, 3);
    store('61 Red At 80 Green At 40 Blue At 0', 'Color 2');
    PatchTools.swapType([61], PatchManager.addType(GenericTypes.create('Moving Head')));
    bench.run('62 Thru 63 At 100');
    bench.run('62 Thru 63 Color 2');
    bench.near([rgb(62), rgb(63)].flat(), [80, 40, 0, 80, 40, 0]);
    bench.clear();
});

test('update after the cue that is changed in Blind was deleted', () => {
    cue(1, 1, '1 Thru 2 At 60'); cue(1, 2, '1 Thru 2 At 20');
    bench.run('Seq 1 Go');
    bench.run('Blind Seq 1 Cue 2');
    bench.run('1 At 77');
    Sequences.removeCue(1, 2);
    P.refresh();
    assert.match(bench.error('Update'), /cue 2 of sequence 1.*was deleted/);
    bench.run('Blind Off');
    bench.clear();
    bench.wait(100);
    assert.equal(dim(1), 60);
});

test('an attribute that is switched off leaves no empty light', () => {
    bench.run('11 Pan At 30');
    bench.run('Pan Off');
    assert.equal(Programmer.hasValues(), false);
});
