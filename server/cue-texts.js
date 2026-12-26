class CueTexts {
    constructor() {
        this._source = null;
        this._read = {};
        this._stale = true;
        Sequences.on((event, { slot = null } = {}) => { if (event === 'changed') this.forget(slot); });
    }

    forget(slot = null) {
        if (slot === null) this._stale = true;
        else if (this._stale !== true) (this._stale = this._stale || new Set()).add(String(slot));
    }

    read() {
        const all = Sequences.all();
        if (all !== this._source) this._stale = true;
        if (!this._stale) return this._read;

        const before = this._read;
        const next = this._stale === true ? {} : { ...before };
        (this._stale === true ? Object.keys(all) : [...this._stale]).forEach(slot => {
            if (all[slot]) next[slot] = CueTexts._entry(all[slot], before[slot]);
            else delete next[slot];
        });
        this._source = all;
        this._stale = null;
        if (CueTexts.changedSlots(before, next).length) this._read = next;
        return this._read;
    }

    static _entry({ cues, ...head }, before = null) {
        const old = new Map(before ? before.cues : []);
        const keep = (text, last) => (text === last ? last : text);
        const entry = {
            head: keep(JSON.stringify(head), before?.head),
            cues: (cues || []).map(cue => [cue.no, keep(JSON.stringify(cue), old.get(cue.no))])
        };
        const same = before && entry.head === before.head && entry.cues.length === before.cues.length
            && entry.cues.every(([no, text], i) => no === before.cues[i][0] && text === before.cues[i][1]);
        return same ? before : entry;
    }

    static changedSlots(before, after) {
        if (before === after) return [];
        return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(slot => before[slot] !== after[slot]);
    }

    static changes(before, after) {
        const slots = CueTexts.changedSlots(before, after);
        if (!slots.length) return null;
        return Object.fromEntries(slots.map(slot => {
            const [a, b] = [before[slot], after[slot]];
            if (!b) return [slot, null];
            const known = new Map(a ? a.cues : []);
            const change = { cues: b.cues.map(([no, text]) => (typeof no === 'number' && known.get(no) === text ? no : JSON.parse(text))) };
            if (!a || a.head !== b.head) change.head = JSON.parse(b.head);
            return [slot, change];
        }));
    }

    static pairs(before, after) {
        const slots = CueTexts.changedSlots(before, after);
        return slots.length ? Object.fromEntries(slots.map(slot => [slot, [before[slot], after[slot]]])) : null;
    }

    static size([a, b]) {
        const texts = (entry) => new Set(entry ? [entry.head, ...entry.cues.map(([, text]) => text)] : []);
        const [ta, tb] = [texts(a), texts(b)];
        const only = (from, other) => [...from].reduce((n, text) => n + (other.has(text) ? 0 : text.length), 0);
        return only(ta, tb) + only(tb, ta);
    }

    static moved(pairs, side) {
        return new Map(Object.entries(pairs || {}).filter(([, pair]) => pair[0] && pair[1]).map(([slot, pair]) => {
            const [from, to] = [pair[1 - side].cues, pair[side].cues];
            const [before, after] = [new Map(from), new Map(to)];
            const bare = ([no, text]) => {
                const cue = JSON.parse(text);
                return JSON.stringify({ ...cue, no: 0, name: cue.name === `Cue ${no}` ? '' : cue.name });
            };
            const places = new Map(to.filter(([no, text]) => before.get(no) !== text).reverse().map(cue => [bare(cue), cue[0]]));
            return [Number(slot), new Map(from.filter(([no, text]) => after.get(no) !== text).map(cue => [cue[0], places.get(bare(cue))]).filter(([no, place]) => place !== undefined && place !== no))];
        }));
    }

    static restore(pairs, side) {
        const all = Sequences.all();
        Object.entries(pairs).forEach(([slot, pair]) => {
            const entry = pair[side];
            if (entry) all[slot] = { ...JSON.parse(entry.head), cues: entry.cues.map(([, text]) => JSON.parse(text)) };
            else delete all[slot];
        });
        Sequences.notify();
    }
}

module.exports = CueTexts;
