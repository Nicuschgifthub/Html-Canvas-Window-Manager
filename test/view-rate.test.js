/* The light values for the screens: each one as often as its 3D view wants them. */
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { assert } = require('./bench.js');
const ConsoleServer = require('../server/console-server.js');

const showsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shows-'));
test.after(() => fs.rmSync(showsDir, { recursive: true, force: true }));
const server = new ConsoleServer({ showsDir });
globalThis.FGMShowHandler = server.store;
const { engine } = server;

class Screen extends EventEmitter {
    constructor() { super(); this.readyState = 1; this.bufferedAmount = 0; this.values = 0; server.attach(this); }
    send(data) { if (Buffer.isBuffer(data)) this.values++; }
    want(rate) { this.emit('message', Buffer.from(JSON.stringify({ type: 'view', rate })), false); }
    count() { const n = this.values; this.values = 0; return n; }
}

let now = 1e6;
/* Frames of the output loop, `changes` = every frame has other values. */
const run = (seconds, rate = 30, changes = true) => {
    engine.settings = { ...engine.settings, rate };
    for (let i = 0; i < seconds * rate; i++) {
        now += 1000 / rate;
        if (changes) engine.monitorDirty();
        engine._sendMonitor(now);
    }
};
const near = (value, wanted) => assert.ok(Math.abs(value - wanted) <= 1, `${value} instead of ${wanted}`);

test('every screen at its own speed', () => {
    const [slow, middle, fast] = [new Screen(), new Screen(), new Screen()];
    middle.want(20); fast.want(44);
    run(1);
    [slow, middle, fast].forEach(s => s.count());
    run(10);
    near(slow.count(), 100); near(middle.count(), 200); near(fast.count(), 300);
    run(10, 44);
    near(slow.count(), 100); near(middle.count(), 200); near(fast.count(), 440);

    fast.want(10);
    run(10);
    near(fast.count(), 100);
    fast.want('nonsense');
    run(10);
    near(fast.count(), 100);
    fast.want(9999);
    assert.equal(Math.max(...[...server.clients.values()].map(c => c.view.rate)), 44);
    [slow, middle, fast].forEach(s => s.emit('close'));
});

test('nothing is sent when nothing changes, but the last value always arrives', () => {
    const screen = new Screen();
    run(1, 30, false);
    assert.equal(screen.count(), 1, 'a new screen gets the values once');
    engine.monitorDirty(); engine._sendMonitor(now += 33);
    engine.monitorDirty(); engine._sendMonitor(now += 33);
    run(1, 30, false);
    assert.equal(screen.count(), 2);
    assert.equal([...server.clients.values()][0].view.seen, engine._monitorVersion);
    screen.emit('close');
});

test('a slow connection skips values and does not fall behind', () => {
    const [good, bad] = [new Screen(), new Screen()];
    [good, bad].forEach(s => s.want(30));
    run(1);
    [good, bad].forEach(s => s.count());
    bad.bufferedAmount = 1e6;
    run(2);
    assert.deepEqual([good.count(), bad.count()], [60, 0]);
    bad.bufferedAmount = 0;
    run(1, 30, false);
    assert.equal(bad.count(), 1, 'the newest one');
    [good, bad].forEach(s => s.emit('close'));
});
