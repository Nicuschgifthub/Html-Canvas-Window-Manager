const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();

const dimmers = (...fids) => fids.map(fid => Math.round(Programmer.getAttributeState('Dimmer', [fid]).norm * 100));
const T = GLOBAL_TYPES.POOLS.TYPES;

bench.generic('Dimmer', '16 bit', 1, 5);
bench.generic('LED', 'Dim RGB', 11, 4);
bench.generic('LED', 'RGBW', 21, 2);
bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 31, 3);
bench.custom(Bench.pixels('Bar', [[0, 0], [0.1, 0], [0.2, 0], [0.3, 0]], 'RGBW'), 41, 2);

test('generic lights', () => {
    assert.deepEqual(GenericTypes.LIST.map(t => GenericTypes.create(t.name).warnings.length), GenericTypes.LIST.map(() => 0));
    GenericTypes.LIST.forEach(def => {
        const type = GenericTypes.create(def.name);
        Object.entries(def.modes).forEach(([name, letters]) => {
            const wanted = letters.split(' ').reduce((n, t) => n + (t.endsWith('2') ? 2 : 1), 0);
            assert.equal(type.modes.find(m => m.name === name).footprint, wanted, `${def.name} ${name}`);
        });
    });
    bench.run('1 At 50');
    bench.near(bench.out(1, 'Dimmer'), [50]);
    bench.run('21 At 50');
    bench.near(bench.out(21, 'ColorAdd_R'), [50]);
    bench.clear();
});

test('selection tools', () => {
    bench.run('1 Thru 5');
    bench.run('Odd');
    assert.deepEqual(Programmer.selection, [1, 3, 5]);
    bench.run('1 Thru 5'); bench.run('Even');
    assert.deepEqual(Programmer.selection, [2, 4]);
    bench.run('Reverse');
    assert.deepEqual(Programmer.selection, [4, 2]);
    bench.run('1 Thru 5'); bench.run('Shuffle');
    assert.deepEqual([...Programmer.selection].sort(), [1, 2, 3, 4, 5]);
    bench.run('1 Thru 5'); bench.run('Invert');
    assert.deepEqual(Programmer.selection, [11, 12, 13, 14, 21, 22, 31, 32, 33, 41, 42]);
    bench.run('None'); bench.run('Odd');
    assert.deepEqual(Programmer.selection.slice(0, 3), [1, 3, 5]);
    bench.run('41.1 Thru 41.4'); bench.run('Even');
    assert.deepEqual(Programmer.selection, ['41.2', '41.4']);
});

test('next and prev inside a group', () => {
    bench.run('5 + 2 + 4');
    bench.run('Next'); assert.deepEqual(Programmer.selection, [5]);
    bench.run('Next'); assert.deepEqual(Programmer.selection, [2]);
    bench.run('Next'); bench.run('Next'); assert.deepEqual(Programmer.selection, [5]);
    bench.run('Prev'); assert.deepEqual(Programmer.selection, [4]);
    bench.run('Group Again'); assert.deepEqual(Programmer.selection, [5, 2, 4]);
    bench.run('Prev'); assert.deepEqual(Programmer.selection, [4]);
    bench.run('2'); bench.run('Next'); assert.deepEqual(Programmer.selection, [3], 'a new selection walks the patch');
    assert.match(bench.error('Group Again'), /Nobody/);
    bench.run('None'); bench.run('Prev'); assert.deepEqual(Programmer.selection, [42]);
});

test('knock out and attribute off', () => {
    bench.run('11 Thru 14 At 60 Red Full');
    bench.run('11 + 12'); bench.run('Knock Out');
    assert.deepEqual([...Programmer._values.keys()], [13, 14]);
    assert.deepEqual(Programmer.selection, []);
    bench.run('13'); bench.run('Color Off');
    assert.deepEqual(Programmer.getEntries().map(e => `${e.fid} ${e.attribute}`), ['13 Dimmer', '14 Dimmer', '14 ColorAdd_R']);
    bench.run('None'); bench.run('Dimmer Off');
    assert.deepEqual(Programmer.getEntries().map(e => `${e.fid} ${e.attribute}`), ['14 ColorAdd_R']);
    bench.clear();
    Effects.create([{ name: 'Pan', attribute: 'Pan' }, { name: 'Tilt', attribute: 'Tilt' }], [31, 32], {});
    Effects.create([{ name: 'Dim', attribute: 'Dimmer' }], [31, 32], {});
    bench.run('31'); bench.run('Key offPosition');
    assert.deepEqual(Effects.list().map(e => e.fids), [[32], [32], [31, 32]]);
    bench.run('32'); bench.run('Knockout');
    assert.deepEqual(Effects.list().map(e => [e.fids.length, e.running]), [[0, false], [0, false], [1, true]]);
    bench.clear();
});

test('relative and fan controls', () => {
    const fader = (v) => bench.run(`Fader 1.001 At value ${v}`);
    const stand = () => Math.round(MappingCore.controlNorm(Mapping.get('1.001'), 'Dimmer', Programmer.stageReader()) * 100);
    Mapping.set('1.001', { type: 'attribute', attribute: 'Dimmer', mode: 'relative' });
    bench.run('1 At 20'); bench.run('2 At 40'); bench.run('3 At 90'); bench.run('1 Thru 3');
    assert.equal(stand(), 50);
    fader(0.6); assert.deepEqual(dimmers(1, 2, 3), [30, 50, 100]);
    fader(0.8); assert.deepEqual(dimmers(1, 2, 3), [50, 70, 100]);
    fader(0.5); assert.deepEqual(dimmers(1, 2, 3), [20, 40, 90], 'back to the old distance');
    bench.now += 5000;
    fader(0); assert.deepEqual(dimmers(1, 2, 3), [0, 0, 40]);
    bench.now += 5000;
    assert.equal(stand(), 13);

    Mapping.set('1.001', { type: 'attribute', attribute: 'Dimmer', mode: 'fan' });
    bench.run('1 Thru 5 At 50'); assert.equal(stand(), 50);
    fader(0.75); assert.deepEqual(dimmers(1, 2, 3, 4, 5), [25, 38, 50, 63, 75]); assert.equal(stand(), 75);
    fader(0.25); assert.deepEqual(dimmers(1, 3, 5), [75, 50, 25]);
    fader(0.5); assert.deepEqual(dimmers(1, 3, 5), [50, 50, 50]);
    Mapping.set('1.001', { type: 'attribute', attribute: 'Dimmer', mode: 'fanFirst' });
    fader(0.6); assert.deepEqual(dimmers(1, 3, 5), [50, 60, 70]);
    Mapping.set('1.001', { type: 'attribute', attribute: 'Dimmer', mode: 'fanMiddle' });
    bench.run('At 20'); fader(0.7); assert.deepEqual(dimmers(1, 2, 3, 4, 5), [60, 40, 20, 40, 60]);
    bench.run('1 At 30'); fader(1); assert.deepEqual(dimmers(1), [30], 'one light alone stays');
    bench.clear();
});

test('relative uses the value on stage', () => {
    bench.run('1 At 40'); bench.run('Store Seq 1 Cue 1'); bench.clear(); bench.run('Seq 1 Go');
    bench.run('1'); Programmer.nudgeAttribute('Dimmer', 0.1);
    assert.deepEqual(dimmers(1), [50]);
    bench.run('Clear'); bench.run('1');
    Mapping.set('1.001', { type: 'attribute', attribute: 'Dimmer', mode: 'relative' });
    bench.run('Fader 1.001 At value 0.45'); assert.deepEqual(dimmers(1), [45]);
    bench.clear(); bench.run('Seq 1 Release'); bench.run('Delete Seq 1');
});

test('lowlight and solo', () => {
    bench.run('1 Thru 3 At Full'); bench.run('21 + 22 At Full'); bench.run('2');
    bench.run('Lowlight'); bench.near(bench.outs([1, 2, 3], 'Dimmer'), [20, 100, 20]); bench.near(bench.outs([21], 'ColorAdd_R'), [20]);
    bench.run('Solo'); assert.deepEqual(bench.outs([1, 2, 3], 'Dimmer'), [0, 100, 0]);
    bench.run('None'); assert.deepEqual(bench.outs([1, 2, 3], 'Dimmer'), [100, 100, 100], 'nothing selected: nothing dark');
    bench.run('Solo off'); assert.equal(Programmer.isolate, null);
    bench.clear();
});

test('store options', () => {
    bench.run('1 At 10'); bench.run('11 At 20 Red Full'); bench.run('11');
    bench.run('Store All 1 Selected'); assert.deepEqual(Pools.getSlot(T.ALL, 1).values.map(v => v.fid), [11, 11]);
    Pools.setStoreOptions({ groups: [T.COLOR] });
    bench.run('Store All 2'); assert.deepEqual(Pools.getSlot(T.ALL, 2).values.map(v => v.attribute), ['ColorAdd_R']);
    bench.run('Store Seq 2 Cue 1'); assert.deepEqual(Sequences.getCue(2, 1).values.map(v => v.attribute), ['ColorAdd_R']);
    Effects.create([{ name: 'Dim', attribute: 'Dimmer' }], [11, 12], {});
    bench.run('Store Seq 2 Cue 2'); assert.equal(Sequences.getCue(2, 2).effects.length, 0);
    Pools.setStoreOptions({ selectedOnly: true });
    bench.run('Store Seq 2 Cue 3'); assert.deepEqual(Sequences.getCue(2, 3).effects.map(e => e.fids), [[11]]);
    bench.run('5'); assert.match(bench.error('Store Dimmer 9'), /store options/);
    Pools.setStoreOptions({}); assert.equal(Pools.hasStoreOptions(), false);
    bench.run('Delete Seq 2'); bench.clear();
});

test('copy slots and slot colours', () => {
    bench.run('1 At 10'); bench.run('Store Dimmer 1 "Low"');
    bench.run('Copy Dimmer 1 At 4'); assert.equal(Pools.getSlot(T.DIMMER, 4).name, 'Low copy');
    bench.run('Copy Dimmer 4 At 5'); assert.equal(Pools.getSlot(T.DIMMER, 5).name, 'Low copy 2');
    assert.match(bench.error('Copy Dimmer 1 At 4'), /used/);
    Pools.getSlot(T.DIMMER, 4).values[0].raw = 1; assert.notEqual(Pools.getSlot(T.DIMMER, 1).values[0].raw, 1);
    assert.equal(Pools.setColor(T.DIMMER, 1, '#112233'), true); assert.equal(Pools.setColor(T.DIMMER, 1, 'red'), false);
    bench.run('Store Dimmer 1 Overwrite'); assert.equal(Pools.colorOf(T.DIMMER, 1), '#112233', 'stays when stored again');
    bench.run('Store Seq 3 Cue 1'); bench.run('Copy Seq 3 At 4'); assert.equal(Sequences.get(4).cues.length, 1);
    Pools.setColor(T.SEQUENCE, 4, '#445566'); assert.equal(Pools.colorOf(T.SEQUENCE, 4), '#445566');
    Effects.create([{ name: 'Pan', attribute: 'Pan' }, { name: 'Tilt', attribute: 'Tilt' }], [31], { preset: 7 });
    bench.run('Copy Effect 7 At 8'); const copy = Effects.presetEffects(8);
    assert.deepEqual(copy.map(e => [e.name, e.attribute, e.running, e.fids.length]), [['Pan copy', 'Pan', false, 0], ['Tilt copy', 'Tilt', false, 0]]);
    assert.notEqual(copy[0].group, Effects.preset(7).group);
    Pools.arm('copy'); Pools.slotPressed(T.DIMMER, 1); Pools.slotPressed(T.DIMMER, 9); assert.equal(Pools.getSlot(T.DIMMER, 9).name, 'Low copy'); assert.equal(Pools.armed, null);
    bench.clear(); bench.run('Delete Seq 3'); bench.run('Delete Seq 4');
});

test('universal presets', () => {
    bench.run('11 Red Full Green At 50 Blue At 0'); bench.run('Store Color 1');
    bench.run('31'); assert.match(bench.error('Color 1'), /not stored/);
    Pools.setUniversal(T.COLOR, 1, true);
    bench.clear(); bench.run('31 Color 1');
    bench.near(['ColorSub_C', 'ColorSub_M', 'ColorSub_Y'].map(a => Programmer.getAttributeState(a, [31]).norm * 100), [0, 50, 100]);
    bench.run('41.2 Color 1'); bench.near(['ColorAdd_R', 'ColorAdd_G', 'ColorAdd_B'].map(a => Programmer.getAttributeState(a, ['41.2']).norm * 100), [100, 50, 0]);
    assert.equal(Programmer.hasValues('41.1'), false, 'only the selected child');
    bench.clear(); bench.run('31 Color 1'); bench.run('Store Seq 5 Cue 1'); bench.clear(); bench.run('Seq 5 Go');
    assert.deepEqual(bench.out(31, 'ColorSub_Y'), [100], 'also as a link in a cue');
    bench.run('Seq 5 Release'); bench.run('Delete Seq 5');
    bench.run('31 Pan At -90 Tilt At 45'); bench.run('Store Position 1 Universal'); assert.equal(Pools.getSlot(T.POSITION, 1).universal, true);
    bench.clear();
});

test('colour with white and with LED data', () => {
    const levels = (rgb, mode) => Object.fromEntries(Object.entries(ColorMix.levels(PatchManager.getFixture(21), rgb, mode)).map(([k, v]) => [k.replace('ColorAdd_', ''), Math.round(v * 100)]));
    assert.deepEqual(levels({ r: 1, g: 0.5, b: 0.5 }, 'direct'), { R: 100, G: 50, B: 50 });
    assert.deepEqual(levels({ r: 1, g: 0.5, b: 0.5 }, 'white'), { W: 50, R: 50, G: 0, B: 0 });
    Mapping.set('1.002', { type: 'color' });
    bench.run('21'); bench.run('ColorMap 1.002 At r 255 g 128 b 0'); bench.run('ColorMap 1.002 At w 51');
    bench.near(['R', 'G', 'B', 'W'].map(c => Programmer.getAttributeState(`ColorAdd_${c}`, [21]).norm * 100), [100, 50, 0, 20]);
    bench.show.settings.colorMix = 'white'; bench.run('ColorMap 1.002 At r 255 g 128 b 128');
    bench.near(['R', 'G', 'B', 'W'].map(c => Programmer.getAttributeState(`ColorAdd_${c}`, [21]).norm * 100), [50, 0, 0, 50]);
    bench.show.settings.colorMix = 'direct'; bench.clear();
    const f = PatchManager.getFixture(11); f.type.emitters = { r: { hex: '#ff2000' }, g: { hex: '#20ff10' }, b: { hex: '#0010ff' } };
    f.mode.channels.forEach(ch => ch.functions.forEach(fn => { const m = /^ColorAdd_([RGB])$/.exec(fn.attribute); if (m) fn.emitter = m[1].toLowerCase(); }));
    ColorMix._mixes = new WeakMap(); const l = ColorMix.levels(f, { r: 1, g: 0, b: 0 }, 'calibrated');
    assert.equal(l.ColorAdd_R, 1); assert.ok(l.ColorAdd_G < 0.02);
    const white = ColorMix.levels(f, { r: 1, g: 1, b: 1 }, 'calibrated'); assert.ok(Math.max(...Object.values(white)) === 1 && Math.min(...Object.values(white)) > 0.8);
});

test('lights with only warm and cold white, and colours that start switched on', () => {
    bench.generic('LED', 'Warm Cold', 701);
    bench.generic('LED', 'Dim Warm Cold', 702);
    bench.run('701 + 702 At Full');
    const whites = (fid) => ['ColorAdd_WW', 'ColorAdd_CW'].map(a => bench.out(fid, a)[0]);
    assert.deepEqual([whites(701), whites(702)], [[100, 100], [100, 100]]);
    bench.run('701 + 702 At 50');
    bench.near([...whites(701), bench.out(702, 'Dimmer')[0]], [50, 50, 50]);

    const shine = (fid, levels) => ColorMix.toHex(Object.fromEntries(ColorMix.shine(PatchManager.getFixture(fid), a => levels[a.replace('ColorAdd_', '')] || 0).map((v, i) => ['rgb'[i], v])));
    assert.equal(shine(701, { WW: 0.5, CW: 0.5 }), '#807162');
    assert.equal(shine(701, {}), '#000000');
    bench.generic('LED', 'RGBWA+UV', 703);
    assert.deepEqual([shine(703, { RY: 1 }), shine(703, { UV: 1 }), shine(703, { R: 1, G: 1, B: 1, W: 1 })], ['#ff7300', '#4d00ff', '#ffffff']);

    const [light] = bench.custom(Bench.pixels('White on', [[0, 0]], 'RGBW'), 704);
    const white = light.type.modes[0].channels.find(ch => ch.attribute === 'ColorAdd_W');
    white.default = 255;
    bench.show.settings.colorMix = 'direct';
    assert.equal(ColorMix.levels(light.cells[0] || light, { r: 1, g: 0, b: 0 }).ColorAdd_W, 0);
    bench.clear();
});

test('a function on a foreign channel is left alone', () => {
    const channel = (offset, a, functions) => `<DMXChannel DMXBreak="1" Offset="${offset}" Geometry="Base"><LogicalChannel Attribute="${a}">${functions}</LogicalChannel></DMXChannel>`;
    const fn = (a, from) => `<ChannelFunction Name="${a}" Attribute="${a}" DMXFrom="${from}/1" Default="${from}/1"/>`;
    bench.custom('<GDTF DataVersion="1.2"><FixtureType Name="Panel" ShortName="Panel" Manufacturer="Test"><AttributeDefinitions><Attributes><Attribute Name="Shutter1" Feature="Beam.Beam"/><Attribute Name="Color1" Feature="Color.Color"/></Attributes></AttributeDefinitions>'
        + '<Geometries><Geometry Name="Base" Position="{1,0,0,0}{0,1,0,0}{0,0,1,0}{0,0,0,1}"/></Geometries><DMXModes><DMXMode Name="Std" Geometry="Base"><DMXChannels>'
        + `${channel(1, 'Shutter1', fn('Shutter1', 0))}${channel(2, 'Color1', fn('Shutter1', 0) + fn('Color1', 20))}</DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>`, 711);
    bench.run('711 Color1 At 50');
    const before = bench.out(711, 'Color1');
    bench.run('711 Shutter1 At 50');
    assert.deepEqual([bench.out(711, 'Color1'), bench.out(711, 'Shutter1')], [before, [50]]);
    bench.clear();
});

test('a channel set and Park also set the channel that the value needs', () => {
    const at = '{1,0,0,0}{0,1,0,0}{0,0,1,0}{0,0,0,1}';
    const channel = (offset, attribute, functions) => `<DMXChannel DMXBreak="1" Offset="${offset}" Geometry="Beam"><LogicalChannel Attribute="${attribute}">${functions}</LogicalChannel></DMXChannel>`;
    const fn = (name, attribute, from, extra = '', set = '') => `<ChannelFunction Name="${name}" Attribute="${attribute}" DMXFrom="${from}/1" Default="${from}/1" ${extra}>${set}</ChannelFunction>`;
    const master = (from, to) => `ModeMaster="Beam_Gobo1" ModeFrom="${from}/1" ModeTo="${to}/1"`;
    bench.custom(`<GDTF DataVersion="1.2"><FixtureType Name="Modes" ShortName="Modes" Manufacturer="Test"><AttributeDefinitions><Attributes>${['Dimmer', 'Gobo1', 'Gobo1Pos', 'Gobo1PosRotate'].map(a => `<Attribute Name="${a}" Feature="${a === 'Dimmer' ? 'Dimmer.Dimmer' : 'Gobo.Gobo'}"/>`).join('')}</Attributes></AttributeDefinitions>`
        + `<Geometries><Geometry Name="Base" Position="${at}"><Beam Name="Beam" Position="${at}"/></Geometry></Geometries><DMXModes><DMXMode Name="Std" Geometry="Base"><DMXChannels>`
        + channel(1, 'Dimmer', fn('Dimmer', 'Dimmer', 0))
        + channel(2, 'Gobo1', fn('Index', 'Gobo1', 0) + fn('Rotate', 'Gobo1', 128))
        + channel(3, 'Gobo1Pos', fn('Pos', 'Gobo1Pos', 0, master(0, 127)) + fn('Spin', 'Gobo1PosRotate', 0, master(128, 255), '<ChannelSet Name="Fast" DMXFrom="200/1" WheelSlotIndex="0"/>'))
        + `</DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>`, 961);
    const light = PatchManager.getFixture(961);
    const { universe, address } = light.getChannelAddresses(light.channels[1])[0];
    const sent = () => { bench.engine._render(bench.now); return [...bench.engine.universes.get(universe).slice(address - 1, address + 1)]; };
    bench.clear();
    Programmer.select([961], 'replace');
    assert.equal(Programmer.setChannelSet('Gobo1PosRotate', 'Fast'), 1);
    assert.deepEqual(sent(), [128, 200]);
    bench.clear();
    bench.run('Park 961 Gobo1PosRotate At 80');
    assert.equal(Programmer.hasValues(), false, 'the programmer stays empty');
    assert.deepEqual(sent(), [128, 204]);
    bench.run('Unpark 961');
    assert.deepEqual(sent(), [0, 0]);
});
