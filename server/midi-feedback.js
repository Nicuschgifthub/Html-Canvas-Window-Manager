const PASS_MS = 50;
const REST_MS = 300;
const ECHO_MS = 500;
const BUTTON_ECHO_MS = 60;

class MidiFeedback {
    constructor({ controls, valueOf, isButton, send }) {
        this._controls = controls;
        this._valueOf = valueOf;
        this._isButton = isButton;
        this._send = send;
        this._known = new Map();
        this._touched = new Set();
        this._again = Infinity;
        this._dirty = true;
        this._timer = null;
    }

    run(on) {
        if (on && !this._timer) {
            this.forget('');
            this._timer = setInterval(() => this.tick(), PASS_MS);
            this._timer.unref();
        } else if (!on && this._timer) {
            clearInterval(this._timer);
            this._timer = null;
        }
    }

    changed() {
        this._dirty = true;
    }

    forget(prefix) {
        [...this._known.keys()].filter(c => c.startsWith(prefix)).forEach(c => this._known.delete(c));
        [...this._touched].filter(c => c.startsWith(prefix)).forEach(c => this._touched.delete(c));
        this.changed();
    }

    static parse(control) {
        const m = /^midi\/(.+)\/ch(\d+)\/(cc|note|bend)(\d*)$/.exec(control);
        return m ? { device: m[1], channel: Number(m[2]) - 1, kind: m[3], number: Number(m[4]) || 0 } : null;
    }

    static bytes({ channel, kind, number }, value) {
        if (kind === 'bend') {
            const n = value >= 1 ? 16383 : Math.round(value * 16256);
            return [0xe0 | channel, n & 0x7f, n >> 7];
        }
        return [(kind === 'cc' ? 0xb0 : 0x90) | channel, number, Math.round(value * 127)];
    }

    static _same(a, b) {
        return a === b || (Math.abs(a - b) < 0.006 && b > 0 && b < 1);
    }

    heard(control, value, now = Date.now()) {
        const touch = /^(midi\/.+)\/ch1\/note(\d+)$/.exec(control);
        if (touch && touch[2] >= 104 && touch[2] <= 112) this._touch(`${touch[1]}/ch${touch[2] - 103}/bend`, value > 0, now);

        const a = this._controls()[control];
        if (!a || !this._timer) return false;
        const known = this._known.get(control);
        if (a.relative) { this.changed(); return false; }
        const button = this._isButton(a);
        if (known && !(button && value === 0) && now - known.sentAt < (button ? BUTTON_ECHO_MS : ECHO_MS) && MidiFeedback._same(known.at, value)) return true;
        this._known.set(control, button ? {} : { at: value, movedAt: now, echo: true });
        this.changed();
        return false;
    }

    _touch(fader, on, now) {
        if (on) { this._touched.add(fader); return; }
        if (!this._touched.delete(fader)) return;
        this._known.set(fader, { ...this._known.get(fader), movedAt: now, echo: true });
        this.changed();
    }

    assigned(control, assignment) {
        const at = MidiFeedback.parse(control);
        if (at && !assignment && this._timer && this._known.get(control)?.at > 0 && at.kind !== 'bend') this._send(at.device, MidiFeedback.bytes(at, 0));
        this._known.delete(control);
        this.changed();
    }

    tick(now = Date.now()) {
        if (!this._dirty && now < this._again) return;
        this._dirty = false;
        this._again = Infinity;
        let reader = null;
        const read = (fixture, ch) => (reader = reader || Programmer.stageReader())(fixture, ch);
        Object.entries(this._controls()).forEach(([control, a]) => {
            const at = MidiFeedback.parse(control);
            if (!at || this._touched.has(control)) return;
            const known = this._known.get(control) || {};
            const rest = known.movedAt === undefined ? 0 : known.movedAt + REST_MS - now;
            if (rest > 0) { this._again = Math.min(this._again, now + rest); return; }
            const value = this._valueOf(a, read);
            if (value === null) return;
            const want = a.invert && !this._isButton(a) ? 1 - value : value;
            if (known.at !== undefined && !known.echo && MidiFeedback._same(known.at, want)) return;
            if (this._send(at.device, MidiFeedback.bytes(at, want))) this._known.set(control, { at: want, sentAt: now });
        });
    }
}

module.exports = MidiFeedback;
