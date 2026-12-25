const test = require('node:test');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();

bench.custom(Bench.pixels('Bar', Array.from({ length: 16 }, (_, i) => [i * 0.1, 0])), 10);
bench.generic('LED', 'RGB', 60);
bench.generic('Moving Head', 'Pan Tilt 16 bit, Dim CMY', 101, 10);

const T = GLOBAL_TYPES.POOLS.TYPES;
const dims = (...fids) => fids.map(fid => Math.round((Programmer.getAttributeState('Dimmer', [fid])?.norm ?? -1) * 100));
const degrees = (attribute, fid) => Math.round(Programmer.getAttributeState(attribute, [fid]).physical);

test('selecting', () => {
    [['101 Thru 103', '101,102,103'], ['Fixture 101 + 105 - 101', '105'], ['+ 106', '105,106'], ['- 105', '106'], ['110 thru 108', '110,109,108'], ['108 Thru', '108,109,110'],
        ['10.14 Thru 10.16', '10.14,10.15,10.16'], ['10.15 thru', '10.15,10.16'], ['101thru102', '101,102'], ['101, 103', '101,103']].forEach(([line, wanted]) => {
        bench.run(line);
        assert.equal(Programmer.selection.join(), wanted, line);
    });
    bench.clear();
});

test('values', () => {
    assert.equal(bench.run('101 Thru 110 At 50'), '10 lights · Dimmer 50 %');
    const after = (line, ...fids) => { bench.run(line); return dims(...fids); };
    assert.deepEqual(dims(101, 110), [50, 50]);
    assert.deepEqual(after('101 @ 25', 101), [25]);
    assert.deepEqual(after('At + 10', 101), [35]);
    assert.deepEqual(after('At - 20', 101), [15]);
    assert.deepEqual(after('At -5', 101), [10]);
    assert.deepEqual(after('101 Thru 105 At 0 Thru 100', 101, 102, 103, 104, 105), [0, 25, 50, 75, 100]);
    assert.deepEqual(after('101 Thru 105 At 0 Thru 100 Thru 0', 101, 102, 103, 104, 105), [0, 50, 100, 50, 0]);
    assert.deepEqual(after('Full', 101, 105), [100, 100]);
    bench.run('101 Pan At -45');
    bench.near(degrees('Pan', 101), -45);
    bench.run('Pan At + 10');
    bench.near(degrees('Pan', 101), -35);
    bench.run('Pan At 90 Tilt At 20 %');
    bench.near([degrees('Pan', 101), bench.out(101, 'Tilt')[0]], [90, 20]);
    bench.clear();
    bench.run('10.1 Thru 10.16 At 0 Thru 100');
    const fan = Array.from({ length: 16 }, (_, i) => bench.out(`10.${i + 1}`, 'ColorAdd_R')[0]);
    assert.ok(fan[0] === 0 && fan[15] === 100 && fan.every((v, i) => !i || v > fan[i - 1]), fan.join());
    bench.clear();
});

test('relative values start at what is on stage', () => {
    bench.run('101 At 40'); bench.run('Store Cue 1 Seq 8');
    bench.clear();
    bench.run('Seq 8 Go'); bench.run('101 At + 10');
    assert.deepEqual(dims(101), [50]);
    bench.run('Seq 8 Release');
    bench.clear();
});

test('groups and presets', () => {
    bench.run('101 + 102'); bench.run('Store Group 3 "Front"');
    bench.clear();
    assert.equal(bench.run('Group 3 At Full'), '2 lights · Dimmer 100 %');
    assert.deepEqual([Programmer.selection, Pools.getSlot(T.GROUP, 3).name], [[101, 102], 'Front']);
    bench.run('Store Dimmer 9');
    assert.equal(bench.run('Store Dimmer 9'), 'Dimmer 9 is used: merge or overwrite?');
    assert.equal(bench.run('Label Dimmer 9 "Half"'), 'Dimmer 9 is "Half"');
    assert.equal(bench.run('Move Dimmer 9 At 12'), 'Dimmer 9 moved to 12');
    assert.equal(bench.run('Delete Dimmer 12'), 'Dimmer 12 deleted');
    assert.equal(bench.error('Delete Dimmer 12'), 'Dimmer 12 is empty');

    bench.run(`Pool ${T.GROUP} 3 edit`);
    assert.deepEqual([bench.asked.action, bench.asked.slot], ['label', 3], 'holding a group asks for its name');
    bench.clear();
});

test('mistakes say what is wrong and change nothing', () => {
    bench.run('101');
    [['999 At 50', 'There is no fixture 999'], ['101 At', 'A value after At is missing'], ['101 At 50 blah', '"blah" is not a command or an attribute of the patched fixtures'],
        ['foo', '"foo" is not a command or an attribute of the patched fixtures'], ['101 At 50 50', '"50" does not fit here'], ['60 Pan At 5', 'The selected lights have no Pan'],
        ['Go Seq 99', 'Sequence 99 has no cues'], ['Group 77', 'Group 77 is empty'], ['§', '"§" is not a command'], ['Color 1', 'Color 1 is empty'],
        ['10.1 Thru 101', 'Use Thru with two fixtures or two children, e.g. 101.1 Thru 101.8'], ['', 'empty command']].forEach(([line, wanted]) => assert.equal(bench.error(line), wanted));
    assert.deepEqual([Programmer.selection, Programmer.hasValues()], [[101], false]);
    bench.clear();
    assert.equal(bench.error('At 50'), 'Select lights first, e.g. 101 Thru 110 At 50');
});

test('the attribute chosen in the fixture sheet', () => {
    Mapping.set('1.001', { type: 'attribute', attribute: MappingCore.CHOSEN });
    bench.run('101');
    Programmer.chooseAttribute('Tilt');
    bench.run('Fader 1.001 At value 1');
    assert.deepEqual(Programmer.getEntries().map(e => e.attribute), ['Tilt']);
    bench.near(bench.out(101, 'Tilt'), [100]);
    Programmer.chooseAttribute('Dimmer');
    bench.run('Fader 1.001 At value 0.3');
    bench.near([bench.out(101, 'Dimmer')[0], bench.out(101, 'Tilt')[0]], [30, 100]);
    Programmer.chooseAttribute(null);
    bench.clear();
});

test('raw DMX values', () => {
    Programmer.setAttributeRaw('Pan', 0.25, [101]);
    bench.near(bench.out(101, 'Pan'), [25]);
    assert.equal(Programmer.setAttributeRaw('Gobo1', 0.5, [101]), 0);
    bench.clear();
});

test('the input: the next line can be typed while the first one is on its way', async () => {
    require('../public/fgm/fgm-command-line.js');
    const L = FGMCommandLine, ran = [];
    const before = globalThis.ConsoleLink;
    globalThis.ConsoleLink = { Console: { run: async (line) => { await new Promise(done => setTimeout(done, 5)); ran.push(line); return /wrong/.test(line) ? { ok: false, error: 'No' } : { ok: true, message: 'Yes' }; } } };
    const type = (text) => [...text].forEach(key => L.keyPressed({ key }));
    try {
        type('101 At 50');
        L.keyPressed({ key: 'Enter' });
        type('Blackout On');
        L.keyPressed({ key: 'Enter' });
        L.press({ go: 'Go' });
        type('Bl');
        await L._queue;
        assert.deepEqual([ran, L.text], [['101 At 50', 'Blackout On', 'Go'], 'Bl']);

        L.setText('wrong 1');
        L.enter();
        await L._queue;
        assert.equal(L.text, 'wrong 1', 'to be corrected');
        L.enter();
        type('new');
        await L._queue;
        assert.equal(L.text, 'new', 'not over a new line');
        assert.deepEqual(L.history.map(h => h.ok), [true, true, true, false, false]);
    } finally {
        globalThis.ConsoleLink = before;
        L.setText('');
    }
});

test('an error tells its own reason, not an older message', () => {
    bench.run('101 At 40'); bench.run('Store Cue 1 Seq 21');
    bench.clear();
    ['Off Seq 21', 'Pause Seq 21', 'Back Seq 21'].forEach(line => {
        Pools.info('Undone: clear');
        assert.equal(bench.error(line), 'Sequence 21 is off', line);
    });
    Pools.info('Undone: clear');
    assert.equal(bench.error('Go Seq 22'), 'Sequence 22 has no cues');
    Pools.info('Undone: clear');
    assert.equal(bench.error('Copy Color 98 At 99'), 'Color 98 is empty');
    bench.run('Go Seq 21');
    assert.equal(bench.error('Back Seq 21'), `${Sequences.get(21).name}: first cue`);
    bench.run('Off Seq 21'); bench.wait(3000);
    bench.clear();
});

test('Ctrl+Z works on every page, but not while something else reads the keys', async () => {
    require('../public/fgm/fgm-command-line.js');
    const L = FGMCommandLine, ran = [];
    const names = ['ConsoleLink', 'FGMShowHandler', 'HCWDB', 'HCWKeyboardField', 'HCWNumberField'];
    const before = names.map(n => globalThis[n]);
    let modal = false;
    class Field {}
    const keyboard = new Field();
    Object.assign(globalThis, {
        ConsoleLink: { Console: { run: async (line) => { ran.push(line); return { ok: true }; } } },
        FGMShowHandler: { isModalOpen: () => modal },
        HCWDB: { getWindows: () => [{ getHiddenStatus: () => false, getContextField: () => keyboard }] },
        HCWKeyboardField: Field, HCWNumberField: Field
    });
    const press = (key, more = {}, focused = null) => L.shortcut({ key, ctrlKey: true, ...more }, focused);
    try {
        assert.deepEqual([press('z'), press('Z', { shiftKey: true }), press('y'), press('z', { ctrlKey: false, metaKey: true })], [true, true, true, true]);
        assert.deepEqual([press('z', { ctrlKey: false }), press('z', { altKey: true }), press('s')], [false, false, false]);
        assert.equal(press('z', {}, keyboard), false);
        modal = true;
        assert.equal(press('z'), false);
        await L._queue;
        assert.deepEqual(ran, ['Undo', 'Redo', 'Redo', 'Undo']);
    } finally {
        names.forEach((n, i) => { globalThis[n] = before[i]; });
    }
});
