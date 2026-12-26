const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { Bench, assert } = require('./bench.js');
const ConsoleServer = require('../server/console-server.js');

const showsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shows-'));
test.after(() => fs.rmSync(showsDir, { recursive: true, force: true }));
const T = GLOBAL_TYPES.POOLS.TYPES;
const nap = (ms = 30) => new Promise(done => setTimeout(done, ms));

const server = new ConsoleServer({ showsDir });
globalThis.FGMShowHandler = server.store;
server.store.newShow('Undo');

class Screen extends EventEmitter {
    constructor() {
        super();
        this.readyState = 1;
        this.got = [];
        server.attach(this);
    }

    send(data) { if (!Buffer.isBuffer(data)) this.got.push(JSON.parse(data)); }
    _say(msg) { this.emit('message', Buffer.from(JSON.stringify(msg)), false); }
    cmd(line) { this._say({ type: 'cmd', line }); }

    call(target, method, ...args) {
        const id = Screen.calls = (Screen.calls || 0) + 1;
        this._say({ type: 'call', id, target, method, args });
        return this.got.find(m => m.type === 'reply' && m.id === id);
    }

    type(line) {
        const { result } = this.call('Console', 'run', line);
        return result.ok ? result.message : `Error: ${result.error}`;
    }

    last(key) { return this.got.filter(m => m[key]).at(-1)?.[key]; }
}

const [a, b] = [new Screen(), new Screen()];
const patch = (name, mode, fid, count) => PatchManager.patch({ typeKey: PatchManager.addType(GenericTypes.create(name)), modeName: mode, fid, count, universe: null });
patch('Dimmer', '16 bit', 101, 4);
patch('LED', 'Dim RGB', 201, 1);
PatchManager.patch({ typeKey: PatchManager.addType(GDTFParser.parseDescription(Bench.pixels('Bar', Array.from({ length: 16 }, (_, i) => [i * 0.1, 0])))), fid: 301, count: 1, universe: null });
server._flush();
server.history.clear();

const steps = () => server.history.done.map(s => s.label);
const dim = (fid) => Math.round((Programmer.getAttributeState('Dimmer', [fid]) || { norm: 0 }).norm * 100);
const stage = (fid) => { server.engine._render(Date.now()); const { universe, address } = PatchManager.getFixture(fid); return Math.round((server.engine.universes.get(universe)?.[address - 1] ?? 0) / 2.55); };

test('back and forth', () => {
    assert.equal(a.type('Undo'), 'Error: Nothing to undo');
    a.type('101 At 50'); a.type('101 At 80');
    assert.deepEqual(steps(), ['101 At 50', '101 At 80']);
    assert.deepEqual([a.type('Undo'), dim(101)], ['Undone: 101 At 80', 50]);
    assert.deepEqual([a.type('Oops'), dim(101), Programmer.selection], ['Undone: 101 At 50', 0, []]);
    assert.deepEqual([a.type('Redo'), a.type('redo'), dim(101)], ['Done again: 101 At 50', 'Done again: 101 At 80', 80]);
    assert.equal(a.type('Redo'), 'Error: Nothing to redo');
    a.type('Undo'); a.type('101 At 20');
    assert.equal(a.type('Redo'), 'Error: Nothing to redo');
});

test('a moved fader is one step, two screens have their own', async () => {
    a.call('Mapping', 'set', '9.001', { type: 'attribute', attribute: 'Dimmer' });
    let before = steps().length;
    for (let i = 0; i < 30; i++) { a.cmd(`Fader 9.001 At value ${i / 29}`); if (i % 5 === 0) await nap(5); }
    await nap();
    assert.deepEqual(steps().slice(before), ['Fader 9.001']);
    a.type('Undo');
    assert.equal(dim(101), 20);

    before = steps().length;
    a.cmd('101 At 30'); b.cmd('102 At 60');
    await nap();
    assert.deepEqual(steps().slice(before), ['101 At 30', '102 At 60']);
    a.type('Undo');
    assert.deepEqual([dim(101), dim(102)], [30, 0]);
});

test('Clear, stored cues and deleted presets', async () => {
    a.type('101 At 70'); a.type('Store Seq 3 Cue 1 "Look"'); a.type('Seq 3 Go'); a.type('Clear');
    assert.equal(dim(101), 0);
    a.type('Undo');
    assert.equal(dim(101), 70);
    a.type('101 At 10'); a.type('Store Seq 3 Cue 1 Overwrite'); a.type('Clear'); a.type('Clear');
    assert.equal(stage(101), 10);
    assert.deepEqual([a.type('Undo'), a.type('Undo')], ['Undone: Clear', 'Undone: Store Seq 3 Cue 1 Overwrite']);
    a.type('Clear'); a.type('Clear');
    assert.equal(stage(101), 70);

    a.type('201 Red Full'); a.type('Store Color 4 "Rot"');
    a.cmd('Key delete'); a.cmd(`Pool ${T.COLOR} 4`);
    await nap();
    assert.deepEqual([Pools.getSlot(T.COLOR, 4), steps().at(-1)], [null, 'Delete Color 4']);
    a.cmd('Key undo');
    await nap();
    assert.equal(Pools.getSlot(T.COLOR, 4).name, 'Rot');
    assert.equal(b.last('runtime').message.text, 'Undone: Delete Color 4', 'every screen reads it');
    a.type('Clear'); a.type('Clear');
});

test('a preset that moves or goes away', async () => {
    const red = () => { server.engine._render(Date.now()); const { universe, address } = PatchManager.getFixture(201); return Math.round((server.engine.universes.get(universe)?.[address] ?? 0) / 2.55); };
    const clear = () => { a.type('Clear'); a.type('Clear'); };
    const phaser = () => Effects.list()[0].steps;
    const linked = () => Programmer._values.get(201).values().next().value.src?.slot;
    a.type('201 Red At 90'); a.type('Store Color 21 "Hot"'); clear();
    a.type('201 Red At 10'); a.type('Store Color 22 "Cold"'); clear();
    a.type('201 Color 21'); a.type('Store Seq 21 Cue 1'); clear();
    a.call('Effects', 'createPhaser', [{ pool: T.COLOR, slot: 21 }, { pool: T.COLOR, slot: 22 }], [201], { bpm: 1 });
    a.type('Store Seq 22 Cue 1'); a.type('201 Color 21');
    await nap();

    a.type('Move Color 21 At 30');
    assert.deepEqual([linked(), phaser()[0].slot, Sequences.getCue(22, 1).effects[0].def.steps[0].slot], [30, 30, 30]);
    a.type('Undo');
    assert.deepEqual([linked(), phaser()[0].slot, Sequences.getCue(22, 1).effects[0].def.steps[0].slot], [21, 21, 21]);
    a.call('Effects', 'releaseAll'); clear();

    a.type('Seq 21 Go'); a.type('201 Red At 40'); a.type('Store Color 21 Overwrite'); clear();
    assert.equal(red(), 40);
    a.type('Delete Color 21');
    a.type('Seq 21 Cue 1');
    assert.equal(red(), 40, 'the last look, not the one of the day it was stored');
    assert.equal(EffectsStore.stepLabel(phaser()[0]), 'Hot, 1 light');
    a.type('201 Red At 60');
    assert.equal(a.type('Update'), 'Updated Seq 21 cue 1');
    clear();
    assert.equal(red(), 60);
    a.type('Undo'); a.type('Undo'); a.type('Undo'); a.type('Undo');
    a.type('Undo'); a.type('Undo');
    assert.equal(Pools.getSlot(T.COLOR, 21)?.name, 'Hot');
    assert.equal(phaser()[0].slot, 21);
    a.type('Seq 21 Release'); a.call('Effects', 'remove', Effects.list()[0].id);
    clear();
});

test('a moved sequence takes its windows along', async () => {
    const field = (sequenceSlot) => ({ className: 'HCWSequenceEditorField', sequenceSlot, address: { locationId: null } });
    const slots = () => Object.values(server.store.getShowFile().pages.content).flat().filter(w => w.id >= 5001 && w.id <= 5003).map(w => w.contextfield.sequenceSlot);
    a.call('Show', 'changeWindows', { windows: [31, 32, 33].map((slot, i) => ({ id: 5001 + i, pageId: 3, x: 0, y: 0, sx: 300, sy: 300, contextfield: field(slot) })), added: [5001, 5002, 5003], removed: [] });
    a.type('103 At 30'); a.type('Store Seq 31 Cue 1'); a.type('103 At 50'); a.type('Store Seq 32 Cue 1'); a.type('Clear'); a.type('Clear');
    a.type('Seq 31 Go'); a.type('Seq 31 Off'); server.engine.playback.players.delete(31);
    await nap();
    a.type('Move Seq 31 At 32');
    await nap();
    assert.deepEqual([slots(), server.engine.playback.current()], [[32, 31, 33], 32]);
    assert.deepEqual(Object.values(b.last('pages')).flat().filter(w => w.id === 5001).map(w => w.contextfield.sequenceSlot), [32]);
    a.type('Undo');
    assert.deepEqual([slots(), server.engine.playback.current()], [[31, 32, 33], 31]);
    a.type('Redo');
    assert.deepEqual(slots(), [32, 31, 33]);
    a.type('Undo');
});

test('the last cue of a running sequence', () => {
    const player = () => server.engine.playback.players.get(3);
    const { goAt } = player();
    a.type('Delete Cue 1 Seq 3');
    assert.deepEqual([player(), stage(101)], [undefined, 0]);
    a.type('Undo');
    assert.deepEqual([player().goAt, player().held, stage(101)], [goAt, false, 70], 'runs on as if nothing had happened');
    a.type('Redo');
    assert.deepEqual([player(), stage(101)], [undefined, 0]);
    a.type('Undo');
    assert.equal(stage(101), 70);
});

test('moved cues of a running sequence', () => {
    const player = (slot = 7) => { const p = server.engine.playback.players.get(slot); return p && [p.cueNo, p.held, stage(103)]; };
    a.type('Clear'); a.type('Clear');
    for (let i = 1; i <= 4; i++) { a.type(`103 At ${i * 20}`); a.type(`Store Seq 7 Cue ${i}`); }
    a.type('Clear'); a.type('Clear');
    a.type('Seq 7 Cue 3');
    assert.deepEqual(player(), [3, false, 60]);
    a.type('Move Cue 2 Thru 4 At 3 Seq 7');
    assert.deepEqual(player(), [4, false, 60]);
    a.type('Undo');
    assert.deepEqual([player(), Sequences.get(7).cues.map(c => c.name)], [[3, false, 60], ['Cue 1', 'Cue 2', 'Cue 3', 'Cue 4']], 'it is still the same cue');
    a.type('Redo');
    assert.deepEqual(player(), [4, false, 60]);
    a.type('Undo');
    a.call('Sequences', 'updateCue', 7, 3, { no: 9 });
    a.type('Undo');
    assert.deepEqual(player(), [3, false, 60]);

    a.call('Sequences', 'moveCues', 7, 3, 3, 1, 8);
    assert.deepEqual([player(), steps().at(-1)], [[3, true, 60], 'Move cue']);
    a.type('Undo');
    assert.deepEqual([player(), Sequences.get(8)], [[3, false, 60], null]);
    a.type('Blind Seq 7 Cue 2');
    a.type('Move Cue 2 Thru 4 At 3 Seq 7');
    assert.equal(Programmer.blindCue.no, 3);
    a.type('Undo');
    assert.equal(Programmer.blindCue.no, 2);
    a.type('Blind Off');
    a.type('Delete Cue 2 Thru 4 Seq 7');
    assert.deepEqual([player(), Sequences.get(7).cues.length], [[3, true, 60], 1]);
    a.type('Undo');
    assert.deepEqual([player(), Sequences.get(7).cues.length], [[3, false, 60], 4]);
    a.type('Seq 7 Release'); a.type('Delete Seq 7');
});

test('a running sequence comes back with its fader', () => {
    a.call('Mapping', 'set', '1.001', { type: 'executor', slot: 3 });
    a.type('Seq 3 At 50');
    assert.equal(stage(101), 35);
    a.type('Delete Seq 3');
    assert.deepEqual([Sequences.get(3), stage(101), Masters.sequence(3)], [null, 0, 1]);
    a.type('GM At 80');
    a.type('Undo');
    assert.deepEqual([Masters.sequence(3), stage(101), Masters.grandMaster], [0.5, 28, 0.8]);
    a.type('GM Full');

    a.type('Seq 3 Release');
    assert.equal(a.type('Move Seq 3 At 8'), 'Seq 3 moved to 8');
    assert.deepEqual([Mapping.get('1.001').slot, Masters.sequence(8)], [8, 0.5]);
    a.type('Undo');
    assert.deepEqual([Mapping.get('1.001').slot, Masters.sequence(3), Masters.sequence(8)], [3, 0.5, 1]);
    assert.equal(server.engine.playback.players.size, 0, 'it was off, it stays off');
});

test('nothing starts that was not running', () => {
    a.type('Seq 3 Go'); a.type('Seq 3 Flash on');
    a.type('Delete Seq 3');
    a.type('101 At 5'); a.type('Store Seq 3 Cue 1'); a.type('Clear'); a.type('Clear');
    a.type('102 At 5'); a.type('Undo');
    assert.equal(server.engine.playback.players.size, 0, 'a new sequence in the same place is another one');
    a.type('Delete Seq 3');
});

test('effects', () => {
    const running = () => server.engine.effects.runningCount();
    a.type('301.1 Thru 301.16');
    a.call('Effects', 'create', [{ name: 'Wave', attribute: 'Dimmer', wave: 'sine' }], Programmer.selection, {});
    assert.equal(running(), 1);
    a.type('Undo');
    assert.deepEqual([running(), Effects.list().length], [0, 0]);
    a.type('Redo');
    assert.deepEqual([running(), Effects.list()[0].fids.length], [1, 16]);
    a.type('Clear');
    assert.equal(running(), 0);
    a.type('Undo');
    assert.equal(running(), 1);
    a.type('Clear'); a.type('Clear');
});

test('the patch', () => {
    a.type('102 At 33'); a.type('Store Seq 5 Cue 1');
    a.call('PatchManager', 'removeFixture', 102);
    assert.deepEqual([PatchManager.getFixture(102), Programmer.hasValues()], [null, false]);
    a.type('Undo');
    assert.deepEqual([PatchManager.getFixture(102).fid, dim(102), Programmer.selection], [102, 33, [102]]);
    a.call('PatchManager', 'updateFixture', 102, { fid: 150 });
    assert.deepEqual(Sequences.getCue(5, 1).values.map(v => v.fid), [150]);
    a.type('Undo');
    assert.deepEqual([PatchManager.getFixture(150), Sequences.getCue(5, 1).values.map(v => v.fid)], [null, [102]]);
});

test('stage objects', async () => {
    const before = steps().length;
    const id = a.call('Scenery', 'add', 'truss', { x: 1 }).result ?? 1;
    a.call('Scenery', 'change', [{ id, x: 4 }]);
    a.call('Scenery', 'copy', [id]);
    await nap(50);
    assert.deepEqual(steps().slice(before), ['New stage object', 'Move stage object', 'Copy stage object']);
    assert.deepEqual(Object.values(b.last('memory').scenery).map(o => o.x), [4, 7], 'the other screen has them');
    a.type('Undo'); a.type('Undo');
    await nap(50);
    assert.deepEqual([Scenery.list().map(o => o.x), Object.values(b.last('memory').scenery).map(o => o.x)], [[1], [1]]);
    a.type('Redo');
    assert.deepEqual(Scenery.list().map(o => o.x), [4]);
    a.call('Scenery', 'remove', [id]);
    assert.equal(a.call('Scenery', 'add', 'elephant').ok, false);
});

test('parked lights', async () => {
    a.type('Clear');
    const before = steps().length;
    a.type('Park 104 At 40');
    a.call('Park', 'hold', [102]);
    a.call('Park', 'release', [104]);
    await nap(50);
    assert.deepEqual(steps().slice(before), ['Park 104 At 40', 'Park', 'Unpark']);
    assert.deepEqual([Object.keys(b.last('memory').parked), stage(104)], [['102'], 0], 'the other screen knows it');
    a.type('Undo');
    await nap(50);
    assert.deepEqual([Object.keys(b.last('memory').parked), stage(104)], [['102', '104'], 40]);

    a.call('PatchManager', 'removeFixture', 104);
    assert.deepEqual(Park.fids, [102]);
    a.type('Undo');
    assert.deepEqual([Park.fids, stage(104)], [[102, 104], 40], 'comes back with the light');

    const saved = JSON.parse(server.store.exportJSON());
    assert.deepEqual(Object.keys(saved.memory.parked), ['102', '104'], 'saved with the show');
    a.type('Undo'); a.type('Undo');
    assert.deepEqual([Park.fids, stage(104)], [[], 0]);
});

test('what is no step', async () => {
    const before = steps().length;
    a.type('Blackout'); a.type('101'); a.type('Seq 5 Go'); a.type('GM At 40');
    await nap();
    assert.equal(steps().length, before);
    assert.deepEqual(b.last('masters'), { grandMaster: 0.4, blackout: true, programmerTime: 0 });
    a.type('Blackout off'); a.type('GM Full');
    for (let i = 0; i < 130; i++) b.type(`101 At ${i % 100}`);
    assert.equal(steps().length, 100);
});

test('the other screen has the same as a new one', async () => {
    await nap(50);
    const full = JSON.parse(JSON.stringify(server._fullState()));
    let copy = null;
    b.got.filter(m => m.type === 'state').forEach(m => {
        if (m.full) {
            copy = JSON.parse(JSON.stringify(m));
            copy.values = new Map(m.programmer.set.map(v => [`${v[0]}|${v[1]}`, v]));
            return;
        }
        Object.assign(copy.show.memory, m.memory);
        if (m.cues) SequencesCore.prototype.hydrateCues.call({ _all: () => copy.show.memory.sequences }, m.cues);
        ['patch', 'masters'].forEach(key => { if (m[key]) copy[key] = m[key]; });
        const { set = [], del = [], selection } = m.programmer || {};
        set.forEach(v => copy.values.set(`${v[0]}|${v[1]}`, v));
        del.forEach(v => copy.values.delete(`${v[0]}|${v[1]}`));
        if (selection) copy.programmer.selection = selection;
    });
    assert.deepEqual(copy.show.memory, full.show.memory);
    assert.deepEqual(copy.patch, full.patch);
    assert.deepEqual(copy.programmer.selection, full.programmer.selection);
    assert.deepEqual(new Map([...copy.values].sort()), new Map(full.programmer.set.map(v => [`${v[0]}|${v[1]}`, v]).sort()));
});

test('a screen that goes away', async () => {
    a.type('Seq 5 Flash on');
    await nap();
    assert.equal(server.engine.playback.runtimeJSON()[5].flash, true);
    a.emit('close');
    assert.equal(server.engine.playback.runtimeJSON()[5].flash, false);
    assert.equal(b.call('Console', 'nope').ok, false, 'a wrong call is refused');
});

test('many lights are one step, and Unpatch comes back without its type', () => {
    server.history.clear();
    const type = GenericTypes.create('Strobe'), typeKey = PatchManager.addType(type);
    PatchManager.patch({ typeKey, fid: 501, count: 20, universe: null });
    server._flush();
    server.history.clear();
    const fids = Array.from({ length: 20 }, (_, i) => 501 + i);
    b.call('PatchTools', 'change', fids, { invertPan: true, invertTilt: false, fid: 1 });
    assert.deepEqual(steps(), ['Change fixture']);
    const inverted = () => fids.filter(fid => PatchManager.getFixture(fid)?.invertPan).length;
    assert.equal(inverted(), 20);
    b.type('Undo');
    assert.equal(inverted(), 0);

    b.call('PatchManager', 'removeFixture', 501);
    PatchTools.change(fids, {});
    fids.slice(1).forEach(fid => b.call('PatchManager', 'removeFixture', fid));
    assert.equal(b.call('PatchManager', 'removeType', typeKey).result, true);
    assert.equal(PatchManager.getType(typeKey), null);
    b.type('Undo');
    assert.ok(PatchManager.getFixture(520));
    assert.equal(PatchManager.getType(typeKey).name, type.name);
    fids.slice(1).forEach(() => b.type('Undo'));
    assert.equal(PatchManager.getAllFixtures().filter(f => f.typeKey === typeKey).length, 20);

    b.call('PatchManager', 'clearPatch');
    b.call('PatchManager', 'removeType', typeKey);
    const other = GenericTypes.create('Strobe');
    other.modes.pop();
    assert.equal(PatchManager.addType(other), typeKey);
    PatchManager.patch({ typeKey, fid: 900, count: 1, universe: null });
    server._flush();
    server.history.done.pop();
    b.type('Undo');
    assert.equal(PatchManager.getFixture(501).type.modes.length, type.modes.length, 'its own type, not the new one with the same name');
});
