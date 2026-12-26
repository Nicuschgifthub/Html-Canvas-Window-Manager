const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();
const T = GLOBAL_TYPES.POOLS.TYPES;

bench.generic('LED', 'Dim RGB', 1, 4);
bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 11, 2);
const wash = PatchManager.addType(GenericTypes.create('Moving Head'));
const led = PatchManager.addType(GenericTypes.create('LED'));
const bar = PatchManager.addType(GDTFParser.parseDescription(Bench.pixels('Bar', [[0, 0], [0.1, 0], [0.2, 0], [0.3, 0]], 'RGBW')));

test('another type keeps the data', () => {
    bench.run('1 Thru 2'); bench.run('At 60'); bench.run('Red At 100'); bench.run('Green At 50'); bench.run('Blue At 0');
    bench.run('Store Color 1'); bench.run('Store Cue 1 Seq 1'); bench.run('Store Group 1');
    bench.clear();
    bench.run('1'); bench.run('Color 1'); bench.run('At 30');

    assert.deepEqual(PatchTools.swapType([1], wash, 'Pan Tilt 16 bit, Dim CMY'), { count: 1, moved: [1] });
    assert.equal(PatchManager.findCollisions(PatchManager.getFixture(1)).length, 0);
    const f = PatchManager.getFixture(1);
    assert.equal(f.typeKey, wash);
    bench.near([bench.out(1, 'Dimmer')[0], bench.out(1, 'ColorSub_C')[0], bench.out(1, 'ColorSub_M')[0], bench.out(1, 'ColorSub_Y')[0]], [30, 0, 50, 100]);
    bench.clear();
    bench.run('Cue 1 Seq 1');
    bench.near([bench.out(1, 'Dimmer')[0], bench.out(1, 'ColorSub_M')[0], bench.out(2, 'Dimmer')[0], bench.out(2, 'ColorAdd_G')[0]], [60, 50, 60, 50]);
    bench.run('Seq 1 Off'); bench.wait(3000);

    PatchTools.swapType([1], led, 'Dim RGB');
    bench.run('Group 1'); bench.run('Color 1');
    bench.near([bench.out(1, 'ColorAdd_R')[0], bench.out(1, 'ColorAdd_G')[0], bench.out(1, 'ColorAdd_B')[0]], [100, 50, 0]);
    bench.clear();
});

test('another mode of the same type', () => {
    bench.run('11'); bench.run('Pan At 90'); bench.run('Dimmer At 40'); bench.run('Store Preset 1');
    const pan = bench.out(11, 'Pan')[0];
    PatchManager.updateFixture(11, { modeName: 'Pan Tilt 8 bit, Dim RGBW' });
    bench.near([bench.out(11, 'Pan')[0], bench.out(11, 'Dimmer')[0]], [pan, 40]);
    PatchManager.updateFixture(11, { modeName: 'Pan Tilt 16 bit, Dim CMY' });
    bench.near([bench.out(11, 'Pan')[0], bench.out(11, 'Dimmer')[0]], [pan, 40]);
    bench.clear();
});

test('to a light with children and back', () => {
    bench.run('3'); bench.run('Red At 0'); bench.run('Green At 100'); bench.run('Blue At 0'); bench.run('Store Cue 1 Seq 2'); bench.clear();
    PatchTools.swapType(3, bar);
    bench.run('Cue 1 Seq 2');
    bench.near(['3.1', '3.4'].map(r => bench.out(r, 'ColorAdd_G')[0]), [100, 100]);
    bench.near(['3.1', '3.4'].map(r => bench.out(r, 'ColorAdd_R')[0]), [0, 0]);
    bench.run('Seq 2 Off'); bench.wait(3000);

    bench.run('3.1 + 3.4'); bench.run('Store Group 5');
    Effects.create([{ name: 'X', attribute: 'ColorAdd_R', wave: 'ramp', bpm: 60 }], ['3.1', '3.2'], { running: false });
    PatchTools.swapType(3, led, 'Dim RGB');
    assert.deepEqual(Pools.getSlot(T.GROUP, 5).fids, [3]);
    assert.deepEqual(Effects.list()[0].fids, [3]);
    bench.clear();
});

test('clone', () => {
    bench.run('4'); bench.run('Blue At 0'); bench.run('Red At 80'); bench.run('Store Color 4'); bench.run('Store Cue 1 Seq 3'); bench.run('Store Group 6');
    bench.clear();
    assert.match(bench.run('Clone 4 At 101'), /101/);
    const copy = PatchManager.getFixture(101);
    assert.deepEqual([copy.typeKey, copy.modeName], [led, 'Dim RGB']);
    assert.equal(PatchManager.findCollisions(copy).length, 0);
    assert.notEqual(copy.name, PatchManager.getFixture(4).name);
    assert.deepEqual(Pools.getSlot(T.GROUP, 6).fids, [4, 101]);
    bench.run('Cue 1 Seq 3');
    bench.near(bench.out(101, 'ColorAdd_R'), [80]);
    bench.run('Seq 3 Off'); bench.wait(3000);

    const many = PatchTools.clone([1, 2], { count: 3, fid: 200, data: false });
    assert.deepEqual(many.fids, [200, 201, 202, 203, 204, 205]);
    assert.equal(many.errors.length, 0);
    assert.deepEqual(Pools.getSlot(T.GROUP, 1).fids, [1, 2]);

    assert.ok(PatchTools.copyData(4, 11), 'to a light of another type');
    bench.run('Cue 1 Seq 3');
    bench.near(bench.out(11, 'ColorSub_C'), [20]);
    bench.run('Seq 3 Off'); bench.wait(3000);
});

test('renumber', () => {
    bench.run('4'); bench.run('At 70');
    bench.run('Renumber 1 Thru 4 At 3');
    assert.deepEqual([1, 2, 3, 4, 5, 6].map(fid => !!PatchManager.getFixture(fid)), [false, false, true, true, true, true]);
    bench.near(bench.out(6, 'Dimmer'), [70]);
    assert.deepEqual(Pools.getSlot(T.GROUP, 1).fids, [3, 4]);
    assert.deepEqual(Pools.getSlot(T.GROUP, 6).fids, [6, 101, 11]);
    assert.equal(Sequences.getCue(3, 1).values.concat(Sequences.getCue(3, 1).links).some(v => v.fid === 6), true);
    assert.match(bench.error('Renumber 3 Thru 4 At 10'), /11/);
    assert.ok(PatchManager.getFixture(3), 'nothing happened');
    bench.run('Renumber 3 Thru 6 At 1');
    assert.deepEqual(Pools.getSlot(T.GROUP, 6).fids, [4, 101, 11]);
    bench.clear();
});

test('everything follows the new numbers', () => {
    const typeKey = PatchManager.addType(GenericTypes.create('LED'));
    PatchManager.patch({ typeKey, modeName: 'Dim RGB', fid: 401, count: 5, universe: 30, address: 1 });
    FixtureGrid.positions();
    [401, 402, 403].forEach((fid, i) => FixtureGrid.move(fid, 60 - i, 9));
    bench.run('401 At 30'); bench.run('402 At 60'); bench.run('405 At 100'); bench.run('Store Cue 1 Seq 41');
    bench.run('401 + 405'); bench.run('Store Group 41'); bench.clear();
    Sequences.updateCue(41, 1, { fade: 2 });

    const step = (red, dark) => {
        bench.run(`${red} Red At 100`); bench.run(`${dark} Red At 0`);
        const made = EffectsStore.programmerStep();
        bench.clear();
        return made;
    };
    Effects.createPhaser([step(401, 402), step(402, 401)], [401, 402], { bpm: 60, curve: 'step' });
    bench.run('Store Cue 1 Seq 42'); bench.clear();
    Mapping.set('9.001', { type: 'attribute', attribute: 'Dimmer', fids: [401, 402] });
    bench.show.memory.inputs = { 'midi/a/ch1/cc1': { type: 'attribute', attribute: 'Dimmer', fids: [401] } };
    const wave = (fid) => {
        const seen = new Set();
        for (let i = 0; i < 24; i++) { bench.wait(50); seen.add(bench.out(fid, 'ColorAdd_R')[0]); }
        return [...seen].sort((a, b) => a - b);
    };

    bench.run('Seq 42 Go');
    PatchTools.clone([401], { fid: 410, data: true });
    assert.deepEqual([401, 402, 410].map(wave), [[0, 100], [0, 100], [0, 100]]);

    PatchManager.removeFixture(405);
    bench.run('Seq 41 Go'); bench.wait(1000);
    bench.near(bench.outs([401, 402], 'Dimmer'), [15, 30]);
    bench.run('Renumber 401 Thru 404 At 402');
    bench.near(bench.outs([402, 403, 405], 'Dimmer'), [15, 30, 0]);
    bench.wait(1500);
    bench.near(bench.outs([402, 403, 405], 'Dimmer'), [30, 60, 0]);
    assert.deepEqual([402, 403].map(wave), [[0, 100], [0, 100]]);
    assert.deepEqual([402, 403, 404].map(fid => FixtureGrid.get(fid)), [{ x: 60, y: 9 }, { x: 59, y: 9 }, { x: 58, y: 9 }]);
    assert.deepEqual(Pools.getSlot(T.GROUP, 41).fids, [402, 410]);
    assert.deepEqual(Mapping.get('9.001').fids, [402, 403]);
    assert.deepEqual(bench.show.memory.inputs['midi/a/ch1/cc1'].fids, [402]);
    PatchManager.updateFixture(402, { fid: 450 });
    bench.near(bench.outs([450, 403], 'Dimmer'), [30, 60]);
    bench.run('Seq 41 Off'); bench.run('Seq 42 Off'); bench.wait(3000);
});

test('own address for the second DMX input', () => {
    const xml = Bench.pixels('Two', [[0, 0], [0.1, 0]]).replace('<Break DMXBreak="1" DMXOffset="5"/>', '<Break DMXBreak="2" DMXOffset="1"/>');
    const key = PatchManager.addType(GDTFParser.parseDescription(xml));
    const f = PatchManager.patch({ typeKey: key, fid: 300, universe: 20, address: 1 }).fixtures[0];
    assert.deepEqual(f.dmxInputs.map(i => [i.dmxBreak, i.universe, i.address, i.own]), [[1, 20, 1, true], [2, 20, 5, false]]);
    PatchManager.updateFixture(300, { breakStarts: { 2: { universe: 21, address: 100 }, 3: { universe: 1, address: 1 } } });
    const next = PatchManager.getFixture(300);
    assert.deepEqual(next.toJSON().breakStarts, { 2: { universe: 21, address: 100 } });
    assert.deepEqual(next.getOccupiedAddresses().map(a => `${a.universe}.${a.address}`).slice(-3), ['21.100', '21.101', '21.102']);
    bench.run('300.2'); bench.run('Green At 100'); bench.run('Red At 0'); bench.run('Dimmer At 100');
    bench.engine._render(bench.now);
    assert.deepEqual([...bench.engine.universes.get(21).slice(99, 102)], [0, 255, 255]);
    PatchManager.hydrate({ patch: JSON.parse(JSON.stringify(PatchManager.toJSON())) });
    assert.equal(PatchManager.getFixture(300).getBreakStart(2).universe, 21);
    bench.clear();
});

test('stage positions', () => {
    PatchTools.lineUp([1, 2, 3], { x: -4, y: 0, z: 5 }, { x: 4, y: 2, z: 5 });
    assert.deepEqual([1, 2, 3].map(fid => [PatchManager.getFixture(fid).stage.x, PatchManager.getFixture(fid).stage.y]), [[-4, 0], [0, 1], [4, 2]]);
    PatchTools.setStage([1, 2], { rx: 180, x: 'abc' });
    assert.deepEqual(PatchManager.getFixture(2).stage, { x: 0, y: 1, z: 5, rx: 180, ry: 0, rz: 0 });
    PatchManager.updateFixture(2, { name: 'Other' });
    assert.equal(PatchManager.getFixture(2).stage.rx, 180);
    assert.equal(PatchManager.getFixture(4).toJSON().stage, undefined);
});

test('only universes that exist', () => {
    const { universe } = PatchManager.getFixture(1);
    [{ universe: 70000 }, { universe: 'abc' }, { universe: -3 }, { address: 513 }, { fid: null }, { fid: 0 }].forEach(change => assert.throws(() => PatchManager.updateFixture(1, change), /has to be/));
    assert.equal(PatchManager.getFixture(1).universe, universe);
    assert.equal(PatchManager.patch({ typeKey: led, count: 1, universe: 40000, address: 1 }).fixtures.length, 0);
    const result = PatchTools.importRig([{ fid: 901, name: 'Far', typeKey: led, modeName: 'RGB', universe: 70000, address: 1 }], { mode: 'merge' });
    assert.deepEqual(result.unpatched, [901]);
    assert.ok(PatchManager.getFixture(901).universe < 100);
    PatchManager.removeFixture(901);
});

test('a new light type with a used name does not replace the old one', () => {
    const type = (name, ...cells) => GDTFParser.parseDescription(Bench.pixels(name, cells, 'RGBW'));
    const first = PatchManager.addType(type('Mac 250', [0, 0]));
    PatchManager.patch({ typeKey: first, fid: 700, count: 1, universe: 30, address: 1 });
    const before = JSON.stringify(PatchManager.getFixture(700).toJSON());
    assert.equal(PatchManager.addType(type('Mac 250', [0, 0])), first, 'the same file again');
    const second = PatchManager.addType(type('Mac 250', [0, 0], [1, 0]));
    assert.notEqual(second, first);
    assert.equal(PatchManager.getType(second).name, 'Mac 250 (2)');
    assert.equal(PatchManager.addType(type('Mac 250', [0, 0], [1, 0])), second);
    assert.equal(JSON.stringify(PatchManager.getFixture(700).toJSON()), before);
    assert.notEqual(PatchManager.addType(type('Mac 250+', [0, 0])), first);
    assert.equal(new Set(['灯光', 'свет', '***'].map(name => FixturePatchManager.typeKeyFor({ manufacturer: '', name }))).size, 3);
    PatchManager.removeFixture(700);
    assert.equal(PatchManager.addType(type('Mac 250', [0, 0], [1, 0], [2, 0])), first, 'an unused type may be replaced');
});

test('500 lights stay fast', () => {
    PatchManager.patch({ typeKey: led, modeName: 'RGB', count: 500, fid: 1001, universe: 40, address: 1 });
    const t = performance.now();
    PatchTools.renumber(Array.from({ length: 500 }, (_, i) => 1001 + i), 1002);
    const ms = performance.now() - t;
    assert.ok(ms < 5000, `${Math.round(ms)} ms`);
    if (process.env.LOUD) console.log(`renumber 500: ${Math.round(ms)} ms`);
});

test('lights that reach over address 512', () => {
    PatchManager.clearPatch();
    const head = PatchManager.addType(GenericTypes.create('Moving Head')), dimmer = PatchManager.addType(GenericTypes.create('Dimmer'));
    PatchManager.patch({ typeKey: dimmer, fid: 1, universe: 1, address: 510 });
    assert.deepEqual(PatchTools.swapType([1], head).moved, [1]);
    assert.deepEqual([PatchManager.getFixture(1).outside, PatchManager.getFixture(1).addressString], [0, '2.001']);
    const f = PatchManager.updateFixture(1, { universe: 1, address: 511 });
    assert.equal(f.outside, 9);
    assert.match(f.outsideText, /9 channels are above 512/);
    const report = PatchTools.importRig([{ fid: 5, typeKey: head, universe: 3, address: 509 }, { fid: 6, typeKey: head, universe: 4, address: 1 }]);
    assert.deepEqual(report.outside, [5]);
});

test('lights with two DMX inputs do not overlap', () => {
    PatchManager.clearPatch();
    const channel = (a, dmxBreak, offset) => `<DMXChannel DMXBreak="${dmxBreak}" Offset="${offset}" Geometry="Base"><LogicalChannel Attribute="${a}"><ChannelFunction Name="${a}" Attribute="${a}" DMXFrom="0/1" Default="0/1"/></LogicalChannel></DMXChannel>`;
    const typeKey = PatchManager.addType(GDTFParser.parseDescription('<GDTF DataVersion="1.2"><FixtureType Name="Two Plugs" ShortName="Two" Manufacturer="Test"><AttributeDefinitions><Attributes><Attribute Name="Dimmer" Feature="Dimmer.Dimmer"/><Attribute Name="ColorAdd_R" Feature="Color.RGB"/><Attribute Name="ColorAdd_G" Feature="Color.RGB"/></Attributes></AttributeDefinitions><Geometries><Geometry Name="Base"/></Geometries>'
        + `<DMXModes><DMXMode Name="Std" Geometry="Base"><DMXChannels>${channel('Dimmer', 1, 1)}${channel('ColorAdd_R', 2, 1)}${channel('ColorAdd_G', 2, 2)}</DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>`));
    const places = () => PatchManager.getAllFixtures().map(f => f.dmxInputs.map(i => `${i.universe}.${i.address}`).join(' '));
    PatchManager.patch({ typeKey, count: 2, fid: 1, universe: 1, address: 1 });
    PatchTools.clone([1], { count: 1 });
    assert.deepEqual(places(), ['1.1 1.2', '1.4 1.5', '1.7 1.8']);
    PatchManager.clearPatch();
    PatchTools.importRig([1, 2].map(fid => ({ fid, typeKey })));
    assert.deepEqual(places(), ['1.1 1.2', '1.4 1.5']);
    PatchManager.clearPatch();
    PatchManager.patch({ typeKey, count: 2, fid: 1, universe: 1, address: 509 });
    assert.deepEqual(places(), ['1.509 1.510', '2.1 2.2']);
});
