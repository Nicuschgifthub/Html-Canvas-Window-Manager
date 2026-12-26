const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();

bench.generic('Dimmer', '16 bit', 101, 4);
bench.generic('LED', 'RGB', 201, 2);
bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 301, 2);
bench.custom(Bench.pixels('Bar', [[0, 0], [1, 0], [2, 0]]), 401);

const fresh = () => {
    bench.show.memory.parked = {};
    bench.show.memory.sequences = {};
    bench.playback.releaseAll();
    bench.clear();
    Programmer.setHighlight(false);
    Programmer.setIsolate(null);
    Programmer.setBlind(false);
    Masters.setGrandMaster(1);
    Masters.setBlackout(false);
};
const dim = (...fids) => bench.outs(fids, 'Dimmer');
const rgb = (ref) => ['ColorAdd_R', 'ColorAdd_G', 'ColorAdd_B'].map(a => bench.out(ref, a)[0]);

test('a parked light stays as it was, cues, Clear and Blackout do not touch it', () => {
    fresh();
    bench.run('101 Thru 104 At 60');
    bench.run('Store Cue 1');
    assert.equal(bench.run('101 Park'), '1 light · 1 light parked');
    bench.run('Clear');
    assert.deepEqual(dim(101, 102), [60, 0]);
    bench.run('101 + 102 At 20');
    assert.deepEqual(dim(101, 102), [60, 20]);
    bench.run('Go');
    bench.run('GM At 50');
    assert.deepEqual(dim(101, 102, 103), [60, 20, 30]);
    assert.equal(bench.run('Blackout'), 'Blackout on, 1 parked light stays as it is, 1 light in the programmer stays on');
    assert.deepEqual(dim(101, 102, 103), [60, 20, 0]);
    bench.run('Blackout Off');
    assert.equal(bench.run('Unpark 101'), '1 light not parked any more');
    assert.deepEqual(dim(101, 102), [20, 20], 'the programmer has it again');
    assert.deepEqual(bench.show.memory.parked, {}, 'nothing is left behind');
    assert.equal(bench.run('Unpark All'), 'Nothing was parked');
});

test('what goes out now is what is held: a dimmed stage, not Highlight, Solo or a value on its way', () => {
    fresh();
    bench.run('101 At 80');
    bench.run('Store Cue 1');
    bench.run('Clear');
    bench.run('Go');
    bench.wait(3000);
    bench.run('GM At 50');
    bench.run('101 Park');
    bench.run('GM At 100');
    assert.deepEqual(dim(101), [40]);

    bench.run('102 At 30');
    Programmer.setHighlight(true);
    assert.deepEqual(dim(102), [100]);
    bench.run('Park');
    assert.deepEqual(dim(102), [30], 'Highlight does not reach a parked light');
    Programmer.setHighlight(false);
    bench.run('103');
    Programmer.setIsolate('solo');
    assert.deepEqual(dim(101, 102), [40, 30], 'Solo neither');

    fresh();
    Masters.setProgrammerTime(2);
    bench.run('104 At 70 Park');
    Masters.setProgrammerTime(0);
    assert.deepEqual(dim(104), [70]);

    fresh();
    bench.run('101 + 102 At 90');
    bench.run('Store Cue 1');
    bench.run('Clear');
    bench.run('Go');
    bench.wait(3000);
    bench.run('Blackout On');
    assert.equal(bench.run('101 Park'), '1 light · 1 light parked dark, Blackout is on');
    bench.run('102 At 70');
    assert.equal(bench.run('102 Park'), '1 light · 1 light parked', 'the programmer kept it on');
    assert.equal(bench.run('101 + 102 Park'), '2 lights · 2 lights parked, 1 of them dark because Blackout is on');
    bench.run('Blackout Off');
    assert.deepEqual(dim(101, 102), [0, 70]);
});

test('one attribute, a group of them or new values', () => {
    fresh();
    bench.run('301 At 50 Pan At 20 Tilt At 10');
    assert.equal(bench.run('301 Park Position'), '1 light · Position of 1 light parked');
    bench.run('301 At 80 Pan At -40 Tilt At -40');
    assert.deepEqual([dim(301)[0], Park.attributesOf(301), Park.attributesOf(302)], [80, ['Pan', 'Tilt'], []]);
    const read = (a) => Math.round(FixturePatch.rawToPhysical(PatchManager.getFixture(301).getChannelsForAttribute(a)[0].functions[0], Park.rawOf(301, PatchManager.getFixture(301).getChannelsForAttribute(a)[0].key)));
    assert.deepEqual([read('Pan'), read('Tilt')], [20, 10]);

    assert.equal(bench.run('Park 302 Dimmer At 40'), 'Dimmer 40 % parked');
    assert.deepEqual(Programmer.selection, [301], 'lights behind Park are not selected');
    assert.equal(Programmer.isChannelProgrammed(302, PatchManager.getFixture(302).getChannelsForAttribute('Dimmer')[0].key), false);
    bench.run('302 At 100');
    assert.deepEqual(dim(302), [40]);
    bench.run('Park At + 15');
    assert.deepEqual(dim(302), [55], 'counted from the parked value');

    bench.run('Park 301 Pan At -30 Tilt At 5 Dimmer');
    assert.deepEqual([read('Pan'), read('Tilt'), dim(301)[0]], [-30, 5, 80]);
    assert.equal(bench.run('Unpark 301 Position'), 'Position of 1 light not parked any more');
    assert.deepEqual([Park.attributesOf(301), bench.run('301 Unpark Pan')], [['Dimmer'], '1 light · Pan was not parked']);
    bench.run('101 Thru 104 Park At 0 Thru 90');
    assert.deepEqual(dim(101, 102, 103, 104), [0, 30, 60, 90]);
    bench.run('101 Park Off');
    assert.deepEqual(Park.fids, [102, 103, 104, 301, 302]);
});

test('typing mistakes change nothing', () => {
    fresh();
    assert.match(bench.error('Park'), /Select lights first/);
    assert.match(bench.error('Unpark'), /Unpark All/);
    assert.match(bench.error('101 Park Elephant'), /"Elephant" is not an attribute/);
    assert.match(bench.error('101 Park Pan At 5'), /have no Pan/);
    assert.match(bench.error('101 Unpark Dimmer At 5'), /needs no value/);
    assert.match(bench.error('Park 999'), /no fixture 999/);
    assert.match(bench.error('101 Park 5'), /Type At before the value/);
    assert.match(bench.error('101 Park Dimmer At'), /missing/);
    assert.deepEqual([Park.fids, Programmer.selection], [[], []]);
});

test('lights without a dimmer channel: the whole light stays, a parked colour follows the dimmer', () => {
    fresh();
    bench.run('201 + 202 At 50 Red At 100 Green At 40 Blue At 0');
    assert.deepEqual(rgb(201), [50, 20, 0]);
    bench.run('201 Park');
    bench.run('202 Park Color');
    assert.equal(Park.attributesOf(201), null, 'the whole light');
    bench.run('Clear');
    bench.run('GM At 50');
    assert.deepEqual(rgb(201), [50, 20, 0]);
    bench.run('202 At 100 Red At 0 Blue At 100');
    assert.deepEqual(rgb(202), [100, 40, 0], 'its colour at the 100 % of the programmer');
    bench.run('Blackout On');
    assert.deepEqual([rgb(201), rgb(202)], [[50, 20, 0], [100, 40, 0]]);
    bench.run('Clear');
    assert.deepEqual([rgb(201), rgb(202)], [[50, 20, 0], [0, 0, 0]]);
});

test('one child of a light', () => {
    fresh();
    bench.run('401 At 100 Red At 0 Green At 0 Blue At 0');
    bench.run('401.2 Red At 100');
    bench.run('401.2 Park');
    assert.deepEqual([Park.isParked('401.2'), Park.isParked('401.1'), Park.isParked(401)], [true, false, true]);
    bench.run('401 Red At 0 Green At 50');
    assert.deepEqual([rgb('401.1'), rgb('401.2')], [[0, 50, 0], [100, 0, 0]]);
    bench.run('401.1 Unpark');
    assert.deepEqual(Park.fids, [401]);
    bench.run('401 Unpark');
    assert.deepEqual(Park.fids, []);
    bench.run('401 Park');
    bench.run('401 Unpark Dimmer');
    assert.ok(!Park.attributesOf(401).includes('Dimmer'), 'the hidden dimmers of the pixels too');
});

test('renumber, swap the type, unpatch', () => {
    fresh();
    bench.run('Park 101 At 25');
    bench.run('Park 102 At 75');
    bench.run('Renumber 101 + 102 At 111');
    assert.deepEqual([Park.fids, dim(111, 112)], [[111, 112], [25, 75]]);
    PatchTools.renumber([111, 112], 112);
    assert.deepEqual([Park.fids, dim(112, 113)], [[112, 113], [25, 75]]);
    PatchTools.renumber([112, 113], 101);

    const led = PatchManager.addType(GenericTypes.create('LED'));
    PatchTools.swapType([102], led, 'Dim RGB');
    bench.run('102 At 0');
    bench.near(dim(102), [75]);
    PatchManager.removeFixture(102);
    assert.deepEqual([Park.fids, Object.keys(bench.show.memory.parked)], [[101], ['101']], 'a new 102 is not parked');
    bench.generic('Dimmer', '16 bit', 102, 1);
    assert.deepEqual(dim(102), [0]);
});

test('a parked dimmer without a channel of its own is stronger than DMX from another console', () => {
    fresh();
    bench.generic('LED', 'RGB', 951, 1);
    const { universe } = PatchManager.getFixture(951);
    bench.engine.dmxIn = { apply: (uni) => uni(universe).fill(255) };
    bench.near(bench.out(951, 'ColorAdd_R'), [100]);
    bench.run('Park 951 Dimmer At 0');
    bench.near(bench.out(951, 'ColorAdd_R'), [0]);
    bench.run('Unpark 951');
    bench.near(bench.out(951, 'ColorAdd_R'), [100]);
    bench.engine.dmxIn = null;
});

test('macros, DMX from another console and moves in the dark leave parked channels alone', () => {
    fresh();
    const { universe } = PatchManager.getFixture(101);
    bench.run('Park 101 At 50');
    bench.engine.dmxIn = { apply: (uni) => uni(universe).fill(255) };
    assert.deepEqual(dim(101, 103), [50, 100]);
    bench.engine.dmxIn = null;

    const f = PatchManager.getFixture(101), [ch] = f.getChannelsForAttribute('Dimmer');
    bench.engine.macros._runs.set(101, { steps: [{ until: bench.now + 5000, values: [[ch.key, 65535]] }] });
    assert.deepEqual(dim(101), [50]);
    bench.engine.macros.reset();

    const zero = (fid) => { const l = PatchManager.getFixture(fid), [c] = l.getChannelsForAttribute('Dimmer'); return bench.playback._isZero({ key: `${fid}\t${c.key}`, ch: c }, new Set()); };
    assert.deepEqual([zero(301), zero(101), zero(103)], [true, false, true]);
    bench.run('Park 103 At 0');
    bench.run('103 At 100');
    assert.equal(zero(103), true, 'parked dark is dark');
});

test('Blind shows parked lights as they are, cues do not store them', () => {
    fresh();
    bench.run('Park 101 At 35');
    Programmer.setBlind(true);
    bench.run('101 + 103 At 90');
    bench.engine._render(bench.now);
    const shown = (fid) => { const { universe } = PatchManager.getFixture(fid); const [ch] = PatchManager.getFixture(fid).getChannelsForAttribute('Dimmer'); return Math.round(bench.engine.preview.get(universe)[PatchManager.getFixture(fid).getChannelAddresses(ch)[0].address - 1] / 2.55); };
    assert.deepEqual([shown(101), shown(103)], [35, 90]);
    Programmer.setBlind(false);
    bench.run('Store Cue 1');
    assert.deepEqual(Math.round(Sequences.getCue(1, 1).values.find(v => v.fid === 101).raw / 655.35), 90);
});

test('the keys', () => {
    fresh();
    Pools.disarm();
    bench.asked = null;
    Mapping.programmerKey('park');
    assert.match(Pools.currentMessage(), /select lights first/);
    bench.run('101 At 45');
    Mapping.programmerKey('park');
    assert.deepEqual([Pools.currentMessage(), Park.fids, Mapping.keyIsOn('park'), Mapping.keyIsOn('unpark')], ['1 light parked', [101], true, false]);
    Mapping.programmerKey('blackout');
    assert.match(Pools.currentMessage(), /Blackout: 1 parked light stays as it is/);
    Mapping.programmerKey('blackout');
    Programmer.clearSelection();
    Mapping.programmerKey('unpark');
    assert.deepEqual([bench.asked, Park.fids], [{ action: 'parked' }, [101]], 'without a selection they show the list');
    bench.run('102');
    Mapping.programmerKey('unpark');
    assert.match(Pools.currentMessage(), /are not parked/);
    bench.run('101');
    Mapping.programmerKey('unpark');
    assert.deepEqual([Park.fids, Mapping.keyIsOn('park')], [[], false]);
});
