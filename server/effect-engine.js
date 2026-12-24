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
        const running = new Set();
        effects.forEach(e => {
            if (!e.running) return;
            running.add(e.id);
            if (!this._startedAt.has(e.id)) this._startedAt.set(e.id, now);
        });
        [...this._startedAt.keys()].forEach(id => { if (!running.has(id)) this._startedAt.delete(id); });
        this.effects = effects;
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
            bpm: num(e.bpm, 60, 0, 6000),
            rate: num(e.rate, 1, 0, 64),
            phase: num(e.phase, 0),
            spread: num(e.spread, 1, 0, 1),
            duty: num(e.duty, 0.5, 0, 1),
            wings: Math.round(num(e.wings, 1, 1, 64)),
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
        return (now - started) * effect.bpm * effect.rate / 60000;
    }

    valueFor(effect, index, now) {
        return EffectCurve.valueAt(effect, index, this.cyclesFor(effect, now));
    }

    apply(getTarget, readRaw, writeRaw, now = Date.now()) {
        const FixturePatch = globalThis.FixturePatch;
        this.effects.forEach(effect => {
            if (!effect.running) return;
            effect.fids.forEach((fid, index) => {
                const fixture = getTarget(fid);
                if (!fixture) return;
                const w = this.valueFor(effect, index, now);
                const read = (ch) => readRaw(fixture, ch);

                fixture.getChannelsForAttribute(effect.attribute).forEach(channel => {
                    const fn = fixture.pickFunction(channel, effect.attribute, read);
                    if (!fn || fn.attribute !== effect.attribute) return;

                    let norm;
                    if (effect.mode === 'relative') {
                        const raw = read(channel);
                        const base = (raw >= fn.dmxFrom && raw <= fn.dmxTo) ? FixturePatch.rawToNorm(fn, raw) : 0;
                        norm = base + (w - 0.5) * effect.size;
                    } else {
                        norm = effect.low + (effect.high - effect.low) * w;
                    }
                    writeRaw(fixture, channel, FixturePatch.normToRaw(fn, norm));
                });
            });
        });
    }
}

module.exports = EffectEngine;
