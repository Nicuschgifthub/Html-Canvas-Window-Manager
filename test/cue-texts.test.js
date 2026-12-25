/* Cues on the whole console server: a screen gets only what changed, Undo keeps only what changed, and nothing is missed. */
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { assert } = require('./bench.js');
const ConsoleServer = require('../server/console-server.js');
const CueTexts = require('../server/cue-texts.js');

const showsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shows-'));
test.after(() => fs.rmSync(showsDir, { recursive: true, force: true }));

const server = new ConsoleServer({ showsDir });
globalThis.FGMShowHandler = server.store;
server.store.newShow('Cues');

/* A screen that keeps its cues with the code of the page. */
class Screen extends EventEmitter {
    constructor() {
        super();
        this.readyState = 1;
        this.sent = [];
        server.attach(this);
    }

    send(data) {
        if (Buffer.isBuffer(data)) return;
        const msg = JSON.parse(data);
        if (msg.type === 'reply') this.reply = msg;
        if (msg.full) this.sequences = msg.show.memory.sequences;
        if (!msg.cues) return;
        this.sent.push(msg.cues);
        SequencesCore.prototype.hydrateCues.call({ _all: () => this.sequences }, msg.cues);
    }

    call(target, method, ...args) {
        this.emit('message', Buffer.from(JSON.stringify({ type: 'call', id: 1, target, method, args })), false);
        return this.reply;
    }

    type(line) {
        const { result } = this.call('Console', 'run', line);
        return result.ok ? result.message : `Error: ${result.error}`;
    }

    news() { return this.sent.splice(0); }
}

const [a, b] = [new Screen(), new Screen()];
const key = PatchManager.addType(GenericTypes.create('LED'));
PatchManager.patch({ typeKey: key, modeName: 'Dim RGB', fid: 1, count: 20, universe: null });
const all = () => JSON.parse(JSON.stringify(server.store.getShowFile().memory.sequences));
/* A look at everything, as if nothing was remembered. */
const agree = (what) => {
    server._flush();
    const now = all();
    const texts = Object.fromEntries(Object.entries(server.cueTexts.read()).map(([slot, e]) => [slot, { ...JSON.parse(e.head), cues: e.cues.map(([, text]) => JSON.parse(text)) }]));
    assert.deepEqual(texts, now, `the server after ${what}`);
    [a, b].forEach(screen => assert.deepEqual(screen.sequences, now, `a screen after ${what}`));
};

for (let cue = 1; cue <= 5; cue++) { a.type(`1 Thru 20 At ${cue * 10}`); a.type(`Store Seq 1 Cue ${cue}`); a.type(`Store Seq 2 Cue ${cue}`); }
a.type('Clear'); a.type('Clear');

test('a screen gets only the cue that changed', () => {
    agree('storing');
    b.news();
    a.call('Sequences', 'updateCue', 1, 3, { name: 'Chorus' });
    const [change, ...more] = b.news();
    assert.deepEqual([more.length, Object.keys(change), change[1].head], [0, ['1'], undefined]);
    assert.deepEqual(change[1].cues.map(c => (typeof c === 'number' ? c : c.name)), [1, 2, 'Chorus', 4, 5]);

    a.call('Sequences', 'update', 1, { name: 'Song' });
    assert.deepEqual(b.news().map(c => [c[1].head.name, c[1].cues]), [['Song', [1, 2, 3, 4, 5]]]);
    a.type('Delete Cue 2 Seq 1');
    assert.deepEqual(b.news().map(c => c[1].cues), [[1, 3, 4, 5]]);
    a.type('Undo');
    assert.deepEqual(b.news().map(c => c[1].cues.map(x => (typeof x === 'number' ? x : `${x.no} is new`))), [[1, '2 is new', 3, 4, 5]]);
    a.type('Delete Seq 2');
    assert.deepEqual(b.news(), [{ 2: null }]);
    a.type('Undo');
    agree('Undo');
    b.news();
});

test('cues are not looked at when something else changes', () => {
    const before = server.cueTexts.read();
    a.type('1 At 77'); a.type('Clear'); a.type('Clear'); a.type('GM At 50'); a.type('GM Full');
    assert.equal(server.cueTexts.read(), before);
    assert.deepEqual(b.news(), []);
    a.call('Sequences', 'updateCue', 1, 1, { fade: 2 });
    const after = server.cueTexts.read();
    assert.deepEqual([after === before, after[1] === before[1], after[2] === before[2], after[1].cues[1][1] === before[1].cues[1][1]], [false, false, true, true]);
});

test('Undo keeps the changed cue, not all of them', () => {
    server.history.clear();
    const [, text] = server.cueTexts.read()[1].cues[0];
    a.call('Sequences', 'updateCue', 1, 1, { name: 'Intro' });
    const [step] = server.history.done;
    assert.deepEqual(Object.keys(step.cues), ['1']);
    assert.ok(CueTexts.size(step.cues[1]) < text.length * 2.5, 'about one cue, before and after');
});

test('renumbering, another type, clone and an own colour reach every screen', () => {
    a.call('PatchManager', 'updateFixture', 5, { fid: 55 });
    agree('a new light number');
    assert.ok(b.sequences[1].cues[0].values.some(v => v.fid === 55));
    a.type('Undo');
    agree('Undo of the light number');
    assert.ok(b.sequences[1].cues[0].values.some(v => v.fid === 5));

    a.call('PatchTools', 'swapType', [3], PatchManager.addType(GenericTypes.create('Dimmer')), null);
    agree('another type');
    a.type('Undo');
    agree('Undo of the type');
    a.call('Pools', 'setColor', GLOBAL_TYPES.POOLS.TYPES.SEQUENCE, 1, '#112233');
    agree('a colour');
    assert.equal(b.sequences[1].color, '#112233');
});

test('hundreds of changes, back and forward again', () => {
    let seed = 7;
    const pick = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const seq = () => 1 + pick(4), cue = () => 1 + pick(6);
    const actions = [
        () => a.type(`${1 + pick(20)} Thru 20 At ${pick(100)}`),
        () => a.type(`Store Seq ${seq()} Cue ${cue()} Overwrite`),
        () => a.type(`Store Seq ${seq()} Cue ${cue()} Merge`),
        () => a.call('Sequences', 'updateCue', seq(), cue(), { name: `N${pick(99)}`, fade: pick(9) }),
        () => a.call('Sequences', 'updateCue', seq(), cue(), { no: cue() + 0.5 }),
        () => a.call('Sequences', 'removeValues', seq(), cue(), 1 + pick(20)),
        () => a.call('Sequences', 'update', seq(), { settings: { wrap: !pick(2) } }),
        () => b.type(`Delete Cue ${cue()} Seq ${seq()}`),
        () => b.type(`Delete Seq ${seq()}`),
        () => b.type(`Move Seq ${seq()} At ${seq()}`),
        () => b.type(`Copy Seq ${seq()} At ${seq()}`),
        () => a.type('Undo'), () => a.type('Undo'), () => b.type('Redo'),
        () => a.type('Clear')
    ];
    server.history.clear();
    for (let i = 0; i < 600; i++) {
        const n = pick(actions.length);
        actions[n]();
        if (i % 3 === 0) agree(`change ${i} (action ${n})`);
    }
    while (server.history.undone.length) a.type('Redo');
    agree('the last Redo');
    const states = [all()];
    const count = server.history.done.length;
    for (let i = 0; i < count; i++) { a.type('Undo'); agree('Undo'); states.push(all()); }
    for (let i = count - 1; i >= 0; i--) { a.type('Redo'); assert.deepEqual(all(), states[i]); }
    assert.ok(count > 50 && new Set(states.map(s => JSON.stringify(s))).size > 25, `${count} steps`);
});

test('another show, and a change that breaks off', () => {
    a.call('Show', 'newShow', 'Empty');
    agree('a new show');
    assert.deepEqual(b.sequences, {});
    PatchManager.patch({ typeKey: PatchManager.addType(GenericTypes.create('LED')), modeName: 'Dim RGB', fid: 1, count: 2, universe: null });
    a.type('1 At 50'); a.type('Store Seq 1 Cue 1');
    const { _changed } = Sequences;
    Sequences._changed = () => { throw new Error('broken'); };
    try { assert.equal(a.call('Sequences', 'updateCue', 1, 1, { name: 'Half' }).ok, false); } finally { delete Sequences._changed; }
    assert.equal(Sequences._changed, _changed);
    agree('a broken change');
    assert.equal(b.sequences[1].cues[0].name, 'Half');
});
