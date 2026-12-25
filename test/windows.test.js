/* Windows on the whole console server: a deleted one comes back with Undo, and what counts as a change of the show. */
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { assert } = require('./bench.js');
const ConsoleServer = require('../server/console-server.js');

const showsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shows-'));
test.after(() => fs.rmSync(showsDir, { recursive: true, force: true }));
const nap = (ms = 40) => new Promise(done => setTimeout(done, ms));

const server = new ConsoleServer({ showsDir });
globalThis.FGMShowHandler = server.store;

class Screen extends EventEmitter {
    constructor() {
        super();
        this.readyState = 1;
        this.got = [];
        server.attach(this);
    }

    send(data) { if (!Buffer.isBuffer(data)) this.got.push(JSON.parse(data)); }

    call(target, method, ...args) {
        const id = Screen.calls = (Screen.calls || 0) + 1;
        this.emit('message', Buffer.from(JSON.stringify({ type: 'call', id, target, method, args })), false);
        const reply = this.got.find(m => m.type === 'reply' && m.id === id);
        assert.ok(reply.ok, reply.error);
        return reply.result;
    }

    type(line) {
        const result = this.call('Console', 'run', line);
        return result.ok ? result.message : `Error: ${result.error}`;
    }

    /* Layouts that came since the last look. */
    news() { return this.got.splice(0).filter(m => m.pages || m.layouts); }
}

const [a, b] = [new Screen(), new Screen()];
const win = (id, location, label, x = 0) => ({ className: 'HCWWindow', id, x, y: 0, sx: 200, sy: 200, contextfield: { className: 'HCWFaderField', label, address: { locationId: location } } });
const menus = () => ({ '-1': [win(1001, '0.001', 'Page Menu')], 0: [win(1002, '0.002', 'Menu')] });
const start = () => {
    server.store.newShow('Windows');
    a.call('Show', 'setLayout', { ...menus(), 1: [win(2001, '1.001', 'Red'), win(2002, '1.002', 'Blue', 300)] });
    a.call('Mapping', 'set', '1.001', { type: 'attribute', attribute: 'Dimmer' });
    a.call('Mapping', 'set', '1.002', { type: 'attribute', attribute: 'Pan' });
    [a, b].forEach(s => s.news());
};
const show = () => server.store.getShowFile();
const page = (n = 1, pages = show().pages.content) => (pages[n] || []).map(w => `${w.id} ${w.contextfield.address.locationId} ${w.contextfield.label}`);
const assigned = (location) => Mapping.get(location)?.attribute;

test('a deleted window comes back on every screen, with its assignment', () => {
    start();
    assert.equal(a.call('Show', 'removeWindow', 2001), true);
    assert.deepEqual([page(), assigned('1.001'), assigned('1.002')], [['2002 1.002 Blue'], undefined, 'Pan']);
    assert.deepEqual([a.news().length, b.news().length], [0, 1], 'the screen that deleted it knows already');

    assert.equal(b.type('Undo'), 'Undone: Delete window "Red"');
    assert.deepEqual([page(), assigned('1.001')], [['2002 1.002 Blue', '2001 1.001 Red'], 'Dimmer']);
    [a, b].forEach(s => assert.equal(s.news().at(-1).pages[1].length, 2));

    assert.equal(a.type('Redo'), 'Done again: Delete window "Red"');
    assert.deepEqual([page(), assigned('1.001')], [['2002 1.002 Blue'], undefined]);
    [a, b].forEach(s => assert.equal(s.news().at(-1).pages[1].length, 1));
    a.type('Undo');
    assert.deepEqual([page().length, assigned('1.001'), a.type('Undo')], [2, 'Dimmer', 'Error: Nothing to undo']);
    assert.equal(a.call('Show', 'removeWindow', 9999), false);
    assert.equal(a.type('Undo'), 'Error: Nothing to undo');
});

test('a new window with the same numbers keeps them', () => {
    start();
    a.call('Show', 'removeWindow', 2001);
    a.call('Show', 'setLayout', { ...menus(), 1: [win(2002, '1.002', 'Blue', 300), win(2001, '1.001', 'New')] });
    a.call('Mapping', 'set', '1.001', { type: 'attribute', attribute: 'Tilt' });
    a.type('Undo');
    assert.deepEqual(page(), ['2002 1.002 Blue', '2001 1.001 New', '2003 1.003 Red']);
    assert.deepEqual(['1.001', '1.002', '1.003'].map(assigned), ['Tilt', 'Pan', 'Dimmer']);
    a.type('Redo');
    assert.deepEqual([page(), assigned('1.001'), assigned('1.003')], [['2002 1.002 Blue', '2001 1.001 New'], 'Tilt', undefined]);
});

test('the page menu exists only once', () => {
    start();
    a.call('Show', 'removeWindow', 1001);
    assert.deepEqual(page(-1), []);
    a.type('Undo');
    assert.deepEqual(page(-1), ['1001 0.001 Page Menu']);

    a.call('Show', 'removeWindow', 1001);
    a.call('Show', 'setLayout', { ...show().pages.content, '-1': [win(1001, '0.001', 'Page Menu', 500)] });
    a.type('Undo');
    assert.equal(show().pages.content[-1].length, 1);
    a.type('Redo');
    assert.equal(show().pages.content[-1].length, 1, 'the one that was made again stays');
});

test('a screen with its own layout', () => {
    start();
    a.call('Show', 'addLayout', 'Tablet');
    a.call('Show', 'removeWindow', 2001, 'Tablet');
    assert.deepEqual([page().length, page(1, show().layouts.Tablet), assigned('1.001')], [2, ['2002 1.002 Blue'], 'Dimmer'], 'the other screen still uses the fader');
    a.type('Undo');
    assert.deepEqual(page(1, show().layouts.Tablet), ['2002 1.002 Blue', '2001 1.001 Red']);

    a.call('Show', 'removeWindow', 2001, 'Tablet');
    a.call('Show', 'removeLayout', 'Tablet');
    assert.equal(a.type('Undo'), 'Error: Nothing to undo');
});

test('saved is saved', async () => {
    const dirty = async () => { await nap(); return server.store.info().dirty; };
    start();
    assert.equal(await dirty(), true);
    a.call('Show', 'saveAs', 'Other name');
    assert.equal(await dirty(), false, 'also with a new name');
    assert.equal(a.got.filter(m => m.file).at(-1).file.dirty, false, 'the screens know');
    a.call('Show', 'setName', 'Third name');
    assert.equal(await dirty(), true);
    a.call('Show', 'save');
    assert.equal(await dirty(), false);

    a.call('Show', 'newShow', 'Empty');
    assert.equal(await dirty(), false);
    a.call('Show', 'setLayout', menus(), null, true);
    assert.equal(await dirty(), false, 'the menus a screen puts into an empty show');
    assert.equal(b.news().at(-1).pages[0].length, 1);
    a.call('Show', 'setLayout', { ...menus(), 1: [win(2001, '1.001', 'Red')] });
    assert.equal(await dirty(), true);
});
