/* Truss, stage and people in the 3D view, and arranging lights on a line, in a circle or on a truss. */
const test = require('node:test');
const { Bench, assert } = require('./bench.js');
['fixture-viewer', 'stage-view', 'stage-edit', 'stage-parts', 'stage-tools', 'stage-lens'].forEach(n => require(`../public/fgm/fgm-${n}.js`));
const bench = new Bench();
globalThis.DMXOutput = { connected: false, universes: new Map() };
globalThis.HCWDB = { getWindows: () => [] };
const E = FGMStageEdit, T = FGMStageTools;

bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 1, 4);

const at = (x, y, z, more = {}) => ({ x, y, z, rx: 0, ry: 0, rz: 0, ...more });
const begin = (list, ids = Object.keys(list).map(Number)) => {
    if (E.drag) E.cancel();
    PatchTools.setPlaces(Object.entries(list).map(([fid, stage]) => ({ fid: Number(fid), stage })));
    FGMStageView._scene = null;
    assert.ok(E.begin(ids));
};
const now = (...keys) => [...E.drag.to].map(([, s]) => (keys.length ? keys : ['x', 'y', 'z']).map(k => s[k]));
const thing = (id) => { const { x, y, z, rz } = Scenery.get(id); return [x, y, z, rz]; };
const near = (a, b, how = 0.002) => bench.near(a.flat(), b.flat(), how);
const fresh = () => bench.show.memory.scenery = {};

test('stage objects come, change and go', () => {
    fresh();
    const truss = Scenery.add('truss', { x: 1, y: 2 });
    assert.deepEqual(Scenery.get(truss), { id: truss, kind: 'truss', x: 1, y: 2, z: 5, rz: 0, l: 3, w: 0.3, h: 0.3 });
    assert.throws(() => Scenery.add('elephant'), /There is no stage object/);
    assert.equal(Scenery.change([{ id: truss, l: 0, rz: 270, kind: 'person', x: 'far' }, { id: 99, x: 1 }]), 1);
    const { l, rz, kind, x } = Scenery.get(truss);
    assert.deepEqual([l, rz, kind, x], [0.05, -90, 'truss', 0], 'never without a size, still a truss');
    assert.deepEqual([Scenery.change(null), Scenery.remove([99]), Scenery.remove([truss]), Scenery.list()], [0, 0, 1, []]);
});

test('copies go on where the first ones end', () => {
    fresh();
    const a = Scenery.add('truss'), [b] = Scenery.copy([a]), pair = Scenery.copy([a, b]);
    assert.deepEqual([b, ...pair].map(thing), [[3, 0, 5, 0], [6, 0, 5, 0], [9, 0, 5, 0]]);
    const turned = Scenery.add('truss', { rz: 90, y: 1 });
    near(thing(Scenery.copy(turned)[0]), [0, 4, 5, 90]);
    const person = Scenery.add('person');
    assert.deepEqual(thing(Scenery.copy([person])[0]), [0.8, 0, 0, 0], 'people keep a gap');
    assert.deepEqual(Scenery.copy([77]), []);
});

test('a new person stands on the stage and beside others', () => {
    fresh();
    Scenery.add('stage', { x: 0, y: 3, rz: 90 });
    assert.deepEqual(Scenery.placeFor('person', 0, 0), { x: 0, y: 0, z: 0.8 }, 'the turned deck reaches to here');
    assert.deepEqual(Scenery.placeFor('person', 3.5, 3), { x: 3.5, y: 3, z: 0 });
    Scenery.add('person', Scenery.placeFor('person', 0, 3));
    near(Object.values(Scenery.placeFor('person', 0, 3)), [0.8, 3, 0.8]);
    assert.equal(Scenery.placeFor('truss', 0, 3).z, 5);
    Scenery.add('truss');
    assert.deepEqual(Scenery.placeFor('truss', 0, 0), { x: 3, y: 0, z: 5 });
});

test('truss that touches is one row', () => {
    fresh();
    const a = Scenery.add('truss'), [b] = Scenery.copy([a]);
    Scenery.add('truss', { x: 3, y: 2 });
    Scenery.add('truss', { x: 6, z: 6 });
    Scenery.add('truss', { x: 10 });
    Scenery.add('truss', { x: -3, rz: 180 });
    const row = Scenery.rowOf(Scenery.get(b));
    near([row.from, row.to].flat(), [-4.5, 0, 4.5, 0]);
    assert.deepEqual([row.z, row.h], [5, 0.3]);
});

test('stage objects are dragged like lights', async () => {
    fresh();
    const ids = [Scenery.add('box'), Scenery.add('box', { x: 2 })];
    FGMStageView._scene = null;
    assert.ok(E.begin(ids, ids[1], true));
    E.turn('z', 88, 15);
    near(now('x', 'y', 'rz'), [[1, -1, 90], [1, 1, 90]]);
    FGMStageView._scene = null;
    near(FGMStageView.scene().things.map(t => t.y), [-1, 1]);
    assert.deepEqual(thing(ids[0]), [0, 0, 0, 0], 'seen here, not sent');
    await E.commit();
    near(ids.map(thing), [[1, -1, 0, 90], [1, 1, 0, 90]]);
});

test('a line, from the first to the last selected light', () => {
    begin({ 1: at(0, 0, 5), 2: at(9, 9, 1), 3: at(3, 0, 6) }, [3, 2, 1]);
    T.line(...T.endsOf([...E.drag.from.values()]));
    assert.deepEqual(now(), [[3, 0, 6], [1.5, 0, 5.5], [0, 0, 5]]);
    begin({ 1: at(2, 1, 5), 2: at(2, 1, 5), 3: at(2, 1, 5) });
    T.line(...T.endsOf([...E.drag.from.values()]));
    assert.deepEqual(now('x'), [[1.5], [2], [2.5]], 'all in one place: side by side');
    E.cancel();
});

test('a circle and a part of it', () => {
    begin({ 1: at(-2, 0, 5, { rx: 180 }), 2: at(0, 0, 5), 3: at(1, 0, 5), 4: at(5, 0, 5) });
    const c = T.circleFor([...E.drag.from.values()]);
    assert.deepEqual(c, { middle: [1, 0, 5], radius: 2, start: 180, arc: 360, face: 'keep' });
    T.circle(c);
    near(now(), [[-1, 0, 5], [1, -2, 5], [3, 0, 5], [1, 2, 5]]);
    assert.equal([...E.drag.to][0][1].rx, 180);
    T.circle({ ...c, arc: 180, face: 'out' });
    near(now(), [[-1, 0, 5], [0, -1.732, 5], [2, -1.732, 5], [3, 0, 5]]);
    /* The front of a light is at -y. */
    const front = (rz) => [Math.sin(rz * Math.PI / 180), -Math.cos(rz * Math.PI / 180)];
    [...E.drag.to].forEach(([, s]) => near(front(s.rz), [(s.x - 1) / 2, s.y / 2]));
    T.circle({ ...c, face: 'in' });
    [...E.drag.to].forEach(([, s]) => near(front(s.rz), [(1 - s.x) / 2, -s.y / 2]));
    E.cancel();
});

test('the same gaps, the outer lights stay', () => {
    begin({ 1: at(2.9, 1, 5), 2: at(6, 0, 5), 3: at(0, 0, 5), 4: at(0.5, 0, 4) });
    T.gaps();
    near(now(), [[4, 1, 5], [6, 0, 5], [0, 0, 5], [2, 0, 4]]);
    begin({ 1: at(1, 1, 5), 2: at(1, 1, 5) });
    assert.equal(T.gaps(), null);
    E.cancel();
});

test('mirror left and right', () => {
    const light = at(-3, 1, 5, { rx: 20, ry: 30, rz: 40 });
    begin({ 1: light, 2: at(-1, 1, 5), 3: at(0, 0, 0), 4: at(0, 0, 0) });
    T.mirror(new Map([[4, 1], [3, 2]]));
    assert.deepEqual([...E.drag.to.values()], [light, at(-1, 1, 5), at(1, 1, 5), at(3, 1, 5, { rx: 20, ry: -30, rz: -40 })]);
    /* What it shines at is mirrored too. */
    const beam = (s, v) => FGMStageView.turn(FGMStageView._stagePlace(s).r, v);
    const [a, b] = [beam(light, [0, 0, -1]), beam(E.drag.to.get(4), [0, 0, -1])];
    near([-a[0], a[1], a[2]], b);
    T.mirror();
    assert.deepEqual(now('x'), [[3], [1], [0], [0]]);
    E.cancel();
});

test('lights on the nearest truss', () => {
    fresh();
    const a = Scenery.add('truss', { y: 2 });
    Scenery.copy([a]);
    Scenery.add('truss', { y: -8 });
    begin({ 1: at(0, 1, 4), 2: at(0, 1, 4), 3: at(0, 1, 4, { rx: 180 }) });
    const truss = T.trussFor([...E.drag.from.values()]);
    assert.equal(truss.y, 2);
    T.onTruss(Scenery.rowOf(truss));
    near(now(), [[-0.5, 2, 5], [1.5, 2, 5], [3.5, 2, 5.3]]);
    fresh();
    assert.equal(T.trussFor([...E.drag.from.values()]), null);
    E.cancel();
});

test('every stage object has pieces inside its size', () => {
    SceneryCore.KINDS.forEach(({ key, l, w, h }) => {
        const pieces = FGMStageParts.piecesOf({ id: 1, kind: key, x: 0, y: 0, z: 0, rz: 0, l, w, h });
        assert.ok(pieces.length, key);
        pieces.forEach(p => {
            assert.ok(['box', 'tube', 'ball'].includes(p.shape) && FGMStageParts.LOOKS[p.look], `${key} ${p.shape} ${p.look}`);
            assert.ok([...p.at, ...p.size, ...p.place.t].every(Number.isFinite), key);
        });
        const corners = FGMStageParts.cornersOf({ id: 1, kind: key, x: 1, y: 0, z: 2, rz: 90, l, w, h });
        const size = [0, 1, 2].map(k => Math.max(...corners.map(c => c[k])) - Math.min(...corners.map(c => c[k])));
        near(size, [w, l, h]);
    });
});

test('what a line of sight hits', () => {
    const deck = { x: 0, y: 5, z: 0, rz: 90, l: 2, w: 6, h: 1 }, hit = (from, dir) => FGMStageParts.distanceTo(deck, { from, dir });
    near([hit([0, 5, 11], [0, 0, -1]), hit([2.9, 5.9, 11], [0, 0, -1]), hit([-10, 5, 0.5], [1, 0, 0])], [10, 10, 7]);
    assert.deepEqual([hit([0, 6.1, 11], [0, 0, -1]), hit([0, 5, 11], [0, 0, 1]), hit([-10, 5, 1.5], [1, 0, 0]), hit([0, 5, 0.5], [1, 0, 0])], [null, null, null, null]);
});

test('the camera', () => {
    const lens = new FGMStageLens({ yaw: 0, pitch: 0, distance: 10, x: 0, y: 0, z: 2 }, { x: 0, y: 0, w: 1000, h: 500 });
    near(lens.from, [0, -10, 2]);
    assert.deepEqual(lens.flat(lens.see([0, 0, 2])), { x: 500, y: 250 });
    const p = lens.flat(lens.see([1, 0, 3]));
    near([p.x, p.y], [560, 190], 0.01);
    assert.equal(lens.clip(lens.see([0, -20, 2]), lens.see([1, -30, 2])), null, 'behind the camera');
    assert.equal(FGMStageLens.outline([[0, 0], [4, 0], [4, 4], [0, 4], [2, 2], [2, 0]].map(([x, y]) => ({ x, y }))).length, 4);
});
