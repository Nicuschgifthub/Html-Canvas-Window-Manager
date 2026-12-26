const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const SCAN_MS = 3000;

class MidiParser {
    constructor(onMessage) {
        this.onMessage = onMessage;
        this._status = 0;
        this._data = [];
    }

    static _length(status) {
        const kind = status & 0xf0;
        return kind === 0xc0 || kind === 0xd0 ? 1 : 2;
    }

    push(bytes) {
        for (const b of bytes) {
            if (b >= 0xf8) continue;
            if (b >= 0x80) {
                this._status = b < 0xf0 ? b : 0;
                this._data = [];
                continue;
            }
            if (!this._status) continue;
            this._data.push(b);
            if (this._data.length < MidiParser._length(this._status)) continue;
            const m = MidiParser.read(this._status, this._data);
            this._data = [];
            if (m) this.onMessage(m);
        }
    }

    static read(status, [a, b = 0]) {
        const ch = `ch${(status & 0x0f) + 1}`;
        switch (status & 0xf0) {
            case 0x80: return { control: `${ch}/note${a}`, value: 0 };
            case 0x90: return { control: `${ch}/note${a}`, value: b / 127 };
            case 0xb0: return { control: `${ch}/cc${a}`, value: b / 127, ticks: b };
            case 0xe0: return { control: `${ch}/bend`, value: Math.min(1, (b * 128 + a) / 16256) };
            default: return null;
        }
    }
}

class MidiIn {
    constructor(onMessage, { dir = '/dev/snd', cards = '/proc/asound', out = dir } = {}) {
        this.onMessage = onMessage;
        this.dir = dir;
        this.out = out;
        this.cards = cards;
        this.devices = new Map();
        this.onGone = null;
        this.onFound = null;
        this._timer = null;
    }

    start() {
        if (this._timer) return;
        this._scan();
        this._timer = setInterval(() => this._scan(), SCAN_MS);
        this._timer.unref();
    }

    stop() {
        clearInterval(this._timer);
        this._timer = null;
        [...this.devices.keys()].forEach(file => this._close(file));
    }

    list() {
        return [...this.devices.values()].map(d => ({ name: d.name, error: d.error }));
    }

    _files() {
        try { return fs.readdirSync(this.dir).filter(f => /^midiC\d+D\d+$/.test(f)); } catch (e) { return []; }
    }

    _name(file) {
        const [, card, device] = /^midiC(\d+)D(\d+)$/.exec(file);
        let name = `card${card}`;
        try { name = fs.readFileSync(path.join(this.cards, `card${card}`, 'id'), 'utf8').trim() || name; } catch (e) { }
        return device === '0' ? name : `${name}-${Number(device) + 1}`;
    }

    _scan() {
        const files = this._files();
        [...this.devices.keys()].filter(f => !files.includes(f)).forEach(f => this._close(f));
        files.forEach(f => {
            const before = this.devices.get(f);
            if (before && before.child) {
                if (performance.now() - before.openedAt >= SCAN_MS) before.error = null;
                return;
            }
            if (before) this._close(f);
            this._open(f, before);
        });
    }

    _open(file, before = null) {
        const again = !!before && performance.now() - before.openedAt < SCAN_MS * 1.5;
        const names = [...this.devices.values()].map(d => d.name);
        let name = this._name(file);
        for (let n = 2; names.includes(name); n++) name = `${this._name(file)}#${n}`;
        const parser = new MidiParser((m) => this.onMessage(`midi/${name}/${m.control}`, m));
        const child = spawn('cat', [path.join(this.dir, file)], { stdio: ['ignore', 'pipe', 'pipe'] });
        const device = { name, file, child, error: again ? before.error : null, out: undefined, openedAt: performance.now() };
        this.devices.set(file, device);
        child.stdout.on('data', (data) => { device.error = null; parser.push(data); });
        child.stderr.on('data', (text) => {
            const error = String(text).trim().split(': ').pop();
            if (error !== device.error) console.warn(`[MIDI] ${name}: ${error}`);
            device.error = error;
        });
        child.on('error', (e) => { device.error = e.message; });
        child.on('close', () => { if (this.devices.get(file) === device) { device.child = null; this._lost(device); } });
        if (!again) console.log(`[MIDI] ${name} connected`);
        if (this.onFound) this.onFound(`midi/${name}/`);
    }

    send(name, bytes) {
        const device = [...this.devices.values()].find(d => d.name === name && d.child);
        if (!device) return false;
        try {
            if (device.out === undefined) {
                device.out = null;
                device.out = fs.openSync(path.join(this.out, device.file), fs.constants.O_WRONLY | fs.constants.O_NONBLOCK);
            }
            return device.out !== null && fs.writeSync(device.out, Buffer.from(bytes)) === bytes.length;
        } catch (e) { return false; }
    }

    _close(file) {
        const device = this.devices.get(file);
        this.devices.delete(file);
        if (!device) return;
        if (device.child) device.child.kill();
        if (device.out) fs.closeSync(device.out);
        device.out = null;
        this._lost(device);
    }

    _lost(device) {
        if (this.onGone) this.onGone(`midi/${device.name}/`);
    }
}

MidiIn.MidiParser = MidiParser;
module.exports = MidiIn;
