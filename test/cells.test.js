/* Lights with children (pixels, heads): selecting, programming, presets, grid, output. */
const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();

const line = Array.from({ length: 10 }, (_, i) => [i * 0.1, 0]);
const square = Array.from({ length: 16 }, (_, i) => [(i % 4) * 0.05, -Math.floor(i / 4) * 0.05]);
bench.custom(Bench.pixels('Bar', line, 'RGBW'), 101, 2);
bench.custom(Bench.pixels('Panel', square), 201);
bench.custom(Bench.pixels('Ring', Bench.ring(6, 12)), 301);
bench.custom(Bench.twin(), 401);
bench.custom(Bench.pixels('Single', [[0, 0]]), 501);

const light = (fid) => PatchManager.getFixture(fid);
const refs = (fid) => light(fid).cells.map(c => c.ref);
const entries = () => Programmer.getEntries().map(e => `${e.fid} ${e.channelKey}=${e.raw}`);
const T = GLOBAL_TYPES.POOLS.TYPES;
test.afterEach(() => bench.clear());

test('children and where they are', () => {
    assert.deepEqual([101, 201, 301, 401, 501].map(fid => light(fid).cells.length), [10, 16, 19, 2, 0]);
    const { cols, rows, items } = light(101).cellLayout;
    assert.deepEqual([cols, rows, items[9]], [10, 1, { x: 9, y: 0 }]);
    assert.deepEqual([light(201).cellLayout.cols, light(201).cellLayout.rows, light(201).cellLayout.items[5]], [4, 4, { x: 1, y: 1 }]);
    assert.deepEqual(light(401).cells.map(c => c.channels.map(ch => ch.key)), [['Yoke1|Pan', 'Yoke1|Tilt', 'Beam1|Dimmer'], ['Yoke2|Pan', 'Yoke2|Tilt', 'Beam2|Dimmer']]);
    assert.deepEqual(light(101).sharedChannels.map(ch => ch.key), ['Base|Dimmer']);
});

test('select children', () => {
    const after = (command) => { bench.run(command); return Programmer.selection; };
    assert.deepEqual(after('Select replace 101.1 101.10'), ['101.1', '101.10']);
    bench.run('Select replace 101');
    assert.deepEqual(after('Select toggle 101.3'), [1, 2, 4, 5, 6, 7, 8, 9, 10].map(i => `101.${i}`));
    bench.run('Select toggle 101.3');
    assert.ok(Programmer.isSelected(101), 'all children = the light');
    assert.deepEqual(after('Select toggle 101'), []);
    bench.run('Select add 101.2');
    assert.deepEqual(after('Select add 101'), [101]);
    assert.deepEqual(after('Select replace 101.99 999 abc 101.2'), ['101.2']);
    assert.deepEqual(after('Select next'), ['101.3']);
    bench.run('Select replace 101.10');
    assert.deepEqual(after('Select next'), ['102.1']);
});

test('program one child', () => {
    bench.run('101.3');
    Programmer.setAttribute('ColorAdd_G', 0);
    assert.deepEqual(entries(), ['101 Pixel 3|ColorAdd_G=0']);
    assert.deepEqual(['101.3', '101.4', 101].map(ref => Programmer.hasValues(ref)), [true, false, true]);
    Programmer.clearFixtures(['101.3']);
    assert.equal(Programmer.hasValues(), false);
});

test('a colour preset of a whole light on one child', () => {
    bench.run('101');
    Mapping._applyColor({ r: 1, g: 2, b: 3 });
    Pools.store(T.COLOR, 1);
    for (const ref of ['101.7', '102.2']) {
        bench.clear();
        bench.run(ref);
        Pools.recall(T.COLOR, 1);
        const [fid, cell] = ref.split('.');
        assert.deepEqual(entries(), ['R=1', 'G=2', 'B=3'].map(v => `${fid} Pixel ${cell}|ColorAdd_${v}`));
    }
});

test('a new FID reaches children in the selection and in groups', () => {
    bench.run('101.2 + 102.4');
    Pools.store(T.GROUP, 1);
    PatchManager.updateFixture(102, { fid: 110 });
    assert.deepEqual([Programmer.selection, Pools.getSlot(T.GROUP, 1).fids], [['101.2', '110.4'], ['101.2', '110.4']]);
    PatchManager.updateFixture(110, { fid: 102 });
    const saved = JSON.parse(JSON.stringify(Programmer.toJSON()));
    Programmer.clearSelection();
    Programmer.loadJSON(saved);
    assert.deepEqual(Programmer.selection, ['101.2', '102.4']);
});

test('direction of an effect over the fixture grid', () => {
    bench.show.memory.fixtureGrid = { 101: [0, 0], 102: [1, 0], 201: [0, 1], 301: [1, 1], 401: [2, 0], 501: [2, 1] };
    const bars = [...refs(101), ...refs(102)];
    let order = FixtureGrid.order(bars, 'right');
    assert.deepEqual([order.fids[0], order.fids[9], order.fids[10], order.fids[19], Math.max(...order.slots)], ['101.1', '101.10', '102.1', '102.10', 19]);
    order = FixtureGrid.order(bars, 'left');
    assert.deepEqual([order.fids[0], order.fids[19]], ['102.10', '101.1']);
    assert.deepEqual(FixtureGrid.order(refs(201), 'down').slots, [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
    order = FixtureGrid.order(refs(301), 'out');
    assert.deepEqual([order.fids[0], new Set(order.slots).size, order.slots.filter(s => s === 1).length], ['301.1', 3, 6]);
    assert.deepEqual(FixtureGrid.order([101, 102, 401], 'right').slots, [0, 1, 2]);
});

test('effects and highlight on children', () => {
    Effects.create([{ name: 'Red', attribute: 'ColorAdd_R', wave: 'square', duty: 0.5, bpm: 60 }], refs(101), { direction: 'right' });
    assert.equal(bench.outs(refs(101), 'ColorAdd_R').filter(v => v > 0).length, 5);
    assert.deepEqual(new Set(bench.outs(refs(102), 'ColorAdd_R')), new Set([100]));
    Effects.applyToSelection(1, [101]);
    assert.deepEqual(Effects.list()[0].fids, [], 'the light takes all its children out');
    Effects.applyToSelection(1, ['101.4']);
    Effects.applyToSelection(1, [101]);
    assert.deepEqual(Effects.list()[0].fids, [101]);
    bench.clear();

    Programmer.setAttribute('ColorAdd_R', 0, [101]);
    bench.run('101.5');
    Programmer.setHighlight(true);
    assert.deepEqual([bench.out(101, 'Dimmer')[0], ...bench.outs(['101.5', '101.4'], 'ColorAdd_R')], [100, 100, 0]);
    Programmer.setHighlight(false);
    assert.deepEqual([bench.out(101, 'Dimmer')[0], ...bench.outs(['101.5'], 'ColorAdd_R')], [0, 0]);
});

test('a dimmer effect on pixels without a dimmer scales their colour', () => {
    bench.run('101');
    Mapping._applyColor({ r: 200, g: 100, b: 0 });
    const [effect] = Effects.create([{ name: 'Dim', attribute: 'Dimmer', wave: 'square', duty: 0.5, bpm: 60 }], refs(101), { direction: 'right' });
    assert.deepEqual(bench.outs(refs(101), 'ColorAdd_R').sort((a, b) => a - b), [0, 0, 0, 0, 0, 78, 78, 78, 78, 78]);
    assert.equal(bench.out(102, 'ColorAdd_R')[0], 100);
    Effects.update(effect.id, { low: 0.5, high: 0.5 });
    assert.deepEqual(['R', 'G', 'B'].map(c => bench.out('101.1', `ColorAdd_${c}`)[0]), [39, 20, 0]);
    bench.clear();

    Effects.create([{ name: 'Dim', attribute: 'Dimmer', wave: 'sine', low: 0.4, high: 0.4 }], ['401.1', 201], {});
    assert.deepEqual([bench.outs(['401.1', '401.2'], 'Dimmer'), bench.out(201, 'Dimmer')[0], bench.out('201.1', 'ColorAdd_R')[0]], [[40, 0], 40, 100]);
});

test('only what a child really has', () => {
    const has = (ref, attribute) => PatchManager.getTarget(ref).hasAttribute(attribute);
    assert.deepEqual([has('101.1', 'Dimmer'), has('101.1', 'Pan'), has('401.1', 'Pan'), has(101, 'ColorAdd_R')], [true, false, true, true]);
});

test('125 panels with 2000 pixels stay fast', () => {
    bench.custom(Bench.pixels('Panel', square), 1000, 125);
    Effects.create([{ name: 'Dim', attribute: 'Dimmer', wave: 'sine', bpm: 60 }], PatchManager.getAllUnits().filter(u => u.parent).map(u => u.ref), { direction: 'out' });
    for (let i = 0; i < 10; i++) bench.engine._render(bench.now + i * 25);
    /* The best of a few rounds, the computer may have other things to do in between. */
    const frame = Math.min(...[1, 2, 3, 4].map(() => {
        const start = performance.now();
        for (let i = 0; i < 8; i++) bench.engine._render(bench.now + i * 25);
        return (performance.now() - start) / 8;
    }));
    assert.ok(frame < 33, `${frame.toFixed(1)} ms per frame`);
});
