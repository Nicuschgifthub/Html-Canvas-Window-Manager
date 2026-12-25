/*
 * SpeedGroups (global `Speed`): four tempos (A to D) effects can follow instead
 * of their own BPM. Set by typing, by tapping the beat, with a fader or by the
 * music (BeatDetector on the webpage). Saved with the show.
 */

class SpeedGroups {
    static get KEYS() { return ['A', 'B', 'C', 'D']; }
    static get DEFAULT_BPM() { return 60; }
    static get MAX_BPM() { return 600; }
    /* A fader that controls a tempo goes up to this. */
    static get FADER_BPM() { return 240; }
    /* Longer without a tap starts a new count. */
    static get TAP_PAUSE_MS() { return 2500; }

    constructor() {
        this._listeners = [];
        this._taps = new Map();
    }

    static clean(key) {
        const k = String(key ?? '').trim().toUpperCase();
        return SpeedGroups.KEYS.includes(k) ? k : null;
    }

    _all() {
        const show = FGMShowHandler.getShowFile();
        show.memory = show.memory || {};
        if (!show.memory.speedGroups || typeof show.memory.speedGroups !== 'object') show.memory.speedGroups = {};
        return show.memory.speedGroups;
    }

    bpm(key) {
        const v = this._all()[key]?.bpm;
        return Number.isFinite(v) ? v : SpeedGroups.DEFAULT_BPM;
    }

    set(key, bpm) {
        const k = SpeedGroups.clean(key);
        const n = Number(bpm);
        if (!k || !Number.isFinite(n)) return false;
        const next = Math.round(Math.max(0, Math.min(SpeedGroups.MAX_BPM, n)) * 10) / 10;
        if (next === this.bpm(k)) return true;
        this._all()[k] = { bpm: next };
        this._emit('bpm', { key: k, bpm: next });
        return true;
    }

    scale(key, factor) {
        const k = SpeedGroups.clean(key);
        return !!k && this.set(k, this.bpm(k) * factor);
    }

    /* From the second tap on the tempo is the average of the last eight beats. */
    tap(key, now = Date.now()) {
        const k = SpeedGroups.clean(key);
        if (!k) return null;
        const old = this._taps.get(k) || [];
        const taps = old.length && now - old[old.length - 1] < SpeedGroups.TAP_PAUSE_MS ? [...old, now].slice(-9) : [now];
        this._taps.set(k, taps);
        if (taps.length > 1) this.set(k, 60000 / ((now - taps[0]) / (taps.length - 1)));
        this._emit('tap', { key: k, count: taps.length });
        return this.bpm(k);
    }

    /* The BPM an effect runs with. */
    static of(effect) {
        const k = SpeedGroups.clean(effect.speedGroup);
        return k ? Speed.bpm(k) : effect.bpm;
    }

    on(callback) {
        this._listeners.push(callback);
        return () => { this._listeners = this._listeners.filter(l => l !== callback); };
    }

    notify() {
        this._emit('bpm', { reason: 'server' });
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('Speed listener error:', e); }
        });
    }
}

/*
 * BeatDetector: finds the beat in the loudness of the bass. Gets one level per
 * moment, tells when a beat starts and which tempo the last beats had.
 */
class BeatDetector {
    static get MIN_BPM() { return 70; }
    static get MAX_BPM() { return 180; }

    constructor() {
        this.levels = [];
        this.beats = [];
        this._above = false;
    }

    /* `level` from 0 to 1, `at` in ms. Returns true when a beat starts now. */
    feed(level, at) {
        this.levels.push({ level, at });
        while (this.levels.length && at - this.levels[0].at > 1500) this.levels.shift();
        const mean = this.levels.reduce((n, l) => n + l.level, 0) / this.levels.length;
        const top = Math.max(...this.levels.map(l => l.level));
        const loud = level > 0.05 && level > mean + (top - mean) * 0.5;
        const rising = loud && !this._above;
        this._above = loud;
        const last = this.beats[this.beats.length - 1];
        if (!rising || this.levels.length < 10 || (last !== undefined && at - last < 60000 / BeatDetector.MAX_BPM * 0.7)) return false;
        this.beats = [...this.beats.filter(b => at - b < 10000), at];
        return true;
    }

    /* The tempo most beats agree on, null as long as that is not clear. */
    bpm() {
        const gaps = [];
        this.beats.forEach((b, i) => {
            for (let k = i + 1; k < Math.min(this.beats.length, i + 5); k++) {
                let bpm = 60000 * (k - i) / (this.beats[k] - b);
                while (bpm < BeatDetector.MIN_BPM) bpm *= 2;
                while (bpm > BeatDetector.MAX_BPM) bpm /= 2;
                gaps.push(bpm);
            }
        });
        if (this.beats.length < 6) return null;
        const near = (bpm) => gaps.filter(g => Math.abs(g - bpm) < bpm * 0.03);
        const best = gaps.reduce((top, g) => { const list = near(g); return list.length > top.length ? list : top; }, []);
        return best.length >= gaps.length * 0.4 ? Math.round(best.reduce((n, g) => n + g, 0) / best.length * 10) / 10 : null;
    }
}

const Speed = new SpeedGroups();
globalThis.Speed = Speed;
globalThis.SpeedGroups = SpeedGroups;
globalThis.BeatDetector = BeatDetector;
if (typeof module !== 'undefined') module.exports = Speed;
