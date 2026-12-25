/*
 * CueTexts: every sequence and cue as text, kept until the cues change. With it
 * the console server knows without going through all cues that nothing changed,
 * the screens get only the cues that are different and Undo keeps only those.
 *
 * read() gives { slot: { head, cues: [[no, text]] } }, head = the sequence without
 * its cues. What did not change is the same object as the time before.
 */

class CueTexts {
    constructor() {
        this._source = null;
        this._read = {};
        this._stale = true;
        Sequences.on((event, { slot = null } = {}) => { if (event === 'changed') this.forget(slot); });
    }

    /* The sequence is read again the next time, without a slot all of them. */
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

    /*
     * What a screen needs to follow (see Sequences.hydrateCues): null = the sequence
     * is gone, a number in `cues` = that cue as the screen has it already.
     */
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

    /* For Undo: slot → [before, after] of the sequences that changed, null when none did. */
    static pairs(before, after) {
        const slots = CueTexts.changedSlots(before, after);
        return slots.length ? Object.fromEntries(slots.map(slot => [slot, [before[slot], after[slot]]])) : null;
    }

    /* Letters that are only in one of the two, the others are kept anyway. */
    static size([a, b]) {
        const texts = (entry) => new Set(entry ? [entry.head, ...entry.cues.map(([, text]) => text)] : []);
        const [ta, tb] = [texts(a), texts(b)];
        const only = (from, other) => [...from].reduce((n, text) => n + (other.has(text) ? 0 : text.length), 0);
        return only(ta, tb) + only(tb, ta);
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
