/* Dragging lights in the 3D view and pointing moving heads at a place. */
const test = require('node:test');
const { Bench, assert } = require('./bench.js');
require('../public/fgm/fgm-fixture-viewer.js');
require('../public/fgm/fgm-stage-view.js');
require('../public/fgm/fgm-stage-edit.js');
const bench = new Bench();
globalThis.DMXOutput = { connected: false, universes: new Map() };
globalThis.HCWDB = { getWindows: () => [] };
const E = FGMStageEdit, V = FGMStageView;

bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 1, 4);
bench.generic('LED', 'RGB', 11, 4);
bench.custom(Bench.twin(), 21);

const at = (x, y, z, more = {}) => ({ x, y, z, rx: 0, ry: 0, rz: 0, ...more });
const place = (list) => PatchTools.setPlaces(Object.entries(list).map(([fid, stage]) => ({ fid: Number(fid), stage })));
const stage = (fid) => PatchManager.getFixture(fid).stage;
const scene = () => { V._scene = null; return V.scene().lights; };
const light = (fid) => scene().find(l => l.fid === fid);
/* How far (m) the beam of a light passes from a point. */
const miss = (fid, point, n = 0) => {
    const { from, to } = light(fid).beams[n];
    const w = point.map((v, k) => v - from[k]);
    return Math.hypot(...E._cross(w, to)) + (E._dot(w, to) < 0 ? 100 : 0);
};
const aim = async (fids, point, way = null) => { Programmer.select(fids); scene(); E.beginAim(0); E.aim(point, way); E.endAim(); await new Promise(setImmediate); };

test.beforeEach(() => { bench.clear(); place({ 1: at(-3, 0, 5), 2: at(-1, 0, 5), 3: at(1, 0, 5), 4: at(3, 0, 5) }); scene(); });

test('lights slide together, the grabbed one lands on the raster', async () => {
    place({ 1: at(-3.1, 0, 5) });
    scene();
    assert.ok(E.begin([1, 2], 1));
    assert.deepEqual(E.slide([0.2, 0, 0], 0.5), [0, 0, 0], 'a small move does nothing yet');
    E.slide([0.7, 0, -1.1], 0.5);
    assert.deepEqual([light(1).place, light(2).place, stage(1).x], [[-2.5, 0, 4], [-0.4, 0, 4], -3.1], 'seen here, not sent');
    await E.commit();
    assert.deepEqual([stage(1), stage(2), stage(3)], [at(-2.5, 0, 4), at(-0.4, 0, 4), at(1, 0, 5)]);
    assert.deepEqual(light(1).place, [-2.5, 0, 4]);

    E.begin([1]);
    E.slide([5, 5, 5]);
    E.cancel();
    assert.deepEqual([light(1).place, stage(1)], [[-2.5, 0, 4], at(-2.5, 0, 4)], 'given up, nothing happened');
});

test('a light without a place gets one, the others stay where they hang', async () => {
    const before = [12, 13, 14].map(fid => light(fid).place);
    E.begin([11]);
    const from = [...light(11).place];
    E.slide([0, -2, 0]);
    await E.commit();
    assert.deepEqual([stage(11).x, stage(11).y], [from[0], from[1] - 2]);
    assert.deepEqual([12, 13, 14].map(fid => light(fid).place), before);
    PatchManager.updateFixture(11, { stage: null });
});

test('turning a group and every light where it hangs', async () => {
    E.begin([1, 2, 3, 4]);
    assert.equal(E.turn('z', 91, 15), 90);
    await E.commit();
    assert.deepEqual([stage(1), stage(4)], [at(0, -3, 5, { rz: 90 }), at(0, 3, 5, { rz: 90 })]);
    scene();
    E.begin([1, 2, 3, 4]);
    E.turn('x', 180, 15, true);
    await E.commit();
    assert.deepEqual([stage(1).x, stage(1).y, stage(1).z], [0, -3, 5]);
    bench.run('1 At Full');
    bench.near(light(1).beams[0].to, [0, 0, 1], 0.01);

    /* Any mix of turns gives the same rotation when it is written as three angles. */
    for (const s of [at(0, 0, 0, { rx: 40, ry: 20, rz: -110 }), at(0, 0, 0, { rx: 170, ry: -60, rz: 33 }), at(0, 0, 0, { rx: 25, ry: 90, rz: 10 })]) {
        const { r } = V._stagePlace(s);
        bench.near(V._stagePlace({ x: 0, y: 0, z: 0, ...E.anglesOf(r) }).r, r, 1e-4);
    }
});

test('hanging lights stand and hang again', async () => {
    await E.flip([1, 2]);
    assert.deepEqual([stage(1), stage(3).rx], [at(-3, 0, 5, { rx: 180 }), 0]);
    scene();
    await E.flip([1, 2]);
    assert.equal(stage(1).rx, 0);
});

test('heads point at a place, however they hang', async () => {
    place({ 2: at(-1, 0, 0, { rx: 180 }), 3: at(1, 0, 5, { rz: 70 }), 4: at(3, 0, 5, { rx: 30, ry: 15, rz: 20 }) });
    PatchManager.updateFixture(3, { invertPan: true, invertTilt: true });
    for (const point of [[0, 0, 0], [2, -3, 0], [-4, 6, 1.7], [-3, 0, 0], [0, -20, 3]]) {
        await aim([1, 2, 3, 4], point);
        assert.deepEqual(E.missed, []);
        [1, 2, 3, 4].forEach(fid => bench.near(miss(fid, point), 0, 0.01));
    }
    PatchManager.updateFixture(3, { invertPan: false, invertTilt: false });
});

test('heads take the short way and keep their shape when they move together', async () => {
    await aim([1], [-3, 4, 0]);
    const before = Programmer.getAttributeState('Pan', [1]).physical;
    await aim([1], [-3.3, 4, 0]);
    assert.ok(Math.abs(Programmer.getAttributeState('Pan', [1]).physical - before) < 10);
    await aim([1], [-3, -4, 0]);
    assert.ok(Math.abs(Programmer.getAttributeState('Pan', [1]).physical - before) < 10, 'over the middle: tilt, no pan by 180°');

    bench.clear();
    /* Where they shine at first, about straight down. */
    const spots = [1, 2, 3, 4].map(fid => { const { from, to } = light(fid).beams[0]; return E.onPlane({ from, dir: to }, [0, 0, 0], [0, 0, 1]); });
    await aim([1, 2, 3, 4], null, [0, 3, 0]);
    spots.forEach(([x, y], i) => bench.near(miss(i + 1, [x, y + 3, 0]), 0, 0.01));
});

test('a head that cannot get there goes as near as it can', async () => {
    place({ 21: at(0, 0, 5) });
    await aim([21], [1, 2, 0]);
    assert.deepEqual(E.missed, []);
    await aim([21], [0, 1, 40]);
    assert.deepEqual(E.missed, [21]);
    assert.ok(light(21).beams[0].to[2] > -0.05, 'as high as it goes');
});

test('lights that cannot move are left alone', async () => {
    Programmer.select([11, 12]);
    scene();
    assert.equal(E.beginAim(), false);
    await aim([1, 11], [0, 0, 0]);
    assert.equal(Programmer.hasValues(11), false);
});

test('lines of sight', () => {
    const ray = { from: [0, -10, 5], dir: [0, 1, -0.5] };
    bench.near(E.onPlane(ray, [0, 0, 0], [0, 0, 1]), [0, 0, 0], 1e-9);
    assert.equal(E.onPlane({ from: [0, 0, 5], dir: [0, 1, 0.1] }, [0, 0, 0], [0, 0, 1]), null);
    bench.near(E.alongAxis({ from: [3, -10, 1], dir: [0, 1, 0] }, [1, 0, 1], [1, 0, 0]), 2, 1e-9);
    assert.equal(E.alongAxis({ from: [0, -10, 0], dir: [0, 1, 0] }, [0, 0, 0], [0, 1, 0]), null);
});
