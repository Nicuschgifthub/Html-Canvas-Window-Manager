const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();
const EffectEngine = require('../server/effect-engine.js');

const T = GLOBAL_TYPES.POOLS.TYPES;
const colors = (ref) => ['ColorAdd_R', 'ColorAdd_G', 'ColorAdd_B'].map(a => bench.out(ref, a)[0]);
const effect = (def, fids) => Effects.create([{ name: 'Test', attribute: 'Dimmer', wave: 'ramp', bpm: 60, spread: 0, ...def }], fids)[0];
const same = (values) => values.every(v => v === values[0]);

const slow = () => {
    const channel = (offset, a, snap, more = '') => `<DMXChannel DMXBreak="1" Offset="${offset}" Geometry="Base"><LogicalChannel Attribute="${a}" Snap="${snap}"><ChannelFunction Name="${a}" Attribute="${a}" DMXFrom="0/1" Default="0/1" ${more}/></LogicalChannel></DMXChannel>`;
    return `<GDTF DataVersion="1.2"><FixtureType Name="Slow" ShortName="Slow" Manufacturer="Test"><AttributeDefinitions><Attributes>`
        + `<Attribute Name="Dimmer" Pretty="Dim" Feature="Dimmer.Dimmer"/><Attribute Name="Pan" Pretty="Pan" Feature="Position.PanTilt"/><Attribute Name="Zoom" Pretty="Zoom" Feature="Focus.Focus"/></Attributes></AttributeDefinitions>`
        + `<Geometries><Geometry Name="Base" Position="{1,0,0,0}{0,1,0,0}{0,0,1,0}{0,0,0,1}"/></Geometries><DMXModes><DMXMode Name="Std" Geometry="Base"><DMXChannels>`
        + `${channel(1, 'Dimmer', 'No')}${channel(2, 'Pan', 'No', 'RealFade="4"')}${channel(3, 'Zoom', 'Yes')}</DMXChannels></DMXMode></DMXModes></FixtureType></GDTF>`;
};

bench.generic('Dimmer', '16 bit', 1, 8);
bench.generic('LED', 'RGB', 11, 4);
bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 31, 2);
bench.custom(slow(), 51, 1);

test('speed groups', () => {
    const e = effect({ speedGroup: 'A' }, [1]);
    assert.equal(Speed.bpm('A'), 60);
    bench.wait(500);
    bench.near(bench.out(1, 'Dimmer'), [50]);
    bench.run('Speed A At 120');
    bench.near(bench.out(1, 'Dimmer'), [50], 2);
    bench.wait(125);
    bench.near(bench.out(1, 'Dimmer'), [75], 2);
    bench.run('Speed A At 0');
    bench.wait(5000);
    bench.near(bench.out(1, 'Dimmer'), [75], 2);
    Speed.set('A', 100); Speed.scale('A', 2);
    assert.equal(Speed.bpm('A'), 200);
    assert.equal(Speed.bpm('B'), 60);
    Effects.update(e.id, { speedGroup: null });
    assert.equal(SpeedGroups.of(Effects.get(e.id)), 60);
    assert.match(bench.error('Speed X At 3'), /A, B, C, D/);
    bench.clear();
});

test('tap tempo', () => {
    [0, 500, 500, 500].forEach(ms => { bench.now += ms; bench.run('Tap B'); });
    assert.equal(Speed.bpm('B'), 120);
    bench.now += 5000; bench.run('Tap B');
    assert.equal(Speed.bpm('B'), 120, 'one tap after a break changes nothing');
    bench.now += 1000; bench.run('Tap B');
    assert.equal(Speed.bpm('B'), 60);
});

test('beat detector', () => {
    const listen = (bpm, noise) => {
        const d = new BeatDetector();
        let seed = 7;
        const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        for (let at = 0; at < 12000; at += 20) {
            const into = at % (60000 / bpm);
            d.feed(Math.max(0, 0.8 * Math.exp(-into / 90)) + random() * noise, at);
        }
        return d.bpm();
    };
    [90, 124, 128, 150].forEach(bpm => bench.near(listen(bpm, 0.15), bpm, bpm * 0.02));
    const quiet = new BeatDetector();
    for (let at = 0; at < 5000; at += 20) quiet.feed(0.01, at);
    assert.equal(quiet.bpm(), null);
});

test('blocks and groups', () => {
    effect({ spread: 1, blocks: 2 }, [1, 2, 3, 4, 5, 6, 7, 8]);
    bench.wait(1000);
    let v = bench.outs([1, 2, 3, 4, 5, 6, 7, 8], 'Dimmer');
    assert.deepEqual([v[0], v[2], v[4], v[6]], [v[1], v[3], v[5], v[7]]);
    assert.equal(new Set(v).size, 4);
    bench.clear();
    effect({ spread: 1, groups: 4 }, [1, 2, 3, 4, 5, 6, 7, 8]);
    bench.wait(1000);
    v = bench.outs([1, 2, 3, 4, 5, 6, 7, 8], 'Dimmer');
    assert.deepEqual(v.slice(0, 4), v.slice(4));
    assert.equal(new Set(v).size, 4);
    bench.clear();
});

test('a chase with Groups, Blocks or Wings always has a light on', () => {
    const chase = EffectsStore.TEMPLATES.find(t => t.key === 'dimmer-chase').build()[0];
    const refs = bench.generic('Dimmer', '16 bit', 901, 7).map(f => f.fid);
    const looks = (extra) => {
        bench.clear();
        Effects.create([{ ...chase, ...extra }], refs, {});
        const seen = [];
        for (let i = 0; i < 100; i++) { bench.wait(25); seen.push(bench.outs(refs, 'Dimmer').map(v => (v > 0 ? 1 : 0)).join('')); }
        return seen;
    };
    for (const extra of [{}, { groups: 4 }, { groups: 2 }, { blocks: 2 }, { wings: 2 }, { wings: 3 }]) {
        const dark = looks(extra).filter(look => !look.includes('1')).length;
        assert.ok(dark <= 2, `${JSON.stringify(extra)}: dark in ${dark} of 100 pictures`);
    }
    looks({ wings: 2 }).forEach(look => assert.equal(look, [...look].reverse().join(''), 'mirrored'));
    bench.clear();
});

test('rainbow in the programmer and in a cue', () => {
    bench.run('11 At Full');
    effect({ attribute: 'Rainbow', bpm: 60 }, [11]);
    bench.near(colors(11), [100, 0, 0], 2);
    bench.wait(1000 / 3);
    bench.near(colors(11), [0, 100, 0], 6);
    bench.wait(1000 / 3);
    bench.near(colors(11), [0, 0, 100], 6);
    bench.run('Store Cue 1 Seq 1');
    const before = colors(11);
    bench.run('Seq 1 Go');
    bench.clear();
    bench.near(colors(11), before, 3);
    bench.wait(500);
    assert.ok(!same([before, colors(11)].map(String)), 'the rainbow runs on in the cue');
    assert.ok([...Sequences.effectChannels()].length >= 3);
    bench.run('Seq 1 Off'); bench.wait(3000);
    assert.equal(Sequences.effectChannels().size, 0);
});

test('a tapped effect only warns about lights that cannot do it', () => {
    const tap = (attribute, line) => {
        const { preset } = effect({ attribute }, []);
        bench.run(line);
        Pools.message = null;
        Pools._recallEffect(preset);
        bench.clear();
        return Pools.currentMessage();
    };
    assert.equal(tap('Rainbow', '11 Thru 14'), null);
    assert.equal(tap('Rainbow', '31 Thru 32'), null);
    assert.equal(tap('Rainbow', '1 + 11'), 'Test: 1 selected fixture has no Rainbow');
    assert.equal(tap('Pan', '11 Thru 12 + 31'), 'Test: 2 selected fixtures have no Pan');
    assert.equal(tap('Dimmer', '1 Thru 4'), null);
});

test('phaser with several attributes', () => {
    bench.run('31 Thru 32'); bench.run('Pan At 0'); bench.run('Tilt At 0'); bench.run('Store Position 1'); bench.run('Clear'); bench.run('Clear');
    bench.run('31 Thru 32'); bench.run('Pan At 90'); bench.run('Tilt At 45'); bench.run('Store Position 2');
    bench.clear();
    const [low, high] = [1, 2].map(slot => { bench.run('31'); bench.run(`Position ${slot}`); const v = [bench.out(31, 'Pan')[0], bench.out(31, 'Tilt')[0]]; bench.clear(); return v; });
    const made = Effects.createPhaser([{ pool: T.POSITION, slot: 1 }, { pool: T.POSITION, slot: 2 }], [31, 32], { bpm: 60, curve: 'linear' });
    assert.deepEqual(made.map(e => e.attribute).sort(), ['Pan', 'Tilt']);
    bench.near([bench.out(31, 'Pan')[0], bench.out(31, 'Tilt')[0]], low);
    bench.wait(250);
    bench.near([bench.out(31, 'Pan')[0], bench.out(31, 'Tilt')[0]], low.map((v, i) => (v + high[i]) / 2), 2);
    bench.wait(250);
    bench.near([bench.out(31, 'Pan')[0], bench.out(31, 'Tilt')[0]], high, 2);
    bench.run('31 Thru 32 Pan At 0'); bench.run('Store Position 2 Merge');
    bench.run('Clear');
    Programmer.clear();
    bench.near(bench.out(31, 'Pan'), [low[0]], 2);
    bench.run('31 At 80');
    const id = Effects.addProgrammerStep(made[0].id);
    assert.equal(Effects.get(id).steps.length, 3);
    assert.ok(Effects.list().some(e => e.attribute === 'Dimmer'));
    assert.throws(() => Effects.setSteps(id, []), /two steps/);
    bench.clear();
    assert.throws(() => Effects.createPhaser([{ pool: T.POSITION, slot: 1 }], [31]), /two steps/);
});

test('copy a curve', () => {
    const a = effect({ wave: 'custom', points: [{ pos: 0, value: 1, curve: 'step' }, { pos: 0.5, value: 0.2, curve: 'step' }] }, [1]);
    const b = effect({}, [2]);
    assert.ok(Effects.copyCurve(a.id, b.id));
    bench.wait(100);
    bench.near(bench.outs([1, 2], 'Dimmer'), [100, 100]);
    bench.wait(500);
    bench.near(bench.outs([1, 2], 'Dimmer'), [20, 20]);
    assert.notEqual(Effects.get(a.id).points, Effects.get(b.id).points);
    bench.clear();
});

test('own fade per attribute group', () => {
    bench.run('31 At 0'); bench.run('Pan At 0'); bench.run('Store Cue 1 Seq 5');
    bench.run('31 At 100'); bench.run('Pan At 270'); bench.run('Store Cue 2 Seq 5');
    bench.clear();
    Sequences.updateCue(5, 2, { fade: 2, fades: { Position: 4, Nonsense: 3, Color: '' } });
    assert.deepEqual(Sequences.getCue(5, 2).fades, { Position: 4 });
    bench.run('Cue 1 Seq 5'); bench.wait(100);
    const start = bench.out(31, 'Pan')[0];
    bench.run('Cue 2 Seq 5'); bench.wait(8000);
    const end = bench.out(31, 'Pan')[0];
    bench.run('Cue 1 Seq 5'); bench.wait(100);
    bench.run('Cue 2 Seq 5'); bench.wait(2000);
    bench.near(bench.out(31, 'Dimmer'), [100]);
    bench.near(bench.out(31, 'Pan'), [(start + end) / 2], 2);
    bench.wait(1000);
    bench.near(bench.out(31, 'Pan'), [start + (end - start) * 0.75], 2);
    bench.run('Cue 1 Seq 5');
    Sequences.updateCue(5, 1, { fade: 0 });
    bench.wait(3000);
    bench.near(bench.out(31, 'Pan'), [start]);
    Sequences.updateCue(5, 2, { fades: {} });
    assert.equal(Sequences.getCue(5, 2).fades, undefined);
    bench.run('Seq 5 Off'); bench.wait(3000);
});

test('snap and real fade', () => {
    bench.run('51 At 0'); bench.run('Zoom At 0'); bench.run('Pan At 0'); bench.run('Store Cue 1 Seq 6');
    bench.run('51 At 100'); Programmer.setAttribute('Zoom', 1); Programmer.setAttribute('Pan', 1);
    bench.run('Store Cue 2 Seq 6'); bench.run('Store Cue 3 Seq 6');
    bench.clear();
    Sequences.updateCue(6, 2, { fade: 1 });
    Sequences.updateCue(6, 3, { trig: 'follow' });
    bench.run('Cue 1 Seq 6'); bench.wait(100);
    bench.run('Cue 2 Seq 6'); bench.wait(500);
    bench.near(bench.out(51, 'Zoom'), [100]);
    bench.near(bench.out(51, 'Dimmer'), [50], 3);
    bench.wait(1000);
    assert.equal(bench.playback.players.get(6).cueNo, 3);
    Sequences.update(6, { settings: { realFade: true } });
    bench.run('Cue 1 Seq 6'); bench.wait(100);
    bench.run('Cue 2 Seq 6'); bench.wait(3500);
    assert.equal(bench.playback.players.get(6).cueNo, 2, 'waits for the light');
    bench.wait(1000);
    assert.equal(bench.playback.players.get(6).cueNo, 3);
    bench.run('Seq 6 Off'); bench.wait(3000);
});

test('programmer time', () => {
    bench.run('Programmer Time 2');
    bench.out(1, 'Dimmer');
    bench.run('1 At 100');
    bench.near(bench.out(1, 'Dimmer'), [0]);
    bench.wait(1000);
    bench.near(bench.out(1, 'Dimmer'), [50], 2);
    bench.run('1 At 50');
    bench.near(bench.out(1, 'Dimmer'), [50], 2);
    bench.wait(2100);
    bench.near(bench.out(1, 'Dimmer'), [50]);
    Programmer.live(() => bench.run('1 At 20'));
    bench.near(bench.out(1, 'Dimmer'), [20], 1);
    bench.run('Clear'); bench.run('Clear');
    bench.near(bench.out(1, 'Dimmer'), [20], 1);
    bench.wait(1000);
    bench.near(bench.out(1, 'Dimmer'), [10], 2);
    bench.wait(1200);
    bench.near(bench.out(1, 'Dimmer'), [0]);
    assert.equal(bench.engine.programmer.running, false);
    bench.run('PT 0');
    bench.run('1 At 100');
    bench.near(bench.out(1, 'Dimmer'), [100]);
    bench.clear();
});

test('two screens that make an effect at the same time get two slots', () => {
    bench.clear();
    [...Effects.list()].forEach(e => Effects.remove(e.id));
    const make = () => Effects.create([{ name: 'A', attribute: 'Dimmer' }, { name: 'A', attribute: 'Pan' }], [31], { preset: 4, running: false });
    assert.deepEqual([make(), make()].map(list => list.map(e => e.preset)), [[4, 4], [1, 1]]);
    const steps = [{ pool: T.POSITION, slot: 1 }, { pool: T.POSITION, slot: 2 }];
    assert.deepEqual([4, 9].map(preset => Effects.createPhaser(steps, [], { preset })[0]).map(e => [e.preset, e.name]), [[2, 'Phaser 2'], [9, 'Phaser 9']]);
    [...Effects.list()].forEach(e => Effects.remove(e.id));
});
