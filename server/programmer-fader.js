/*
 * ProgrammerFader: the programmer layer of the output loop. With a programmer
 * time, values that are typed, recalled from a preset or cleared fade in or out.
 * Faders and encoders always follow the hand directly.
 *
 * The programmer wins against everything but parked channels, so it also tells
 * which channels it has: 1 = its own, less while it takes one or gives it back.
 */

const PlaybackEngine = require('./playback-engine.js');

class ProgrammerFader {
    constructor() {
        this._targets = new Map();
        this._shown = new Map();
        this._fades = new Map();
        /* How much of a channel the programmer has: 0 – 1. */
        this._parts = new Map();
        this._hidden = false;
    }

    get running() {
        return this._fades.size > 0;
    }

    /* What a channel still gets from the programmer while its value fades, undefined without a fade. */
    fading(id) {
        return this._fades.has(id) || (Masters.programmerTime > 0 && this._targets.has(id)) ? this._shown.get(id) : undefined;
    }

    reset() {
        this._targets.clear();
        this._shown.clear();
        this._fades.clear();
        this._parts.clear();
    }

    /*
     * `raws` holds what every channel does without the programmer: Map fixture → Map
     * channelKey → raw. `hidden` = Blind, the values leave the stage and come back
     * like cleared and recalled ones. Calls `claim(fixture, channel, part)` for every
     * channel the programmer has.
     */
    apply(raws, now, hidden = false, claim = () => { }) {
        const ms = Masters.programmerTime * 1000;
        const next = new Map();
        const turned = hidden !== this._hidden;
        this._hidden = hidden;
        if (!hidden) Programmer._values.forEach((map, fid) => {
            const fixture = PatchManager.getFixture(fid);
            if (fixture && raws.has(fixture)) map.forEach((e, key) => {
                const ch = fixture.getChannel(key);
                if (ch) next.set(`${fid}\t${key}`, { fixture, ch, raw: e.raw, fnIndex: e.fnIndex, live: !!e.live });
            });
        });

        const start = (id, place, before) => {
            if (ms <= 0 || (place.live && !turned)) { this._fades.delete(id); return; }
            const from = this._shown.get(id) ?? raws.get(place.fixture).get(place.ch.key);
            const under = place.fixture.decodeValue(place.ch, from).fn;
            const fnIndex = before ? before.fnIndex : under ? under.index : -1;
            this._fades.set(id, { fixture: place.fixture, ch: place.ch, from, fnIndex, part: this._parts.get(id) ?? 0, at: now, ms });
        };
        next.forEach((to, id) => {
            const before = this._targets.get(id);
            if (!before || before.raw !== to.raw || before.fnIndex !== to.fnIndex) start(id, to, before);
        });
        this._targets.forEach((before, id) => {
            if (!next.has(id) && raws.has(before.fixture)) start(id, { ...before, live: false }, before);
        });
        this._targets = next;

        const shown = new Map(), parts = new Map();
        const write = (id, { fixture, ch }, raw, part = 1) => {
            raws.get(fixture).set(ch.key, raw);
            shown.set(id, raw);
            parts.set(id, part);
            claim(fixture, ch, part);
        };
        next.forEach((to, id) => { if (!this._fades.has(id)) write(id, to, to.raw); });
        this._fades.forEach((fade, id) => {
            const values = raws.get(fade.fixture);
            const t = (now - fade.at) / fade.ms;
            if (!values || t >= 1) this._fades.delete(id);
            if (!values) return;
            const goal = next.get(id);
            const raw = goal ? goal.raw : values.get(fade.ch.key);
            const fn = goal ? goal.fnIndex : fade.fixture.decodeValue(fade.ch, raw).fn?.index ?? -1;
            if (t >= 1 || PlaybackEngine._discrete(fade.ch, { fnIndex: fade.fnIndex }, { fnIndex: fn })) {
                this._fades.delete(id);
                if (goal) write(id, fade, raw);
            } else {
                const at = Math.max(0, t);
                write(id, fade, Math.round(fade.from + (raw - fade.from) * at), fade.part + ((goal ? 1 : 0) - fade.part) * at);
            }
        });
        this._shown = shown;
        this._parts = parts;
    }
}

module.exports = ProgrammerFader;
