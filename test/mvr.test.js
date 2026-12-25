/* Stage plans (.mvr): reading them and patching their lights. */
const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();

const turn = (axis, degrees) => {
    const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return axis === 'x' ? [[1, 0, 0], [0, c, s], [0, -s, c]] : axis === 'y' ? [[c, 0, -s], [0, 1, 0], [s, 0, c]] : [[c, s, 0], [-s, c, 0], [0, 0, 1]];
};
const HERE = turn('x', 0);
const matrix = (axes, at) => `<Matrix>${[...axes, at].map(row => `{${row.map(n => n.toFixed(6)).join(',')}}`).join('')}</Matrix>`;
const light = (attr, { axes = HERE, at = [0, 0, 0], spec = 'Test@Wash.gdtf', mode = 'Dim RGB', id = '', numeric = '', addresses = [], more = '' } = {}) => `<Fixture ${attr}>${matrix(axes, at)}
    <GDTFSpec>${spec}</GDTFSpec><GDTFMode>${mode}</GDTFMode><FixtureID>${id}</FixtureID>${numeric === '' ? '' : `<FixtureIDNumeric>${numeric}</FixtureIDNumeric>`}
    <Addresses>${addresses.map(([b, a]) => `<Address break="${b}">${a}</Address>`).join('')}</Addresses>${more}</Fixture>`;
const plan = (children) => MVRParser.parse(`<?xml version="1.0" encoding="UTF-8"?><GeneralSceneDescription verMajor="1" verMinor="6" provider="Drawing &amp; Co" providerVersion="3"><Scene><AUXData><Symdef name="x" uuid="1"/></AUXData>
    <Layers><Layer name="Front" uuid="2">${matrix(HERE, [0, 0, 500])}<ChildList>${children}</ChildList></Layer></Layers></Scene></GeneralSceneDescription>`);

/* The place as the 3D view builds it from the patch: z, then y, then x. */
const placed = ({ rx, ry, rz }, point) => {
    const by = (axes, p) => [0, 1, 2].map(i => axes[0][i] * p[0] + axes[1][i] * p[1] + axes[2][i] * p[2]);
    return by(turn('z', rz), by(turn('y', ry), by(turn('x', rx), point))).map(n => Math.round(n * 1000) / 1000 + 0);
};

test('numbers, names, modes and addresses', () => {
    const { provider, lights } = plan([
        light('name="Spot &lt;1&gt;" uuid="a"', { numeric: 7, id: 'A7', addresses: [[1, '2.045'], [0, 557]], more: '<DMXInvertPan>true</DMXInvertPan>' }),
        light('name="" uuid="b"', { id: '12', addresses: [[0, 512]] }),
        light('name="copy" uuid="c" multipatch="b"', { id: '12', addresses: [[0, '1.100']] }),
        light('name="x" uuid="d" multipatch="00000000-0000-0000-0000-000000000000"', { id: 'S.L.', numeric: 0 }),
    ].join(''));
    assert.equal(provider, 'Drawing & Co 3');
    assert.deepEqual(lights.map(l => [l.fid, l.name, l.copy]), [[7, 'Spot <1>', false], [12, '', false], [null, 'copy', true], [null, 'x', false]]);
    assert.deepEqual(lights.map(l => l.addresses), [[{ universe: 2, address: 45 }, { universe: 2, address: 45 }], [{ universe: 1, address: 512 }], [{ universe: 1, address: 100 }], []]);
    assert.deepEqual([lights[0].spec, lights[0].modeName, lights[0].invertPan, lights[0].invertTilt], ['Test@Wash.gdtf', 'Dim RGB', true, false]);
    assert.deepEqual(['0', '', '3.513', '-4', 'x', '513'].map(MVRParser.address), [null, null, null, null, null, { universe: 2, address: 1 }]);
    assert.throws(() => MVRParser.parse('<a/>'), /empty/);
});

test('places: metres, trusses that are turned and angles', () => {
    const { lights } = plan([
        light('name="flat"', { at: [1500, -2000, 4000] }),
        `<Truss name="T" uuid="t">${matrix(turn('z', 90), [1000, 2000, 5000])}<ChildList><GroupObject name="G">${matrix(HERE, [500, 0, 0])}<ChildList>${light('name="in truss"', { at: [100, 0, -200], axes: turn('x', 30) })}</ChildList></GroupObject></ChildList></Truss>`,
        ...[['x', 180], ['y', 90], ['y', -90], ['z', -80]].map(([axis, by]) => light(`name="${axis}"`, { axes: turn(axis, by) }))
    ].join(''));
    assert.deepEqual(lights[0].stage, { x: 1.5, y: -2, z: 4.5, rx: 0, ry: 0, rz: 0 }, 'the layer is 0.5 m up');
    const { x, y, z } = lights[1].stage;
    assert.deepEqual([x, y, z], [1, 2.6, 5.3]);
    /* Down in the light is turned by 30° and then with its truss. */
    assert.deepEqual(placed(lights[1].stage, [0, 0, -1]), [-0.5, 0, -0.866]);
    [['x', 180], ['y', 90], ['y', -90], ['z', -80]].forEach(([axis, by], i) => [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((p, k) => {
        assert.deepEqual(placed(lights[i + 2].stage, p), turn(axis, by)[k].map(n => Math.round(n * 1000) / 1000 + 0), `${axis} ${by}`);
    }));
});

test('import: new lights, known lights and the ones without number or address', () => {
    const [a, b] = bench.generic('LED', 'Dim RGB', 1, 2);
    const led = a.typeKey;
    bench.run('1 At 50'); bench.run('Red At 20'); bench.run('Store Color 1'); bench.run('Store Seq 1 Cue 1'); bench.clear();
    const at = (x) => ({ x, y: 0, z: 5, rx: 0, ry: 0, rz: 0 });
    const events = [];
    const off = PatchManager.on((event) => events.push(event));
    const done = PatchTools.importRig([
        { fid: 1, name: 'Left', typeKey: led, modeName: 'Dim RGB', universe: 9, address: 1, stage: at(1) },
        { fid: 5, name: 'New', typeKey: led, modeName: 'RGB', universe: 9, address: 3, stage: at(2), invertPan: true },
        { fid: 5, name: 'Same number', typeKey: led, modeName: 'RGB', universe: 9, address: 100 },
        { fid: null, name: '', typeKey: led, modeName: 'RGB' }
    ]);
    off();
    assert.deepEqual(events, ['patchChanged'], 'one change');
    assert.deepEqual(done, { added: 3, updated: 1, removed: 0, renumbered: [3, 4], unpatched: [4], overlaps: [1, 5] });
    assert.deepEqual([1, 2, 3, 4, 5].map(fid => PatchManager.getFixture(fid).addressString), ['9.001', b.addressString, '9.100', '9.103', '9.003']);
    assert.deepEqual([PatchManager.getFixture(1).name, PatchManager.getFixture(1).stage.x, PatchManager.getFixture(5).invertPan, PatchManager.getFixture(4).name], ['Left', 1, true, 'LED 4']);
    bench.run('Go Seq 1');
    bench.near(bench.out(1, 'Dimmer'), 50);

    /* Another mode: the data of the light moves along. */
    assert.equal(PatchTools.importRig([{ fid: 1, typeKey: led, modeName: 'RGB', universe: 9, address: 200 }]).updated, 1);
    bench.near(bench.out(1, 'ColorAdd_R'), 10, 1);
    assert.deepEqual(PatchTools.importRig([{ fid: 1, stage: at(7) }, { fid: 77, stage: at(8) }], { mode: 'places' }), { added: 0, updated: 1, removed: 0, renumbered: [], unpatched: [], overlaps: [] });
    assert.deepEqual([PatchManager.getFixture(1).stage.x, PatchManager.getFixture(1).address, PatchManager.getFixture(77)], [7, 200, null]);

    const again = PatchTools.importRig([{ fid: 2, name: 'Only', typeKey: led, modeName: 'RGB', universe: 1, address: 1 }, { fid: null, typeKey: led, modeName: 'RGB' }], { mode: 'replace' });
    assert.deepEqual([again.added, again.updated, again.removed, PatchManager.getAllFixtures().map(f => f.fid)], [1, 1, 4, [2, 6]], 'a light without a number does not take over the data of an old one');
    assert.throws(() => PatchTools.importRig([{ fid: 3, typeKey: 'nothing' }]), /Unknown fixture type/);
    bench.run('Seq 1 Release');
});

test('a big plan does not stop the output', () => {
    const { key } = PatchManager.getTypes()[0];
    const lights = Array.from({ length: 1000 }, (_, i) => ({ fid: i % 3 ? i + 1 : null, typeKey: key, modeName: 'RGB', ...(i % 2 ? { universe: 20 + Math.floor(i / 100), address: (i % 100) * 3 + 1 } : {}) }));
    const from = process.hrtime.bigint();
    const done = PatchTools.importRig(lights, { mode: 'replace' });
    const ms = Number(process.hrtime.bigint() - from) / 1e6;
    assert.deepEqual([PatchManager.count, done.unpatched.length, done.overlaps.length], [1000, 500, 0]);
    assert.ok(ms < 1500, `${ms} ms`);
    if (process.env.LOUD) console.log(ms);
});
