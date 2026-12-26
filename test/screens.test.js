const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { assert } = require('./bench.js');
const ConsoleServer = require('../server/console-server.js');
const Inputs = require('../server/inputs.js');

const showsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shows-'));
test.after(() => fs.rmSync(showsDir, { recursive: true, force: true }));
const server = new ConsoleServer({ showsDir });
const { playback } = server.engine;

class Socket extends EventEmitter {
    constructor() {
        super();
        Object.assign(this, { readyState: 1, pings: 0, ended: false });
        server.attach(this);
    }
    send() { }
    ping() { this.pings++; }
    terminate() { this.ended = true; this.readyState = 3; this.emit('close'); }
    say(msg) { this.emit('message', Buffer.from(JSON.stringify(msg)), false); }
}

PatchManager.patch({ typeKey: PatchManager.addType(GenericTypes.create('Dimmer')), modeName: '8 bit', fid: 1, count: 1 });
const setup = new Socket();
['1 At 100', 'Store Seq 1 Cue 1', 'Clear'].forEach(line => setup.say({ type: 'cmd', line }));
const check = (after) => { for (let ms = 1000; ms <= after; ms += 1000) server._checkScreens(server._checkedAt + 1000); };
server._checkScreens();

test('a screen that is silent lets go of Flash, later it is closed', () => {
    const tablet = new Socket();
    tablet.say({ type: 'cmd', line: 'Seq 1 Flash on' });
    tablet.say({ type: 'midi', device: 'Pad', data: [] });
    server.store.getShowFile().settings.input = Inputs.clean({ midi: true });
    server.store.getShowFile().memory.inputs = { 'midi/Pad/ch1/note1': { type: 'executorKey', slot: 1, key: 'flash' } };
    tablet.say({ type: 'midi', device: 'Pad', data: [0x90, 1, 100] });
    assert.equal(playback._flashes.get(1).size, 2);
    check(3000);
    assert.equal(playback._flashes.size, 1, 'a short gap is nothing');
    check(3000);
    assert.equal(playback._flashes.size, 0);
    assert.equal(tablet.ended, false);
    check(12000);
    assert.equal(tablet.ended, true);
    assert.ok(tablet.pings > 10);
});

test('a screen that answers stays, also when the server was busy', () => {
    const screen = new Socket();
    screen.say({ type: 'cmd', line: 'Seq 1 Flash on' });
    server._checkScreens(server._checkedAt + 60000);
    assert.deepEqual([playback._flashes.size, screen.ended], [1, false]);
    screen.emit('close');
    assert.equal(playback._flashes.size, 0);
});

test('a broken message or a mistake in one part does not end the server', () => {
    const screen = new Socket();
    screen.emit('error', new Error('Invalid WebSocket frame'));
    const told = [];
    const before = console.error;
    console.error = (...args) => told.push(args[0]);
    const real = server.engine._render;
    server.engine._render = () => { throw new Error('broken'); };
    try {
        for (let i = 0; i < 5; i++) { server.engine.invalidate(); server.engine._frame(); }
    } finally {
        server.engine._render = real;
        console.error = before;
    }
    assert.deepEqual(told, ['[Console] light output failed:'], 'told once');
    server.engine.invalidate();
    server.engine._frame();
    assert.equal(server.engine._failing.size, 0);
});

test('the page notices a dead connection', async () => {
    const page = { sockets: [], events: [] };
    globalThis.location = { protocol: 'http:', host: 'x' };
    globalThis.WebSocket = class {
        static CONNECTING = 0; static OPEN = 1;
        constructor() { this.readyState = 0; page.sockets.push(this); }
        close() { this.closed = true; }
    };
    require('../public/programmer/console-link.js');
    const { ConsoleLink } = globalThis;
    ConsoleLink.on((event, data) => { if (event === 'connection') page.events.push(data.connected); });
    const watch = (seconds, hear = () => { }) => { for (let i = 0; i < seconds; i++) { hear(); ConsoleLink._watch(ConsoleLink._watchedAt + 1000); } };
    const open = () => { const ws = page.sockets.at(-1); ws.readyState = 1; ws.onopen(); return ws; };
    ConsoleLink.connect();
    ConsoleLink._watch();
    const first = open();
    watch(20, () => { ConsoleLink._heardAt = ConsoleLink._watchedAt; });
    assert.deepEqual(page.events, [true]);
    watch(6);
    assert.deepEqual([page.events, first.closed], [[true, false], true]);
    ConsoleLink.retryNow();
    const hanging = page.sockets.at(-1);
    ConsoleLink.retryNow();
    assert.deepEqual([page.sockets.length, hanging.closed], [3, true], 'Retry now does not wait for a try that hangs');
    open();
    hanging.onclose();
    first.onclose();
    assert.equal(ConsoleLink.connected, true, 'old connections do not matter any more');
    ConsoleLink._watch(ConsoleLink._watchedAt + 60000);
    assert.equal(ConsoleLink.connected, true, 'the page was asleep');
    clearTimeout(ConsoleLink._retryTimer);
});
