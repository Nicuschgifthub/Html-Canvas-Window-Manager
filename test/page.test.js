const test = require('node:test');
const { Screen, nap, beat, patch, assert } = require('./page.js');

let screen;
const titles = () => screen.windows().map(w => w.label);
const settings = () => screen.run('HCWDB.getWindowById(1012)');

test.before(async () => {
    patch('Dimmer', undefined, 1, 4);
    patch('LED', 'RGBW', 11, 1);
    Programmer.select([1, 2], 'replace');
    Programmer.setAttribute('Dimmer', 1);
    screen = await new Screen().ready();
    screen.page(1);
    await screen.addWindow('fader', 200, 100, 100, 400);
    await screen.addWindow('colorMap', 400, 0, 600, 600);
    await screen.assign('1.001', { type: 'grandMaster' });
    await screen.assign('1.002', { type: 'color' });
    await screen.sync();
    screen.frame();
});

test('a trackpad moves a fader only as far as the fingers go', async () => {
    const { x, y } = screen.byLoc('1.001');
    const swipe = async (count, deltaY, deltaX = 0) => {
        for (let i = 0; i < count; i++) { screen.wheel(x + 50, y + 200, deltaY, { deltaX }); await beat(); }
        await nap(40);
        return Math.round(Masters.grandMaster * 100);
    };
    assert.equal(await swipe(12, 2), 99);
    assert.equal(await swipe(10, 0, 3), 99, 'sideways');
    assert.equal(await swipe(1, 100), 95, 'one step of a mouse wheel');
    assert.equal(await swipe(1, 5000), 91, 'never more than one step');
});

test('the colour picker keeps the colour in the dark and the white of the light', async () => {
    Programmer.clear();
    Programmer.select([11], 'replace');
    await nap(60);
    screen.frame();
    const field = screen.byLoc('1.002').contextfield;
    const { map, valueFader } = field.renderProps;
    for (const colorMix of ['direct', 'white']) {
        await screen.call('Show', 'setSettings', { colorMix });
        screen.tap(map.x + map.w * 0.62, map.y + map.h * 0.7);
        await nap(80);
        const before = { ...field.getColors() };
        assert.notEqual(before.r, before.b);
        const x = valueFader.x + valueFader.w / 2, y = (v) => valueFader.y + valueFader.h * (1 - v);
        screen.down(1, x, y(field.v));
        screen.move(1, x, y(-0.2));
        await nap(60);
        screen.up(1);
        await nap(60);
        screen.drag(x, y(0.01), x, y(1.2));
        await nap(80);
        const after = field.getColors();
        ['r', 'g', 'b'].forEach(c => assert.ok(Math.abs(after[c] - before[c]) <= 3, `${colorMix} ${c}: ${before[c]} -> ${after[c]}`));
    }
});

test('Sequence Settings close when something goes wrong', async () => {
    await screen.call('Console', 'run', 'Store Seq 1');
    const open = () => screen.run('FGMSequences._button(new HCWSequenceEditorField("x").setSequenceSlot(1), "settings").catch(() => {})');
    const wrap = (value) => screen.run(`FGMEvents.onAction(GLOBAL_TYPES.ACTIONS.SETTINGS_UPDATES.CHANGE, { id: "wrap", value: ${value}, fieldClass: HCWDB.getWindowById(1012).contextfield })`);
    open();
    await nap();
    wrap(true);
    await nap();
    assert.ok(settings(), 'stays open after a change');
    const socket = screen.sockets.at(-1);
    socket.send = () => { };
    wrap(false);
    await nap();
    socket.drop();
    await nap(60);
    assert.equal(settings(), undefined);
    screen.run('ConsoleLink.retryNow()');
    await nap(150);
    assert.ok(titles().includes('Pages'));

    open();
    await nap();
    Sequences.remove(1);
    await nap();
    wrap(true);
    await nap();
    assert.equal(settings(), undefined);
    assert.ok(titles().includes('Pages'));
});

test('Window Settings that were open during a reconnect change nothing', async () => {
    const before = JSON.stringify(Mapping._controls());
    await screen.settings(screen.byLoc('1.001'));
    screen.sockets.at(-1).drop();
    await nap(40);
    screen.run('ConsoleLink.retryNow()');
    await nap(150);
    await screen.row('Location ID');
    await nap(40);
    assert.equal(screen.byLoc('0.004'), undefined);
    assert.ok(titles().includes('Pages'));
    assert.equal(JSON.stringify(Mapping._controls()), before);
});

test('a tap beside a popup only closes it', async () => {
    for (const code of ['FGMSequences.openModal({ slot: 1 })', 'FGMEffectEngine.openModal()', 'FGMNetwork.open()', 'FGMShowLoader.open()']) {
        screen.page(1);
        screen.run(code);
        await nap();
        screen.frame();
        screen.drag(700, 20, 713, 45);
        await nap();
        assert.equal(screen.byLoc('0.003'), undefined, code);
        screen.tap(3, 795);
        await nap();
        assert.ok(titles().includes('Pages'), code);
    }
});

test('a long press on the title of a fader, encoder and colour picker opens the settings', async () => {
    screen.page(2);
    const made = [];
    made.push(await screen.addWindow('fader', 100, 100, 100, 300));
    made.push(await screen.addWindow('encoder', 300, 100, 140, 120));
    made.push(await screen.addWindow('colorMap', 600, 100, 400, 500));
    await screen.sync();
    screen.frame();
    for (const w of made) {
        const { startY } = w.contextfield.renderProps;
        screen.down(1, w.x + w.sx / 2, startY + 10);
        await nap(680);
        screen.up(1);
        assert.ok(screen.byLoc('0.004'), w.contextfield.className);
        await screen.away();
        assert.equal(screen.byLoc('0.004'), undefined);
    }
    for (const [sx, sy] of [[140, 60], [140, 111], [140, 120], [140, 141], [200, 200], [400, 300], [80, 300]]) {
        const { centerY, outerRadius, showText, showBadges } = screen.get('HCWEncoderField').layout({ x: 0, y: 0, sx, sy });
        assert.ok(centerY - outerRadius - 8 >= (showText ? 25 : -5), `${sx}x${sy} knob over the title`);
        assert.ok(centerY + outerRadius + 8 <= sy - (showBadges ? 37 : -5), `${sx}x${sy} knob over the numbers`);
    }
});

test('the fine ring stops at both ends', () => {
    const carry = (...a) => [...screen.get('HCWEncoderField').carry(...a)];
    assert.deepEqual(carry(0, -0.03), [0, 0]);
    assert.deepEqual(carry(1, 0.2), [1, 0]);
    const [coarse, fine] = carry(10 / 255, -0.25);
    assert.ok(Math.abs(coarse - 9 / 255) < 1e-9 && Math.abs(fine - 0.75) < 1e-9);
    const [up, rest] = carry(10 / 255, 1.25);
    assert.ok(Math.abs(up - 11 / 255) < 1e-9 && Math.abs(rest - 0.25) < 1e-9);
});

test('pool tiles: far slots, colours and a finger that slips', async () => {
    const T = GLOBAL_TYPES.POOLS.TYPES;
    Programmer.clear();
    patch('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 31, 1);
    Programmer.select([31], 'replace');
    ['ColorSub_C', 'ColorSub_M', 'ColorSub_Y'].forEach((a, i) => Programmer.setAttribute(a, i ? 0 : 1));
    Pools.store(T.COLOR, 2);
    Pools.store(T.COLOR, 30000);
    screen.page(3);
    const w = await screen.addWindow('presetGroup', 100, 100, 500, 400);
    await screen.sync();
    await screen.assign(w.contextfield.address.locationId, { type: 'pool', pool: T.COLOR });
    screen.frame();
    const { presets } = w.contextfield;
    assert.equal(presets.length, 31);
    assert.equal(presets.at(-1).getId(), 30000);
    assert.equal(screen.run('(i) => FGMPools._presetColor(i)')(screen.run('Pools').getSlot(T.COLOR, 2)), '#00ffff');

    Programmer.clear();
    Programmer.select([31], 'replace');
    await nap(40);
    screen.frame();
    const tile = w.contextfield.renderProps.visibleItems.find(i => i.index === 1);
    screen.down(1, tile.x + 20, tile.y + 20);
    screen.move(1, tile.x + 24, tile.y + 29);
    screen.up(1);
    await nap(60);
    assert.equal(Programmer.hasValues(), true, 'recalled');
});

test('several light files dropped at once, one of them broken', async () => {
    const said = [];
    const real = screen.get('GDTFParser').loadFromFile;
    screen.run('(say) => { FGMMessages.say = say; }')((text, { ok }) => said.push([text, ok]));
    screen.get('GDTFParser').loadFromFile = async (file) => {
        if (file.name.startsWith('bad')) throw new Error('no GDTF');
        return { ...GenericTypes.create('LED'), name: file.name };
    };
    const before = PatchManager.getTypes().length;
    const drop = (...names) => screen.fire('canvas', 'drop', { dataTransfer: { files: names.map(name => ({ name })) } });
    drop('a.gdtf', 'bad.gdtf', 'b.GDTF');
    await nap(200);
    screen.get('GDTFParser').loadFromFile = real;
    assert.equal(PatchManager.getTypes().length, before + 2);
    assert.deepEqual(said, [['2 fixture types imported · bad.gdtf not imported: no GDTF', false]]);
});

test('a plan that is cancelled leaves no light types behind', async () => {
    const run = (code) => screen.run(code);
    const before = PatchManager.getTypes().length;
    const plan = { provider: '', gdtf: async () => null, lights: [
        { spec: 'One', modeName: '', addresses: [{ universe: 40, address: 1 }], fid: 701, name: 'One' },
        { spec: 'Two', modeName: '', addresses: [{ universe: 40, address: 100 }], fid: 702, name: 'Two' }
    ] };
    const answers = [];
    run('MVRParser').loadFromFile = async () => run('JSON.parse')(JSON.stringify(plan));
    const choose = run('FGMModal').choose;
    run('FGMModal').choose = async ({ options }) => { const pick = answers.shift(); return pick ? options.find(o => pick.test(o.label)).value : null; };
    const start = () => { const p = run('(f) => FGMMvrImport.run(f)')({ name: 'plan.mvr' }); return p; };
    const fake = run('MVRParser').loadFromFile;
    run('MVRParser').loadFromFile = async () => Object.assign(await fake(), { gdtf: async () => null });

    answers.push(/^Import all/, /Generic Strobe/, null);
    assert.equal(await start(), null);
    assert.equal(PatchManager.getTypes().length, before, 'cancelled at the second light');

    answers.push(/^Import all/, /Generic Strobe/, /./, /Generic Strobe/, /./);
    const text = await start();
    run('FGMModal').choose = choose;
    assert.match(String(text), /2 new lights/);
    assert.equal(PatchManager.getTypes().length, before + 1);
    assert.equal(PatchManager.getFixture(701).typeKey, PatchManager.getFixture(702).typeKey);
});

test('÷ 2 and × 2 stay when the speed comes from audio', async () => {
    const audio = screen.run('FGMAudioSync'), bpm = () => Speed.bpm('A');
    audio._follow('A');
    Speed.set('A', 60);
    await nap(40);
    const beat = async (value) => { audio._beat(value); await nap(40); };
    await beat(120); await beat(120);
    assert.equal(bpm(), 120);
    Speed.scale('A', 0.5);
    await nap(40);
    await beat(120); await beat(124);
    assert.equal(bpm(), 62);
    Speed.scale('A', 4);
    await nap(40);
    await beat(124);
    assert.equal(bpm(), 248);
    Speed.set('A', 90);
    await nap(40);
    await beat(124);
    assert.equal(bpm(), 248, 'any other change goes back to the music');
    audio.stop();
});

test('the stage window keeps "Done" in its place and starts from the place that is shown', async () => {
    const run = (code) => screen.run(code);
    const modal = run('FGMModal'), { choose, input } = modal;
    const fid = 11, seen = [];
    await PatchTools.change([fid], { stage: null });
    await screen.sync();
    Programmer.select([fid], 'replace');
    await nap(60);
    const shown = run('FGMStageView').scene().lights.find(l => l.fid === fid).stage;
    const picks = [/^Height/, null];
    modal.choose = async ({ options }) => {
        seen.push(options.map(o => o.label));
        const pick = picks.shift();
        return pick ? options.find(o => pick.test(o.label)).value : null;
    };
    modal.input = async () => '7';
    try {
        await run('(fid) => FGMPatchPanel.editStage(PatchManager.getFixture(fid))')(fid);
        assert.equal(seen[0].indexOf('Done'), seen[1].indexOf('Done'));
        assert.ok(seen[1].includes('Take off the stage'));
        const { x, y, z } = PatchManager.getFixture(fid).stage;
        assert.deepEqual([x, y, z], [shown.x, shown.y, 7]);
        modal.choose = async () => { throw new Error('nothing to choose'); };
        assert.equal(await run('FGMPatchPanel').editCell({ fid: 1, type: { name: 'Spot', modes: [{ name: 'A' }] } }, 3), 'Spot has only one mode');
    } finally { Object.assign(modal, { choose, input }); }
});

test('a tap on the background cancels a waiting Store only on the screen that started it', async () => {
    const other = await new Screen().ready();
    other.page(1);
    screen.page(1);
    const waits = () => Pools.armed?.action ?? null;
    const hint = (s) => s.run('FGMPools').armedText();
    const settle = async () => { await nap(60); screen.frame(); other.frame(); };

    other.run('FGMPools').arm('store');
    await settle();
    assert.equal(waits(), 'store');
    assert.match(hint(other), /background = cancel/);
    assert.doesNotMatch(hint(screen), /background/);
    await screen.away();
    await settle();
    assert.equal(waits(), 'store', 'another screen');
    await other.away();
    await settle();
    assert.equal(waits(), null, 'its own screen');

    Pools.arm('delete');
    await screen.sync();
    await settle();
    await screen.away();
    await settle();
    assert.equal(waits(), null, 'started by MIDI or OSC: every screen');

    other.run('FGMPools').arm('copy');
    await settle();
    other.sockets.forEach(socket => socket.close());
    await settle();
    await screen.away();
    await settle();
    assert.equal(waits(), null, 'the screen that started it is gone');
});
