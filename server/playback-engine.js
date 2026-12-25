/*
 * PlaybackEngine (global `Playback`): runs the sequences on the server (Go,
 * Back, Pause, Off, Goto, Flash, cue timing and fades, effects in cues).
 *
 * When several sequences control the same light, the highest dimmer wins (HTP)
 * and for everything else the sequence that was started last (LTP). The master
 * of a sequence scales its dimmer values.
 *
 * With "Move in Black" a light that is dark goes to its place in the next cue
 * as soon as the running cue is done, see _planBlack.
 */

const EffectEngine = require('./effect-engine.js');
const EffectCurve = require('../public/programmer/effect-curve.js');

class PlaybackEngine {
    constructor() {
        this.players = new Map();
        this._order = 0;
        this._flashes = new Map();
        /* Players whose sequence or last cue was deleted while they were running, Undo starts them again. */
        this._gone = new Map();
        /* The cue shown in Blind, a player that is never on stage. */
        this._blind = null;
        /* Sequence that Go, Back, Cue … without a number are for. */
        this.lastUsed = null;
        this.onChange = null;
        /* Start time of an effect running in the programmer, so it runs on without a jump when a cue takes it over. */
        this.effectStart = () => undefined;
        /* What a channel still gets from the programmer while a value of it fades in or out. */
        this.programmerFade = () => undefined;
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
        this._gone.clear();
        this._blind = null;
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
        let changed = !!this._blind;
        this._blind = null;
        this.players.forEach((p, slot) => {
            if (p.releasing || p.held) return;
            this._setTarget(p, slot, p.index);
            p.planned = false;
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
        const seq = Sequences.get(slot);
        this._blindCueChanged(slot, renumbered);
        if (!seq || !seq.cues.length) {
            const running = this.players.get(slot);
            if (running && !running.releasing && !running.flashed) this._gone.set(slot, running);
            this.release(slot);
            return;
        }
        if (restored && this._gone.has(slot) && !this.players.has(slot)) this.players.set(slot, this._gone.get(slot));
        this._gone.delete(slot);
        const p = this.players.get(slot);
        if (!p || p.releasing) return;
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
        p.planned = false;
        this._schedule(p, seq);
        this._notify();
    }

    /* The cue shown in Blind was edited, got another number or is gone. */
    _blindCueChanged(slot, renumbered) {
        const cue = Programmer.blindCue;
        if (!cue || cue.slot !== slot) return;
        this._blind = null;
        const no = renumbered && renumbered.from === cue.no ? renumbered.to : cue.no;
        if (no !== cue.no || !Sequences.getCue(slot, no)) Programmer.setBlind(true, Sequences.getCue(slot, no) ? slot : null, no);
    }

    /* The cue shown in Blind like a running player, null when Blind shows the stage. */
    _blindPlayer() {
        const cue = Programmer.blindCue;
        const index = cue ? Sequences.cueIndex(cue.slot, cue.no) : -1;
        if (index < 0) return this._blind = null;
        if (!this._blind || this._blind.slot !== cue.slot || this._blind.cueNo !== cue.no) {
            this._blind = { slot: cue.slot, cueNo: cue.no, index, to: new Map(), effectStarts: new Map(), effects: new Map() };
            this._setTarget(this._blind, cue.slot, index);
        }
        return this._blind;
    }

    /*
     * The cue a channel ("fid\tchannelKey") has its value from: { slot, no, entry },
     * `no` is the cue that is on. With several sequences `owner` is preferred.
     */
    sourceOf(key, owner = null) {
        const blind = this._blindPlayer();
        const list = blind ? [blind] : [...this.players.values()].filter(p => !p.releasing && !p.held && !p.flashed).sort((a, b) => b.order - a.order);
        const having = list.filter(p => p.to.has(key));
        const p = having.find(o => o.slot === owner) || having[0];
        return p ? { slot: p.slot, no: p.cueNo, entry: p.to.get(key) } : null;
    }

    /* What Blind shows without the programmer: its cue, or the stage. */
    preview(writeRaw, now = Date.now()) {
        const blind = this._blindPlayer();
        if (!blind) { this._layer(now).forEach(({ fixture, ch, raw }) => writeRaw(fixture, ch, raw)); return; }
        blind.to.forEach((entry, key) => {
            const hit = PlaybackEngine._channel(key);
            if (hit) writeRaw(hit.fixture, hit.ch, PlaybackEngine._value(hit.ch, entry, { raw: hit.ch.default, fnIndex: -1 }, now).raw);
        });
    }

    /* Undo changed sequences, presets or effects behind the players' back. */
    refresh() {
        if (Programmer.blindCue) this._blindCueChanged(Programmer.blindCue.slot, null);
        new Set([...this.players.keys(), ...this._gone.keys()]).forEach(slot => this.cueChanged(slot, { restored: true }));
    }

    /* Fade per attribute group in ms, null when the cue fades everything the same. */
    static _groupFades(cue, seconds) {
        const own = Object.entries(cue.fades || {});
        return own.length ? new Map(own.flatMap(([key, v]) => SequencesCore.featureGroupsOf(key).map(g => [g, seconds(v)]))) : null;
    }

    /* Times that run over the lights: { order: Map ref → 0 … 1, time, fade as [first, last], known: Map key → [time, fade] }. */
    static _spread(cue, seconds) {
        const order = SequencesCore.lightOrder(cue);
        return order && { order, time: [seconds(cue.time), seconds(cue.timeTo ?? cue.time)], fade: [seconds(cue.fade), seconds(cue.fadeTo ?? cue.fade)], known: new Map() };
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
                const started = p.effectStarts.get(effect.id);
                if (started === undefined) p.effectStarts.set(effect.id, this.effectStart(effect.id) ?? now);
                else if (p.effects.has(effect.id)) p.effectStarts.set(effect.id, EffectEngine.keepPhase(started, p.effects.get(effect.id), effect, now));
                p.effects.set(effect.id, effect);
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
        this._gone.delete(slot);
        const from = old ? this._output(old, now) : new Map();
        const seconds = (v) => (instant ? 0 : (Number(v) || 0) * 1000);
        const fade = seconds(release ? Sequences.settingsOf(slot).offFade : cue.fade);
        const fades = release ? null : PlaybackEngine._groupFades(cue, seconds);
        const spread = release || instant ? null : PlaybackEngine._spread(cue, seconds);
        /* `time` + `fade` of the player are from the first light that starts to the last one that is there. */
        const time = release ? 0 : Math.min(...(spread ? spread.time : [seconds(cue.time)]));
        const longest = Math.max(...(fades ? fades.values() : []));
        const end = Math.max(...(spread ? spread.time.map((t, i) => t + Math.max(spread.fade[i], longest)) : [time + Math.max(fade, longest)]));
        const p = {
            slot,
            index,
            cueNo: cue ? cue.no : old.cueNo,
            held: false,
            from,
            to: new Map(),
            effectStarts: old ? old.effectStarts : new Map(),
            effects: old ? old.effects : new Map(),
            goAt: now,
            time,
            fade: end - time,
            baseFade: fade,
            fades,
            spread,
            delay: release ? 0 : seconds(cue.delay),
            order: ++this._order,
            paused: false,
            pausedAt: null,
            black: null,
            planned: false,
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
        const moving = Sequences.settingsOf(p.slot).realFade ? PlaybackEngine._realFade(p) : 0;
        p.nextAt = p.goAt + p.time + Math.max(p.fade, moving) + p.delay;
    }

    /* How long the slowest light needs for this change by its GDTF ("RealFade"), in ms. */
    static _realFade(p) {
        let longest = 0;
        p.to.forEach((entry, key) => {
            const hit = PlaybackEngine._channel(key);
            const fn = hit && hit.ch.functions[entry.fnIndex];
            if (!fn || !fn.realFade || entry.raw === undefined) return;
            const before = p.from.get(key)?.raw ?? hit.ch.default;
            const way = Math.abs(entry.raw - before) / Math.max(1, fn.dmxTo - fn.dmxFrom);
            const [time] = PlaybackEngine._timesOf(p, key, hit.fixture, hit.ch, entry.attribute);
            longest = Math.max(longest, time - p.time + fn.realFade * 1000 * Math.min(1, way));
        });
        return longest;
    }

    _progress(p, now, fade = p.fade, time = p.time) {
        const at = p.paused ? p.pausedAt : now;
        const elapsed = at - p.goAt - time;
        if (elapsed < 0) return -1;
        if (fade <= 0) return 1;
        return Math.min(1, elapsed / fade);
    }

    /* [time, fade] of one channel in ms. */
    static _timesOf(p, key, fixture, ch, attribute) {
        const known = p.spread && p.spread.known.get(key);
        if (known) return known;
        const own = p.fades ? p.fades.get(fixture.type.attributes[attribute]?.featureGroup) : undefined;
        if (!p.spread) return [p.time, own ?? p.baseFade];
        const { order, time, fade } = p.spread;
        const cell = fixture.cells.find(c => c.channels.includes(ch));
        const at = (cell && order.get(cell.ref)) ?? order.get(fixture.fid) ?? 0;
        const between = ([a, b]) => a + (b - a) * at;
        const times = [between(time), own ?? between(fade)];
        p.spread.known.set(key, times);
        return times;
    }

    /* Does this change jump? Wheels do, other functions and what the GDTF marks with Snap. */
    static _discrete(ch, a, b) {
        if (a.fnIndex !== b.fnIndex) return true;
        const fn = ch.functions[b.fnIndex];
        if (!fn) return false;
        return !!fn.wheel || /^(yes|on)$/i.test(ch.logicalChannels?.[fn.logicalIndex]?.snap || '');
    }

    static _sameEffect(a, b) {
        return !!(a.fx && b.fx && a.fx.effect.id === b.fx.effect.id && a.fx.index === b.fx.index && a.fx.start === b.fx.start);
    }

    /* The value of an entry right now: its effect evaluated on its own value, or on `rest` when it has none. */
    static _value(ch, entry, rest, now) {
        if (!entry.fx) return entry;
        const { effect, index, start } = entry.fx;
        const fn = ch.functions[entry.fnIndex];
        const target = PatchManager.getTarget(effect.fids[index]);
        const w = EffectCurve.valueAt(effect, index, EffectEngine.cyclesAt(effect, start, now));
        const raw = w === null || !target ? null : EffectEngine.rawFor(effect, w, target, { channel: ch, fn, attribute: entry.attribute }, () => entry.raw ?? rest.raw);
        return { raw: raw ?? entry.raw ?? rest.raw, attribute: entry.attribute, fnIndex: entry.fnIndex };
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
        if (t >= 1) return new Map([...p.to, ...PlaybackEngine._blackValues(p, now)]);
        const out = new Map();
        this._layer(now, { own: { player: p, values: out } });
        out.forEach((v, key) => {
            const a = p.from.get(key), b = p.to.get(key);
            if (a && b && PlaybackEngine._sameEffect(a, b)) out.set(key, b);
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
        const calm = (e) => (!e || !e.fx ? e : e.raw === undefined ? undefined : { raw: e.raw, attribute: e.attribute, fnIndex: e.fnIndex });
        const usedByOthers = (key, p) => list.some(o => o !== p && (o.to.has(key) || o.from.has(key)));

        list.forEach(p => {
            const master = this.masterOf(p.slot);
            for (const key of PlaybackEngine._keys(p, this._progress(p, now))) {
                const hit = PlaybackEngine._channel(key);
                if (!hit) continue;
                const { fixture, ch } = hit;
                let a = p.from.get(key), b = p.to.get(key);
                if (still) { a = calm(a); b = calm(b); }
                const [time, fade] = PlaybackEngine._timesOf(p, key, fixture, ch, (b || a)?.attribute);
                const t = this._progress(p, now, fade, time);
                const below = out.get(key);
                const isDimmer = (b || a)?.attribute === 'Dimmer';

                let rest = below || { raw: ch.default, fnIndex: -1 };
                if (isDimmer && list.length > 1 && usedByOthers(key, p)) {
                    const fn = ch.functions[(b || a).fnIndex];
                    rest = { raw: fn ? fn.dmxFrom : 0, fnIndex: -1 };
                }
                const v = PlaybackEngine._mix(ch, a, b, t, rest, now);
                if (!v) continue;
                if (own && own.player === p) own.values.set(key, t >= 1 && b ? b : t < 0 && a ? a : { raw: v.raw, attribute: v.attribute, fnIndex: v.fnIndex });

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
        if (!own) list.forEach(p => { if (p.black) this._applyBlack(p, out, now); });
        return out;
    }

    /* ---- Move in Black ---- */

    static get BLACK_MOVE_MS() { return 1000; }

    /* The dimmers that make a channel dark: the shared ones and those of its cell, as [shared, own]. */
    static _dimmersFor(fixture, ch) {
        const dimmers = fixture.channels.filter(c => c.attribute === 'Dimmer');
        const shared = dimmers.filter(c => fixture.sharedChannels.includes(c));
        const cell = fixture.cells.find(c => c.channels.includes(ch));
        return [shared, dimmers.filter(c => !shared.includes(c) && (!cell || cell.channels.includes(c)))];
    }

    /* Is the light of a channel off? `zero(dimmer)` tells it for one dimmer channel. */
    static _dark([shared, own], zero) {
        return shared.some(zero) || (own.length > 0 && own.every(zero));
    }

    /*
     * When a cue is done: what its dark lights take over from the next cue already,
     * as p.black = { moves: [{ key, ch, entry, dimmers }], at: Map key → { since, from } }.
     * Only lights that are on in the next cue, and never their dimmer or control
     * channels. After an edit the lights that moved already stay where they are.
     */
    _planBlack(p, now) {
        const old = p.black ? p.black.at : new Map();
        p.planned = true;
        p.black = { moves: [], at: new Map() };
        this._findMoves(p);
        p.black.moves.forEach(({ key, ch, entry }) => {
            const move = old.get(key);
            if (!move) return;
            const same = move.entry.raw === entry.raw && move.entry.fnIndex === entry.fnIndex;
            p.black.at.set(key, same ? move : { since: now, from: PlaybackEngine._blackValue(move, now), ch, entry });
        });
    }

    _findMoves(p) {
        const seq = Sequences.get(p.slot);
        if (p.releasing || p.held || p.flashed || !Sequences.settingsOf(p.slot).moveInBlack) return;
        const index = this._nextIndex(p, seq);
        if (index < 0) return;
        const next = Sequences.trackedState(p.slot, index);
        const plans = new Map();
        next.forEach((entry, key) => {
            const hit = PlaybackEngine._channel(key);
            if (!hit || entry.attribute === 'Dimmer') return;
            const { fixture, ch } = hit;
            if (fixture.type.attributes[entry.attribute]?.featureGroup === 'Control') return;
            const before = p.to.get(key);
            if (before && !before.fx && !entry.fx && before.raw === entry.raw && before.fnIndex === entry.fnIndex) return;
            const cell = fixture.cells.find(c => c.channels.includes(ch)) || fixture;
            if (!plans.has(cell)) {
                const dimmers = PlaybackEngine._dimmersFor(fixture, ch);
                const zeroNext = (c) => {
                    const e = next.get(`${fixture.fid}\t${c.key}`);
                    return e ? !e.fx && e.raw <= (c.functions[e.fnIndex]?.dmxFrom || 0) : c.default === 0;
                };
                plans.set(cell, PlaybackEngine._dark(dimmers, zeroNext) || !dimmers.flat().length ? null : dimmers.map(list => list.map(c => ({ key: `${fixture.fid}\t${c.key}`, ch: c }))));
            }
            const dimmers = plans.get(cell);
            /* An effect of the next cue only starts with it, its light waits at the value below it. */
            if (dimmers && entry.raw !== undefined) p.black.moves.push({ key, fixture, ch, dimmers, entry: { raw: entry.raw, attribute: entry.attribute, fnIndex: entry.fnIndex } });
        });
    }

    /* Nothing keeps this dimmer up: no sequence, no effect, not the programmer, no highlight and it is not parked. */
    _isZero({ key, ch }, moving) {
        const zero = (e) => !e || (!e.fx && e.raw !== undefined && e.raw <= (ch.functions[e.fnIndex]?.dmxFrom || 0));
        const fid = Number(key.slice(0, key.indexOf('\t')));
        const parked = Park.of(fid)?.[ch.key];
        if (parked) return zero(parked);
        if (moving.has(key) || (this.programmerFade(key) || 0) > 0) return false;
        if (!Programmer.blind) {
            if (Programmer.highlight && (Programmer.isSelected(fid) || Programmer.hasSelectedCells(fid))) return false;
            const own = Programmer._values.get(fid)?.get(ch.key);
            if (own) return zero(own);
        }
        let set = false;
        for (const p of this.players.values()) {
            const entries = [p.to.get(key), p.done ? null : p.from.get(key)].filter(Boolean);
            if (entries.length) set = true;
            if (!entries.every(zero)) return false;
        }
        return set || ch.default === 0;
    }

    /* Channels effects of the programmer move, they can light up any moment. */
    static _movedByProgrammer() {
        const running = Programmer.blind ? [] : Effects.list().filter(e => e.running && e.fids.length);
        return new Set(running.length ? SequencesCore.cueEffectChannels({ effects: running }).map(e => e.key) : []);
    }

    _applyBlack(p, out, now) {
        if (!p.black.moves.length || p.releasing) return;
        const moving = PlaybackEngine._movedByProgrammer();
        const dark = new Map();
        const isDark = (dimmers) => {
            if (!dark.has(dimmers)) dark.set(dimmers, PlaybackEngine._dark(dimmers, d => this._isZero(d, moving)));
            return dark.get(dimmers);
        };
        p.black.moves.forEach(({ key, fixture, ch, entry, dimmers }) => {
            const below = out.get(key);
            if ((below && below.slot !== p.slot) || !isDark(dimmers)) { p.black.at.delete(key); return; }
            if (!p.black.at.has(key)) p.black.at.set(key, { since: now, from: below || { raw: ch.default, fnIndex: entry.fnIndex }, ch, entry });
            const v = PlaybackEngine._blackValue(p.black.at.get(key), now);
            out.set(key, { fixture, ch, raw: v.raw, attribute: v.attribute, fnIndex: v.fnIndex, slot: p.slot });
        });
    }

    static _blackValue({ since, from, ch, entry }, now) {
        const t = Math.min(1, (now - since) / PlaybackEngine.BLACK_MOVE_MS);
        if (t >= 1 || PlaybackEngine._discrete(ch, from, entry)) return entry;
        return { ...entry, raw: Math.round(from.raw + (entry.raw - from.raw) * t) };
    }

    /* Where the lights are that moved in the dark, the next cue starts from there. */
    static _blackValues(p, now) {
        return p.black ? [...p.black.at].map(([key, move]) => [key, PlaybackEngine._blackValue(move, now)]) : [];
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

    /* What the running sequences set, without effects. In Blind with a cue it is what that cue sets. */
    snapshotValues(now = Date.now()) {
        const out = new Map();
        const add = ({ fixture, ch, raw, attribute, fnIndex, slot }, key) => {
            const fn = ch.functions[fnIndex] || fixture.decodeValue(ch, raw).fn;
            out.set(key, [fixture.fid, ch.key, attribute || (fn ? fn.attribute : null), fn ? fn.index : -1, raw, slot]);
        };
        const blind = this._blindPlayer();
        if (!blind) this._layer(now, { still: true }).forEach(add);
        else blind.to.forEach((entry, key) => {
            const hit = entry.raw === undefined ? null : PlaybackEngine._channel(key);
            if (hit) add({ ...hit, ...entry, slot: blind.slot }, key);
        });
        return out;
    }

    apply(writeRaw, now = Date.now()) {
        this.players.forEach(p => { if (p.done && !p.planned) this._planBlack(p, now); });
        this._layer(now).forEach(({ fixture, ch, raw }) => writeRaw(fixture, ch, raw));
        this.players.forEach(p => {
            if (p.done || this._progress(p, now) < 1) return;
            p.done = true;
            p.from = new Map();
            p.planned = false;
            this._notify();
        });
    }

    /* Is a cue playing effects? They need a new frame all the time. */
    hasEffects() {
        for (const e of this._blindPlayer()?.to.values() || []) if (e.fx) return true;
        for (const p of this.players.values()) {
            for (const e of p.to.values()) if (e.fx) return true;
            for (const e of p.from.values()) if (e.fx) return true;
        }
        return false;
    }

    hasRunning(now = Date.now()) {
        for (const p of this.players.values()) {
            if (p.paused) continue;
            if (!p.done || p.nextAt !== null || !p.planned) return true;
            for (const { since } of p.black.at.values()) if (now - since < PlaybackEngine.BLACK_MOVE_MS + 100) return true;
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
