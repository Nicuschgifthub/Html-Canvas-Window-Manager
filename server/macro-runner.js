const Clock = require('./clock.js');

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

    start(fids, name, now = Clock.now()) {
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

    clean() {
        this._runs.forEach((run, fid) => { if (!PatchManager.getFixture(fid)) this._runs.delete(fid); });
    }

    stop(fids) {
        FixturePatch.fidsOf(fids).forEach(fid => this._runs.delete(fid));
    }

    static _channels(fixture, name) {
        return fixture.channels.filter(ch => ch.name === name || (ch.templateGeometry && `${ch.templateGeometry}_${ch.attribute}` === name));
    }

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
