/*
 * PlaybackEngine (global `Playback`): runs the sequences on the server (Go,
 * Back, Pause, Off, Goto, cue timing and fades, LTP).
 */

class PlaybackEngine {
    constructor() {
        this.players = new Map();
        this._order = 0;
        this.onChange = null;
    }

    go(slot) {
        slot = Number(slot);
        const seq = Sequences.get(slot);
        if (!seq || !seq.cues.length) return this._fail(`Sequence ${slot} has no cues`);
        const p = this.players.get(slot);
        let index = p && !p.releasing ? p.index + 1 : 0;
        if (p && p.paused) { this.pause(slot); return true; }
        if (index >= seq.cues.length) {
            if (!Sequences.settingsOf(slot).wrap) return this._fail(`${seq.name}: last cue`);
            index = 0;
        }
        this._start(slot, index);
        return true;
    }

    back(slot) {
        slot = Number(slot);
        const p = this.players.get(slot);
        if (!p || p.releasing) return this._fail(`Sequence ${slot} is off`);
        if (p.index <= 0) return this._fail(`${Sequences.get(slot)?.name || 'Sequence'}: first cue`);
        this._start(slot, p.index - 1);
        return true;
    }

    goto(slot, no) {
        slot = Number(slot);
        const index = Sequences.cueIndex(slot, no);
        if (index < 0) return this._fail(`Sequence ${slot}: no cue ${no}`);
        this._start(slot, index);
        return true;
    }

    pause(slot) {
        slot = Number(slot);
        const p = this.players.get(slot);
        if (!p) return false;
        const now = Date.now();
        if (p.paused) {
            const held = now - p.pausedAt;
            p.goAt += held;
            if (p.nextAt) p.nextAt += held;
            p.paused = false;
            p.pausedAt = null;
        } else {
            p.paused = true;
            p.pausedAt = now;
        }
        p.done = false;
        this._notify();
        return true;
    }

    off(slot) {
        slot = Number(slot);
        const p = this.players.get(slot);
        if (!p || p.releasing) return false;
        this._start(slot, p.index, { release: true });
        return true;
    }

    release(slot) {
        if (this.players.delete(Number(slot))) this._notify();
        return true;
    }

    releaseAll() {
        if (!this.players.size) return;
        this.players.clear();
        this._notify();
    }

    presetsChanged() {
        let changed = false;
        this.players.forEach((p, slot) => {
            if (p.releasing) return;
            p.to = Sequences.trackedState(slot, p.index);
            changed = true;
        });
        if (changed) this._notify();
    }

    cueChanged(slot) {
        slot = Number(slot);
        const p = this.players.get(slot);
        if (!p || p.releasing) return;
        const seq = Sequences.get(slot);
        if (!seq || !seq.cues.length) { this.release(slot); return; }
        const index = Math.max(0, seq.cues.findIndex(c => c.no === p.cueNo));
        p.index = index === -1 ? Math.min(p.index, seq.cues.length - 1) : index;
        const cue = seq.cues[p.index];
        p.cueNo = cue.no;
        p.to = Sequences.trackedState(slot, p.index);
        p.time = (Number(cue.time) || 0) * 1000;
        p.fade = (Number(cue.fade) || 0) * 1000;
        p.delay = (Number(cue.delay) || 0) * 1000;
        p.done = false;
        this._schedule(p, seq);
        this._notify();
    }

    _start(slot, index, { release = false } = {}) {
        const now = Date.now();
        const seq = Sequences.get(slot);
        const cue = seq.cues[index];
        const old = this.players.get(slot);
        const from = old ? this._output(old, now) : new Map();
        const p = {
            slot,
            index,
            cueNo: cue.no,
            from,
            to: release ? new Map() : Sequences.trackedState(slot, index),
            goAt: now,
            time: release ? 0 : (Number(cue.time) || 0) * 1000,
            fade: (release ? Sequences.settingsOf(slot).offFade : Number(cue.fade) || 0) * 1000,
            delay: release ? 0 : (Number(cue.delay) || 0) * 1000,
            order: ++this._order,
            paused: false,
            pausedAt: null,
            releasing: release,
            nextAt: null,
            done: false
        };
        if (!release) this._schedule(p, seq);
        this.players.set(slot, p);
        this._notify();
    }

    _nextIndex(p, seq) {
        if (!seq || !seq.cues.length) return -1;
        if (p.index + 1 < seq.cues.length) return p.index + 1;
        return Sequences.settingsOf(p.slot).wrap && seq.cues.length > 1 ? 0 : -1;
    }

    _schedule(p, seq) {
        p.nextAt = null;
        const next = seq.cues[this._nextIndex(p, seq)];
        if (!next || next.trig !== 'follow') return;
        p.nextAt = p.goAt + p.time + p.fade + p.delay;
    }

    _progress(p, now) {
        const at = p.paused ? p.pausedAt : now;
        const elapsed = at - p.goAt - p.time;
        if (elapsed < 0) return -1;
        if (p.fade <= 0) return 1;
        return Math.min(1, elapsed / p.fade);
    }

    static _discrete(ch, a, b) {
        if (a.fnIndex !== b.fnIndex) return true;
        const fn = ch.functions[b.fnIndex];
        return !!(fn && fn.wheel);
    }

    _mix(p, key, ch, t) {
        const a = p.from.get(key);
        const b = p.to.get(key);
        const def = { raw: ch.default, attribute: null, fnIndex: -1 };

        if (!b) {
            if (!a || t >= 1) return null;
            if (t < 0 || PlaybackEngine._discrete(ch, a, a)) return a;
            return { ...a, raw: Math.round(a.raw + (def.raw - a.raw) * t) };
        }
        const start = a || { ...def, fnIndex: b.fnIndex };
        if (t < 0) return a || null;
        if (t >= 1 || PlaybackEngine._discrete(ch, start, b)) return b;
        return { raw: Math.round(start.raw + (b.raw - start.raw) * t), attribute: b.attribute, fnIndex: b.fnIndex };
    }

    _output(p, now) {
        const out = new Map();
        const t = this._progress(p, now);
        const keys = new Set([...p.from.keys(), ...p.to.keys()]);
        keys.forEach(key => {
            const [fid, channelKey] = key.split('\t');
            const fixture = PatchManager.getFixture(Number(fid));
            const ch = fixture && fixture.getChannel(channelKey);
            if (!ch) return;
            const v = this._mix(p, key, ch, t);
            if (v) out.set(key, { raw: v.raw, attribute: v.attribute, fnIndex: v.fnIndex });
        });
        return out;
    }

    tick(now = Date.now()) {
        [...this.players.values()].forEach(p => {
            if (p.paused) return;
            if (p.releasing && p.done) { this.players.delete(p.slot); this._notify(); return; }
            if (p.nextAt !== null && now >= p.nextAt) {
                p.nextAt = null;
                this.go(p.slot);
            }
        });
    }

    _layer(now, write) {
        const list = [...this.players.values()].sort((a, b) => a.order - b.order);
        list.forEach(p => {
            const t = this._progress(p, now);
            const keys = new Set([...p.from.keys(), ...p.to.keys()]);
            keys.forEach(key => {
                const tab = key.indexOf('\t');
                const fixture = PatchManager.getFixture(Number(key.slice(0, tab)));
                const ch = fixture && fixture.getChannel(key.slice(tab + 1));
                if (!ch) return;
                const v = this._mix(p, key, ch, t);
                if (v) write(fixture, ch, v, p);
            });
        });
        return list;
    }

    snapshotValues(now = Date.now()) {
        const out = new Map();
        this._layer(now, (fixture, ch, v, p) => {
            const fn = ch.functions[v.fnIndex] || fixture.decodeValue(ch, v.raw).fn;
            out.set(`${fixture.fid}\t${ch.key}`, [fixture.fid, ch.key, v.attribute || (fn ? fn.attribute : null), fn ? fn.index : -1, v.raw, p.slot]);
        });
        return out;
    }

    apply(writeRaw, now = Date.now()) {
        const list = this._layer(now, (fixture, ch, v) => writeRaw(fixture, ch, v.raw));
        list.forEach(p => {
            const t = this._progress(p, now);
            if (t >= 1 && !p.done) {
                p.done = true;
                p.from = new Map();
                this._notify();
            }
        });
    }

    hasRunning(now = Date.now()) {
        for (const p of this.players.values()) {
            if (p.paused) continue;
            if (!p.done || p.nextAt !== null) return true;
        }
        return false;
    }

    _phase(p, now) {
        const t = this._progress(p, now);
        const at = p.paused ? p.pausedAt : now;
        const frac = (from, to) => (to <= from ? 1 : Math.max(0, Math.min(1, (at - from) / (to - from))));
        let phase, progress;
        if (p.releasing) { phase = 'release'; progress = Math.max(0, t); }
        else if (t < 0) { phase = 'time'; progress = frac(p.goAt, p.goAt + p.time); }
        else if (t < 1) { phase = 'fade'; progress = t; }
        else if (p.nextAt !== null) { phase = 'delay'; progress = frac(p.goAt + p.time + p.fade, p.nextAt); }
        else { phase = 'on'; progress = 1; }
        const basePhase = phase;
        if (p.paused) phase = 'paused';
        return { phase, basePhase, progress: Math.round(progress * 20) / 20 };
    }

    runtimeJSON(now = Date.now()) {
        const out = {};
        this.players.forEach((p, slot) => {
            const seq = Sequences.get(slot);
            const t = this._progress(p, now);
            const { phase, basePhase, progress } = this._phase(p, now);
            const next = seq && seq.cues[this._nextIndex(p, seq)];
            out[String(slot)] = {
                index: p.index,
                cueNo: p.cueNo,
                count: seq ? seq.cues.length : 0,
                nextNo: next ? next.no : null,
                phase,
                basePhase,
                progress,
                fading: t < 1,
                waiting: t < 0,
                paused: p.paused,
                releasing: p.releasing
            };
        });
        return out;
    }

    _notify() {
        if (typeof this.onChange === 'function') this.onChange();
    }

    _fail(message) {
        if (typeof Pools !== 'undefined') Pools.fail(message);
        return false;
    }
}

module.exports = PlaybackEngine;
