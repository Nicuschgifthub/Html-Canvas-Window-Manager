/*
 * EffectEngine: effect layer of the server output loop. Evaluates running
 * effects per fixture (or cell of a fixture) every frame.
 */

const EffectCurve = require('../public/programmer/effect-curve.js');

class EffectEngine {
    static get WAVES() {
        return EffectCurve.WAVES;
    }

    constructor() {
        this.effects = [];
        this._startedAt = new Map();
    }

    setEffects(list, now = Date.now()) {
        const effects = Array.isArray(list) ? list.map(EffectEngine.normalise) : [];
        const before = new Map(this.effects.map(e => [e.id, e]));
        const running = new Set();
        effects.forEach(e => {
            if (!e.running) return;
            running.add(e.id);
            const started = this._startedAt.get(e.id);
            if (started === undefined) this._startedAt.set(e.id, now);
            else if (before.has(e.id)) this._startedAt.set(e.id, EffectEngine.keepPhase(started, before.get(e.id), e, now));
        });
        [...this._startedAt.keys()].forEach(id => { if (!running.has(id)) this._startedAt.delete(id); });
        this.effects = effects;
    }

    /* Cycles per minute. Never 0, so an effect that is stopped by its speed keeps its place. */
    static speedOf(effect) {
        return Math.max(0.0001, effect.bpm * effect.rate);
    }

    static cyclesAt(effect, started, now) {
        return (now - started) * EffectEngine.speedOf(effect) / 60000;
    }

    /* The start time that lets an effect go on from where it is when its speed changes. */
    static keepPhase(started, before, after, now) {
        const [old, next] = [EffectEngine.speedOf(before), EffectEngine.speedOf(after)];
        return old === next ? started : now - (now - started) * old / next;
    }

    static normalise(e) {
        const num = (v, d, min = -Infinity, max = Infinity) => {
            const n = Number(v);
            return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
        };
        return {
            id: String(e.id),
            name: String(e.name || ''),
            attribute: String(e.attribute || 'Dimmer'),
            fids: Array.isArray(e.fids) ? e.fids.map(globalThis.FixturePatch.cleanRef).filter(ref => ref !== null) : [],
            slots: Array.isArray(e.slots) && Array.isArray(e.fids) && e.slots.length === e.fids.length
                ? e.slots.map(v => Math.max(0, Math.round(Number(v) || 0))) : null,
            wave: EffectCurve.WAVES.includes(e.wave) ? e.wave : 'sine',
            points: e.wave === 'custom' ? EffectCurve.normalisePoints(e.points) : null,
            mode: e.mode === 'relative' ? 'relative' : 'absolute',
            low: num(e.low, 0, 0, 1),
            high: num(e.high, 1, 0, 1),
            size: num(e.size, 0.2, 0, 1),
            lightPoints: globalThis.EffectsStore.lightPoints(e),
            bpm: num(globalThis.SpeedGroups.of(e), 60, 0, 6000),
            rate: num(e.rate, 1, 0, 64),
            phase: num(e.phase, 0),
            spread: num(e.spread, 1, 0, 1),
            duty: num(e.duty, 0.5, 0, 1),
            wings: Math.round(num(e.wings, 1, 1, 64)),
            blocks: Math.round(num(e.blocks, 1, 1, 512)),
            groups: Math.round(num(e.groups, 0, 0, 512)),
            running: !!e.running
        };
    }

    /* When a running effect was started, undefined when it is not running. */
    startOf(id) {
        return this._startedAt.get(id);
    }

    hasRunning() {
        return this.effects.some(e => e.running && e.fids.length);
    }

    runningCount() {
        return this.effects.filter(e => e.running).length;
    }

    static order(index, count, wings = 1) {
        return EffectCurve.order(index, count, wings);
    }

    cyclesFor(effect, now = Date.now()) {
        const started = this._startedAt.get(effect.id) ?? now;
        return EffectEngine.cyclesAt(effect, started, now);
    }

    valueFor(effect, index, now) {
        return EffectCurve.valueAt(effect, index, this.cyclesFor(effect, now));
    }

    /* What an effect at level `w` sets a channel to. `base()` is the value a relative effect moves around. */
    static rawFor(effect, w, fixture, { channel, fn, attribute }, base) {
        const FixturePatch = globalThis.FixturePatch;
        const between = effect.low + (effect.high - effect.low) * w;
        if (effect.attribute === globalThis.EffectsStore.RAINBOW) return globalThis.EffectsStore.rainbowRaw(fixture, { channel, fn, attribute }, between);
        if (effect.mode !== 'relative') return FixturePatch.normToRaw(fn, between);
        return FixturePatch.normToRaw(fn, globalThis.FixtureProgrammer.normIn(fn, base()) + (w - 0.5) * effect.size);
    }

    apply(getTarget, readRaw, writeRaw, now = Date.now()) {
        this.effects.forEach(effect => {
            if (!effect.running) return;
            effect.fids.forEach((fid, index) => {
                const fixture = getTarget(fid);
                if (!fixture) return;
                const w = this.valueFor(effect, index, now);
                if (w === null) return;
                const read = (ch) => readRaw(fixture, ch);
                globalThis.EffectsStore.channelsOf(fixture, effect.attribute, read).forEach(({ channel, fn, attribute }) => {
                    const raw = EffectEngine.rawFor(effect, w, fixture, { channel, fn, attribute }, () => read(channel));
                    if (raw !== null) writeRaw(fixture, channel, raw);
                });
            });
        });
    }
}

module.exports = EffectEngine;
