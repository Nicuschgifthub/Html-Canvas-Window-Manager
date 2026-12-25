/*
 * MacroRunner: the macros a fixture type brings along (GDTF FTMacros, e.g.
 * "Lamp on"). A macro holds a few channels at fixed values for the time of each
 * step, over everything else but parked channels, and lets go of them afterwards.
 */

class MacroRunner {
    constructor() {
        this._runs = new Map();
    }

    get running() {
        return this._runs.size > 0;
    }

    reset() {
        this._runs.clear();
    }

    /* Starts the macro on every light that has it. Returns how many do. */
    start(fids, name, now = Date.now()) {
        const wanted = String(name).trim().toLowerCase();
        let count = 0;
        FixturePatch.fidsOf(fids).forEach(fid => {
            const fixture = PatchManager.getFixture(fid);
            const macro = fixture?.macros.find(m => m.name.toLowerCase() === wanted);
            if (!macro) return;
            let end = now;
            const steps = macro.steps.map(step => ({
                until: end += step.duration * 1000,
                values: step.values.flatMap(v => MacroRunner._channels(fixture, v.channel).map(ch => [ch.key, GDTFParser.parseDMXValue(v.value, ch.bytes)]))
                    .filter(([, raw]) => raw !== null)
            }));
            this._runs.set(fid, { steps });
            count++;
        });
        return count;
    }

    stop(fids) {
        FixturePatch.fidsOf(fids).forEach(fid => this._runs.delete(fid));
    }

    /* A macro names the channel as Geometry_Attribute, with repeated heads that means all of them. */
    static _channels(fixture, name) {
        return fixture.channels.filter(ch => ch.name === name || (ch.templateGeometry && `${ch.templateGeometry}_${ch.attribute}` === name));
    }

    /* Calls `claim(channel)` for the channels it holds. */
    apply(fixture, values, now, held = null, claim = () => { }) {
        const run = this._runs.get(fixture.fid);
        if (!run) return;
        const step = run.steps.find(s => now < s.until);
        if (!step) { this._runs.delete(fixture.fid); return; }
        step.values.forEach(([key, raw]) => {
            if (!values.has(key) || (held && held[key])) return;
            values.set(key, raw);
            claim({ key });
        });
    }
}

module.exports = MacroRunner;
