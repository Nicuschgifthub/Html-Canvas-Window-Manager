/*
 * MastersCore (global `Masters`): grand master, blackout and the master level
 * of every sequence (executor faders). Grand master, blackout and programmer time belong to the
 * running console and are not saved, the sequence masters are part of the show.
 */

class MastersCore {
    constructor() {
        this.grandMaster = 1;
        this.blackout = false;
        /* Seconds typed values, presets and Clear need to fade in the programmer. */
        this.programmerTime = 0;
        this._listeners = [];
    }

    static _level(v) {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
    }

    /* What the whole rig is scaled with, but for the dimmers the programmer has and parked ones. */
    get level() {
        return this.blackout ? 0 : this.grandMaster;
    }

    setGrandMaster(level) {
        const next = MastersCore._level(level);
        if (next === this.grandMaster) return;
        this.grandMaster = next;
        this._emit('grandMaster', {});
    }

    setBlackout(on = !this.blackout) {
        if (!!on === this.blackout) return;
        this.blackout = !!on;
        this._emit('grandMaster', {});
    }

    /* Said with a Blackout: which lights do not go dark, '' when all of them do. */
    blackoutNote() {
        const n = Programmer.litByHand().length;
        return [Park.note(), n ? `${n} light${n === 1 ? '' : 's'} in the programmer stay${n === 1 ? 's' : ''} on` : ''].filter(Boolean).join(', ');
    }

    static get MAX_PROGRAMMER_TIME() { return 10; }

    setProgrammerTime(seconds) {
        const next = Math.round(Math.max(0, Math.min(60, Number(seconds) || 0)) * 10) / 10;
        if (next === this.programmerTime) return;
        this.programmerTime = next;
        this._emit('programmerTime', {});
    }

    _executors() {
        const show = FGMShowHandler.getShowFile();
        show.memory = show.memory || {};
        if (!show.memory.executor || typeof show.memory.executor !== 'object') show.memory.executor = {};
        return show.memory.executor;
    }

    /* Master of a sequence, 1 until somebody moved it. */
    sequence(slot) {
        const e = this._executors()[String(slot)];
        return e && Number.isFinite(e.master) ? e.master : 1;
    }

    setSequence(slot, level) {
        slot = Number(slot);
        const before = this.sequence(slot);
        const next = MastersCore._level(level);
        if (next === before) return;
        this._executors()[String(slot)] = { master: next };
        this._emit('sequence', { slot, before, level: next });
    }

    removeSequence(slot) {
        delete this._executors()[String(slot)];
    }

    swapSequences(a, b) {
        const all = this._executors();
        const [x, y] = [all[String(a)], all[String(b)]];
        if (y) all[String(a)] = y; else delete all[String(a)];
        if (x) all[String(b)] = x; else delete all[String(b)];
    }

    toJSON() {
        return { grandMaster: this.grandMaster, blackout: this.blackout, programmerTime: this.programmerTime };
    }

    hydrate(data) {
        if (data) {
            this.grandMaster = MastersCore._level(data.grandMaster);
            this.blackout = !!data.blackout;
            this.programmerTime = Number(data.programmerTime) || 0;
        }
        this._emit('server', {});
    }

    on(callback) {
        this._listeners.push(callback);
        return () => { this._listeners = this._listeners.filter(l => l !== callback); };
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('Masters listener error:', e); }
        });
    }
}

const Masters = new MastersCore();
globalThis.Masters = Masters;
globalThis.MastersCore = MastersCore;
if (typeof module !== 'undefined') module.exports = Masters;
