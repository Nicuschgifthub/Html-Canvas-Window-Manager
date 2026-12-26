const test = require('node:test');
const { Bench, assert } = require('./bench.js');
require('../public/fgm/fgm-fixture-viewer.js');
require('../public/fgm/fgm-stage-view.js');
const bench = new Bench();
globalThis.DMXOutput = { connected: false, universes: new Map() };

bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 1, 2);
bench.generic('LED', 'RGB', 11, 12);
bench.custom(Bench.pixels('Bar', [[0, 0], [0.1, 0], [0.2, 0], [0.3, 0]]), 31);
PatchTools.setStage([1], { x: 2, y: 3, z: 5, rx: 0, ry: 0, rz: 0 });

const light = (fid) => { FGMStageView._scene = null; return FGMStageView.scene().lights.find(l => l.fid === fid); };
const beam = (fid) => light(fid).beams[0];
test.afterEach(() => bench.clear());

test('a hanging head shines down, pan and tilt turn it', () => {
    bench.run('1 At Full');
    bench.near(beam(1).to, [0, 0, -1], 0.01);
    assert.equal(beam(1).level, 1);
    bench.near(beam(1).from.slice(0, 2), [2, 3], 0.01);
    assert.ok(beam(1).from[2] < 5 && beam(1).from[2] > 4);
    bench.run('1 Tilt At 90');
    const side = beam(1).to;
    bench.near([Math.hypot(side[0], side[1]), side[2]], [1, 0], 0.02);
    bench.run('1 Pan At 90');
    const turned = beam(1).to;
    bench.near(side[0] * turned[0] + side[1] * turned[1], 0, 0.02);
    PatchManager.updateFixture(1, { invertPan: true });
    bench.near(beam(1).to, turned.map(v => -v), 0.02);
    PatchManager.updateFixture(1, { invertPan: false });
});

test('a light that stands on the floor shines up', () => {
    PatchTools.setStage([1], { x: 0, y: 0, z: 0, rx: 180, ry: 0, rz: 0 });
    bench.near(beam(1).to, [0, 0, 1], 0.01);
    assert.ok(beam(1).from[2] > 0);
    PatchTools.setStage([1], { x: 2, y: 3, z: 5, rx: 0, ry: 0, rz: 0 });
});

test('lights without a place hang in rows of ten', () => {
    const { unplaced } = FGMStageView.scene();
    assert.equal(unplaced, 14);
    const at = new Set(FGMStageView.scene().lights.filter(l => l.fid !== 1).map(l => l.place.join()));
    assert.equal(at.size, 14, 'none on top of another');
});

test('colour and brightness', () => {
    bench.run('11 At 50');
    Mapping._applyColor({ r: 255, g: 0, b: 0 });
    assert.equal(beam(11).color, '#ff0000');
    bench.near(beam(11).level, 0.5, 0.01);
    assert.equal(beam(12).level, 0);
});

test('every pixel is a light source of its own', () => {
    bench.run('31 At Full'); bench.run('31.2 Red At 0');
    const { beams, boxes } = light(31);
    assert.equal(beams.length, 4);
    assert.equal(new Set(beams.map(b => b.from.map(v => v.toFixed(3)).join())).size, 4);
    assert.deepEqual(beams.map(b => b.color), ['#ffffff', '#00ffff', '#ffffff', '#ffffff']);
    assert.ok(boxes.length >= 1 && boxes[0].size[0] >= 0.3);
});

test('prism and frost, as the light names them', () => {
    const at = '{1,0,0,0}{0,1,0,0}{0,0,1,0}{0,0,0,1}';
    const set = (name, from) => `<ChannelSet Name="${name}" DMXFrom="${from}/1"/>`;
    const channel = (a, offset, sets = '') => `<DMXChannel DMXBreak="1" Offset="${offset}" Geometry="Base"><LogicalChannel Attribute="${a}"><ChannelFunction Name="${a}" Attribute="${a}" DMXFrom="0/1" Default="0/1" PhysicalFrom="0" PhysicalTo="1">${sets}</ChannelFunction></LogicalChannel></DMXChannel>`;
    bench.custom(`<GDTF DataVersion="1.2"><FixtureType Name="Prisma" ShortName="Prisma" Manufacturer="Test"><AttributeDefinitions><Attributes><Attribute Name="Dimmer" Feature="Dimmer.Dimmer"/><Attribute Name="Prism1" Feature="Beam.Beam"/><Attribute Name="Frost1" Feature="Beam.Beam"/></Attributes></AttributeDefinitions>`
        + `<Geometries><Beam Name="Base" Position="${at}"/></Geometries><DMXModes><DMXMode Name="Std" Geometry="Base"><DMXChannels>${channel('Dimmer', 1)}`
        + channel('Prism1', 2, [set('Open', 0), set('Prism 1 - 6 - facet linear - Indexing', 20), set('Prism 2 - 8 - facet circular', 60), set('Prism 2', 100), set('5-Facet-Prisma', 140), set('Prism', 180), set('16-Facet', 220)].join(''))
        + `${channel('Frost1', 3)}</DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>`, 901);
    const fixture = PatchManager.getFixture(901);
    const look = () => FGMFixtureViewer.opticsOf(fixture, FGMFixtureViewer.reader(fixture));
    const prism = (raw) => { Programmer.setAttributeRaw('Prism1', raw / 255, [901]); const p = look().prism; return p && [p.facets, p.linear]; };
    assert.deepEqual([5, 30, 70, 110, 150, 190, 230].map(prism), [null, [6, true], [8, false], [3, false], [5, false], [3, false], [8, false]]);
    assert.equal(look().soft, 0);
    bench.run('901 Frost1 At 100');
    assert.equal(look().soft, 1);
});

test('shutters that are shut, wheels that stand still, zoom from wide to narrow', () => {
    const shut = ['Closed', 'Shutter Close', 'Blackout'], other = ['Open', 'Open/Closed', 'Close to open slow', 'StrobePulseClose', 'Shutter1 1', 'Pulse close fast'];
    assert.deepEqual([...shut, ...other].map(name => FGMFixtureViewer._isShut(name)), [...shut.map(() => true), ...other.map(() => false)]);
    const spin = (name, from, to, phys) => FGMFixtureViewer._spinOf({ fn: { physicalFrom: from, physicalTo: to }, set: name && { name }, norm: 0, phys }, 360);
    assert.deepEqual([spin('No rotation', 0, 0, 0), spin('Stop', -90, 90, 0.4), spin('', -90, 90, 0), spin('Fast', -90, 90, 60), spin('', 0, 0, 0)], [0, 0, 0, 60, -180]);
    const wide = (from, to, norm) => FGMFixtureViewer.wideness({ fn: { physicalFrom: from, physicalTo: to }, norm });
    assert.deepEqual([wide(5, 50, 0.2), wide(50, 5, 0.2), wide(0, 1, 1), wide(1, 0, 1)], [0.2, 0.8, 1, 0]);
});
