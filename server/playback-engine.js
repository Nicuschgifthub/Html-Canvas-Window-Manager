/*
 * PlaybackEngine (global `Playback`): runs the sequences on the server (Go,
 * Back, Pause, Off, Goto, Flash, cue timing and fades, effects in cues).
 *
 * When several sequences control the same light, the highest dimmer wins (HTP)
 * and for everything else the sequence that was started last (LTP). The master
 * of a sequence scales its dimmer values.
 */

const EffectEngine = require('./effect-engine.js');
const EffectCurve = require('../public/programmer/effect-curve.js');

class PlaybackEngine {
    constructor() {
        this.players = new Map();
        this._order = 0;
        this._flashes = new Map();
        /* Sequence that Go, Back, Cue … without a number are for. */
        this.lastUsed = null;
        this.onChange = null;
        /* Start time of an effect running in the programmer, so it runs on without a jump when a cue takes it over. */
        this.effectStart = () => undefined;
    }

    current() {
        if (this.lastUsed && Sequences.get(this.lastUsed)) return this.lastUsed;
        return Sequences.list()[0]?.slot || 1;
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
        const index = p.held ? p.index : p.index - 1;
        if (index < 0) return this._fail(`${Sequences.get(slot)?.name || 'Sequence'}: first cue`);
        this._start(slot, index);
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
        this._flashes.clear();
        this._notify();
    }

    /*
     * Full level while the button is held. A sequence that is off is started for
     * that time. `client` is the remote that holds it: with two of them the last
     * one to let go ends the flash.
     */
    flash(slot, on, client = '') {
        slot = Number(slot);
        const seq = Sequences.get(slot);
        const holding = this._flashes.get(slot);
        if (on) {
            if (!seq || !seq.cues.length) return this._fail(`Sequence ${slot} has no cues`);
            if (holding) { holding.add(client); return true; }
            this._flashes.set(slot, new Set([client]));
            const p = this.players.get(slot);
            if (!p || p.releasing) {
                this._start(slot, 0, { instant: true });
                this.players.get(slot).flashed = true;
            }
        } else {
            if (!holding || !holding.delete(client) || holding.size) return false;
            this._flashes.delete(slot);
            if (this.players.get(slot)?.flashed) this.players.delete(slot);
        }
        this._notify();
        return true;
    }

    /* A remote disconnected while it held flash buttons. */
    releaseFlashes(client) {
        [...this._flashes.keys()].forEach(slot => this.flash(slot, false, client));
    }

    masterOf(slot) {
        return this._flashes.has(slot) ? 1 : Masters.sequence(slot);
    }

    /* An executor fader moved: it can start a sequence that is off and stop it at 0. */
    masterChanged(slot, before, level) {
        const p = this.players.get(slot);
        const running = !!p && !p.releasing;
        const { faderStart, faderStop } = Sequences.settingsOf(slot);
        if (faderStart && before === 0 && level > 0 && !running && Sequences.get(slot)?.cues.length) this.go(slot);
        else if (faderStop && level === 0 && running) this.off(slot);
        else if (p) this._notify();
    }

    presetsChanged() {
        let changed = false;
        this.players.forEach((p, slot) => {
            if (p.releasing || p.held) return;
            this._setTarget(p, slot, p.index);
            changed = true;
        });
        if (changed) this._notify();
    }

    /*
     * The cues of a sequence were edited. A running player stays on its cue
     * (also when that cue got a new number). When its cue was deleted it holds
     * the look until the next Go or until that cue is stored again; another cue
     * that takes over its number does not change the stage. A changed time / fade counts from the next Go,
     * so an edit never restarts a fade on stage.
     */
    cueChanged(slot, { renumbered = null, stored = null, restored = false } = {}) {
        slot = Number(slot);
        const p = this.players.get(slot);
        if (!p || p.releasing) return;
        const seq = Sequences.get(slot);
        if (!seq || !seq.cues.length) { this.release(slot); return; }
        if (renumbered && !p.held && p.cueNo === renumbered.from) p.cueNo = renumbered.to;

        const index = seq.cues.findIndex(c => c.no === p.cueNo);
        p.held = index === -1 || (p.held && !restored && stored !== p.cueNo);
        if (p.held) {
            p.index = seq.cues.filter(c => c.no < p.cueNo).length - 1;
        } else {
            p.index = index;
            this._setTarget(p, slot, index);
            p.delay = (Number(seq.cues[index].delay) || 0) * 1000;
        }
        p.done = false;
        this._schedule(p, seq);
        this._notify();
    }

    /* Undo changed sequences, presets or effects behind the players' back. */
    refresh() {
        [...this.players.keys()].forEach(slot => this.cueChanged(slot, { restored: true }));
    }

    /* Sets what the player goes to, with its effects ready to play. */
    _setTarget(p, slot, index) {
        const now = Date.now();
        const ready = new Map();
        p.to = Sequences.trackedState(slot, index);
        p.to.forEach(entry => {
            if (!entry.fx) return;
            const { cueEffect, index: at } = entry.fx;
            let effect = ready.get(cueEffect);
            if (!effect) {
                effect = EffectEngine.normalise({ ...SequencesCore.effectOf(cueEffect), id: cueEffect.id, fids: cueEffect.fids, slots: cueEffect.slots, running: true });
                ready.set(cueEffect, effect);
                if (!p.effectStarts.has(effect.id)) p.effectStarts.set(effect.id, this.effectStart(effect.id) ?? now);
            }
            entry.fx = { effect, index: at, start: p.effectStarts.get(effect.id) };
        });
    }

    _start(slot, index, { release = false, instant = false } = {}) {
        const now = Date.now();
        const seq = Sequences.get(slot);
        const cue = seq.cues[index];
        this.lastUsed = slot;
        const old = this.players.get(slot);
        const from = old ? this._output(old, now) : new Map();
        const seconds = (v) => (instant ? 0 : (Number(v) || 0) * 1000);
        const p = {
            slot,
            index,
            cueNo: cue ? cue.no : old.cueNo,
            held: false,
            from,
            to: new Map(),
            effectStarts: old ? old.effectStarts : new Map(),
            goAt: now,
            time: release ? 0 : seconds(cue.time),
            fade: seconds(release ? Sequences.settingsOf(slot).offFade : cue.fade),
            delay: release ? 0 : seconds(cue.delay),
            order: ++this._order,
            paused: false,
            pausedAt: null,
            releasing: release,
            nextAt: null,
            done: false
        };
        if (!release) {
            this._setTarget(p, slot, index);
            this._schedule(p, seq);
        }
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
        if (p.held) return;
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

    static _sameEffect(a, b) {
        return !!(a.fx && b.fx && a.fx.effect.id === b.fx.effect.id && a.fx.index === b.fx.index && a.fx.start === b.fx.start);
    }

    /* The value of an entry right now: its effect evaluated on its own value, or on `rest` when it has none. */
    static _value(ch, entry, rest, now) {
        if (!entry.fx) return entry;
        const { effect, index, start } = entry.fx;
        const fn = ch.functions[entry.fnIndex];
        const w = EffectCurve.valueAt(effect, index, (now - start) * effect.bpm * effect.rate / 60000);
        let norm = effect.low + (effect.high - effect.low) * w;
        if (effect.mode === 'relative') {
            const raw = entry.raw ?? rest.raw;
            norm = (raw >= fn.dmxFrom && raw <= fn.dmxTo ? FixturePatch.rawToNorm(fn, raw) : 0) + (w - 0.5) * effect.size;
        }
        return { raw: FixturePatch.normToRaw(fn, norm), attribute: entry.attribute, fnIndex: entry.fnIndex };
    }

    /*
     * One channel of a player at fade position t (-1 = not started, 1 = done).
     * `rest` is what the channel does without this player: it fades in from there
     * and back to it. Returns null when the player leaves the channel alone.
     */
    static _mix(ch, a, b, t, rest, now) {
        const lerp = (x, y) => Math.round(x + (y - x) * t);
        if (a && b && t >= 0 && t < 1 && PlaybackEngine._sameEffect(a, b)) {
            const raw = a.raw === undefined || b.raw === undefined ? b.raw : lerp(a.raw, b.raw);
            return PlaybackEngine._value(ch, { ...b, raw }, rest, now);
        }
        const from = a && t < 1 ? PlaybackEngine._value(ch, a, rest, now) : null;
        if (!b) {
            if (!from) return null;
            if (t < 0 || PlaybackEngine._discrete(ch, from, rest.fnIndex >= 0 ? rest : from)) return from;
            return { ...from, raw: lerp(from.raw, rest.raw) };
        }
        if (t < 0) return from;
        const to = PlaybackEngine._value(ch, b, rest, now);
        if (t >= 1) return to;
        const start = from || (rest.fnIndex >= 0 ? rest : { ...rest, fnIndex: to.fnIndex });
        if (PlaybackEngine._discrete(ch, start, to)) return to;
        return { raw: lerp(start.raw, to.raw), attribute: to.attribute, fnIndex: to.fnIndex };
    }

    static _channel(key) {
        const tab = key.indexOf('\t');
        const fixture = PatchManager.getFixture(Number(key.slice(0, tab)));
        const ch = fixture && fixture.getChannel(key.slice(tab + 1));
        return ch ? { fixture, ch } : null;
    }

    static _keys(p, t) {
        return t >= 1 ? p.to.keys() : new Set([...p.from.keys(), ...p.to.keys()]);
    }

    /* What a player does right now, as the start of its next fade. Effects that go on stay effects. */
    _output(p, now) {
        const t = this._progress(p, now);
        if (t >= 1) return new Map(p.to);
        const out = new Map();
        this._layer(now, { own: { player: p, values: out } });
        out.forEach((v, key) => {
            const a = p.from.get(key), b = p.to.get(key);
            if (a && b && PlaybackEngine._sameEffect(a, b)) out.set(key, b);
            else if (a && t < 0) out.set(key, a);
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

    /*
     * All players together, as Map "fid\tchannelKey" → { fixture, ch, raw, attribute,
     * fnIndex, slot }. With `still` moving effects are left out, `own` collects
     * what one player does by itself.
     */
    _layer(now, { still = false, own = null } = {}) {
        const out = new Map();
        const list = [...this.players.values()].sort((a, b) => a.order - b.order);
        const progress = list.map(p => this._progress(p, now));
        const calm = (e) => (!e || !e.fx ? e : e.raw === undefined ? undefined : { raw: e.raw, attribute: e.attribute, fnIndex: e.fnIndex });
        const usedByOthers = (key, p) => list.some(o => o !== p && (o.to.has(key) || o.from.has(key)));

        list.forEach((p, i) => {
            const t = progress[i];
            const master = this.masterOf(p.slot);
            for (const key of PlaybackEngine._keys(p, t)) {
                const hit = PlaybackEngine._channel(key);
                if (!hit) continue;
                const { fixture, ch } = hit;
                let a = p.from.get(key), b = p.to.get(key);
                if (still) { a = calm(a); b = calm(b); }
                const below = out.get(key);
                const isDimmer = (b || a)?.attribute === 'Dimmer';

                let rest = below || { raw: ch.default, fnIndex: -1 };
                if (isDimmer && list.length > 1 && usedByOthers(key, p)) {
                    const fn = ch.functions[(b || a).fnIndex];
                    rest = { raw: fn ? fn.dmxFrom : 0, fnIndex: -1 };
                }
                const v = PlaybackEngine._mix(ch, a, b, t, rest, now);
                if (!v) continue;
                if (own && own.player === p) own.values.set(key, { raw: v.raw, attribute: v.attribute, fnIndex: v.fnIndex });

                let raw = v.raw;
                if (v.attribute === 'Dimmer') {
                    const fn = ch.functions[v.fnIndex];
                    if (master < 1 && fn) raw = FixturePatch.normToRaw(fn, FixturePatch.rawToNorm(fn, raw) * master);
                    if (below && below.attribute === 'Dimmer' && below.raw > raw) continue;
                }
                out.set(key, { fixture, ch, raw, attribute: v.attribute, fnIndex: v.fnIndex, slot: p.slot });
            }
        });

        if (list.some(p => this.masterOf(p.slot) < 1)) this._dimColors(out);
        return out;
    }

    /*
     * A cue with only a colour for a light without a dimmer channel: nobody set the
     * virtual dimmer, so the master of the sequence that colours it does.
     */
    _dimColors(out) {
        const fixtures = new Set([...out.values()].map(v => v.fixture).filter(f => f.virtualDimmers.length));
        fixtures.forEach(fixture => fixture.virtualDimmers.forEach(({ channel, colors, covered }) => {
            const key = `${fixture.fid}\t${channel.key}`;
            if (covered || out.has(key)) return;
            const owners = colors.map(ch => out.get(`${fixture.fid}\t${ch.key}`)).filter(Boolean);
            if (!owners.length) return;
            const master = Math.max(...owners.map(v => this.masterOf(v.slot)));
            if (master < 1) out.set(key, { fixture, ch: channel, raw: Math.round(channel.default * master), attribute: 'Dimmer', fnIndex: 0, slot: owners[0].slot });
        }));
    }

    snapshotValues(now = Date.now()) {
        const out = new Map();
        this._layer(now, { still: true }).forEach(({ fixture, ch, raw, attribute, fnIndex, slot }, key) => {
            const fn = ch.functions[fnIndex] || fixture.decodeValue(ch, raw).fn;
            out.set(key, [fixture.fid, ch.key, attribute || (fn ? fn.attribute : null), fn ? fn.index : -1, raw, slot]);
        });
        return out;
    }

    apply(writeRaw, now = Date.now()) {
        this._layer(now).forEach(({ fixture, ch, raw }) => writeRaw(fixture, ch, raw));
        this.players.forEach(p => {
            if (p.done || this._progress(p, now) < 1) return;
            p.done = true;
            p.from = new Map();
            this._notify();
        });
    }

    /* Is a cue playing effects? They need a new frame all the time. */
    hasEffects() {
        for (const p of this.players.values()) {
            for (const e of p.to.values()) if (e.fx) return true;
            for (const e of p.from.values()) if (e.fx) return true;
        }
        return false;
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
                held: p.held,
                paused: p.paused,
                releasing: p.releasing,
                flash: this._flashes.has(slot)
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
