/**
 * SequencesCore (global `Sequences`) — cue lists.
 *
 * Runs on the console server, which owns the sequences and plays them back
 * (server/playback-engine.js). Every webpage has a copy for drawing the editor,
 * the cue view and the Sequences pool; there the changing methods are
 * forwarded to the server (REMOTE_API) and playback is sent as command lines
 * ("Seq 1 Go"). The webpage never computes output.
 *
 * Show file: memory.sequences[slot] (slot = the sequence's place in the Sequences pool)
 *
 *   {
 *     name,
 *     settings: { tracking: true, wrap: true, offFade: 2 },
 *     timing: 2,                                 cue timing format (older shows are converted, see _migrate)
 *     cues: [{                                   sorted by `no`
 *       no: 1, name: 'Intro',
 *       trig: 'go' | 'follow',                   go = waits for Go, follow = starts when the
 *                                                previous cue's Delay is over
 *       time: 0,                                 seconds before the fade starts (after Go / follow)
 *       fade: 2,                                 fade in
 *       delay: 0,                                seconds after the fade before the next cue
 *                                                starts — only used when the next cue is Follow
 *       values: [{ fid, channelKey, attribute, fnIndex, raw }],              hard values
 *       links:  [{ pool, slot, fid, values: [{ channelKey, attribute, fnIndex, raw }] }]
 *     }]
 *   }
 *
 * Preset links: programmer values recalled from a preset keep it as `src`
 * (Programmer.applyEntries). STORE turns those into links. Playback reads the
 * preset live (Pools.resolveValues), so changing the preset changes every cue
 * using it. The stored values are the fallback when the preset is gone or does
 * not cover that channel any more. Hard values of a cue win over its links.
 *
 * Tracking (default on, MA style): a cue only stores what changed; the state of
 * cue N is cues 1..N laid over each other. Off: a cue outputs only its own values.
 *
 * Workflow:
 *   STORE + tap a Sequences pool slot   → appends a cue (creates the sequence)
 *   "Store Seq 1 Cue 3"                 → stores into cue 3 — asks Merge / Overwrite if it exists
 *   MAKE + tap a Sequences pool slot    → opens the sequence editor on the remote
 *   tap a Sequences pool slot           → Go
 */
class SequencesCore {
    constructor() {
        this.runtime = {};           // slot → playback state (webpage copy of the server's PlaybackEngine)
        this._output = new Map();    // fid → Map(channelKey → { attribute, fnIndex, raw, slot }) — webpage copy of the sequence layer
        this.uiRequest = null;       // (request) → ask the remote that triggered the action (server sets it)
        this._listeners = [];
    }

    static get DEFAULT_SETTINGS() {
        return { tracking: true, wrap: true, offFade: 2 };
    }

    static get TRIGGERS() {
        return [
            { key: 'go', label: 'Go' },
            { key: 'follow', label: 'Follow' }
        ];
    }

    /** A cue runs: Time → Fade → Delay (→ next cue if it is Follow). */
    static get CUE_FIELDS() {
        return ['no', 'name', 'trig', 'time', 'fade', 'delay'];
    }

    static get TIMING_VERSION() { return 2; }

    /**
     * Older cue timing (delay = before the fade, the NEXT cue's trigTime = wait,
     * trig 'time' = after the previous cue started) → Time / Fade / Delay of the cue itself.
     */
    static _migrate(seq) {
        if (!seq || seq.timing === SequencesCore.TIMING_VERSION || !Array.isArray(seq.cues)) return;
        const cues = seq.cues;
        cues.forEach(c => { c.time = Number(c.delay) || 0; });
        cues.forEach((c, i) => {
            const next = cues[i + 1];
            const wait = next ? Number(next.trigTime) || 0 : 0;
            if (next && next.trig === 'time') c.delay = Math.max(0, wait - c.time - (Number(c.fade) || 0));
            else if (next && next.trig === 'follow') c.delay = wait;
            else c.delay = 0;
        });
        cues.forEach(c => {
            if (c.trig !== 'go' && c.trig !== 'follow') c.trig = c.trig === 'time' ? 'follow' : 'go';
            delete c.trigTime;
        });
        seq.timing = SequencesCore.TIMING_VERSION;
    }

    // ── storage ──────────────────────────────────────────────────────────

    _all() {
        const show = FGMShowHandler.getShowFile();
        show.memory = show.memory || {};
        if (!show.memory.sequences || typeof show.memory.sequences !== 'object') show.memory.sequences = {};
        Object.values(show.memory.sequences).forEach(seq => SequencesCore._migrate(seq));
        return show.memory.sequences;
    }

    /** [{ slot, sequence }] sorted by slot. */
    list() {
        return Object.keys(this._all())
            .map(Number).filter(Number.isFinite).sort((a, b) => a - b)
            .map(slot => ({ slot, sequence: this._all()[String(slot)] }));
    }

    get(slot) {
        return this._all()[String(slot)] || null;
    }

    highestSlot() {
        return Object.keys(this._all()).reduce((n, k) => Math.max(n, Number(k) || 0), 0);
    }

    settingsOf(slot) {
        const seq = this.get(slot);
        return { ...SequencesCore.DEFAULT_SETTINGS, ...(seq && seq.settings ? seq.settings : {}) };
    }

    // ── sequences ────────────────────────────────────────────────────────

    create(slot, name = null) {
        slot = Number(slot);
        if (!Number.isInteger(slot) || slot < 1) throw new Error('Invalid sequence slot');
        const all = this._all();
        if (!all[String(slot)]) {
            all[String(slot)] = { name: String(name || `Sequence ${slot}`), settings: { ...SequencesCore.DEFAULT_SETTINGS }, timing: SequencesCore.TIMING_VERSION, cues: [] };
            this._changed();
        }
        return all[String(slot)];
    }

    remove(slot) {
        if (typeof Playback !== 'undefined') Playback.release(slot);
        delete this._all()[String(slot)];
        this._changed();
        return true;
    }

    /** Move a sequence to another pool slot; a used target swaps places. Not while either one plays. */
    move(from, to) {
        const all = this._all();
        const a = all[String(from)], b = all[String(to)];
        if (!a) return false;
        all[String(to)] = a;
        if (b) all[String(from)] = b; else delete all[String(from)];
        this._changed();
        return true;
    }

    /** A preset of `pool` moved: swap(oldSlot) → newSlot for every cue link to it. */
    relinkPreset(pool, swap) {
        let changed = false;
        Object.values(this._all()).forEach(seq => (seq.cues || []).forEach(cue => (cue.links || []).forEach(l => {
            if (l.pool !== pool) return;
            const next = swap(l.slot);
            if (next !== l.slot) { l.slot = next; changed = true; }
        })));
        if (changed) this._changed();
    }

    /** changes: { name?, settings? } */
    update(slot, changes = {}) {
        const seq = this.get(slot);
        if (!seq) throw new Error(`Sequence ${slot} does not exist`);
        if (changes.name !== undefined) {
            const name = String(changes.name).trim();
            if (name) seq.name = name;
        }
        if (changes.settings && typeof changes.settings === 'object') {
            seq.settings = { ...SequencesCore.DEFAULT_SETTINGS, ...(seq.settings || {}), ...changes.settings };
        }
        this._changed();
        // tracking / wrap change what a running sequence outputs and what comes next
        if (changes.settings && typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return seq;
    }

    // ── cues ─────────────────────────────────────────────────────────────

    getCue(slot, no) {
        const seq = this.get(slot);
        return seq ? seq.cues.find(c => c.no === Number(no)) || null : null;
    }

    cueIndex(slot, no) {
        const seq = this.get(slot);
        return seq ? seq.cues.findIndex(c => c.no === Number(no)) : -1;
    }

    nextCueNo(slot) {
        const seq = this.get(slot);
        if (!seq || !seq.cues.length) return 1;
        return Math.floor(seq.cues[seq.cues.length - 1].no) + 1;
    }

    static cleanNo(no) {
        const n = Math.round(Number(no) * 1000) / 1000;
        return Number.isFinite(n) && n > 0 ? n : null;
    }

    _sort(seq) {
        seq.cues.sort((a, b) => a.no - b.no);
    }

    /**
     * Store the programmer into a cue (server).
     * no = null → a new cue after the last one.
     * mode: 'ask' (cue exists → the remote asks Merge / Overwrite) | 'merge' | 'overwrite'
     * Returns the cue number, 'ask' or false.
     */
    storeCue(slot, no = null, mode = 'ask') {
        slot = Number(slot);
        const entries = Programmer.getEntries();
        if (!entries.length) return this._fail('Store cue: the programmer is empty');

        const seq = this.get(slot) || this.create(slot);
        const cueNo = no === null || no === undefined ? this.nextCueNo(slot) : SequencesCore.cleanNo(no);
        if (!cueNo) return this._fail(`Store cue: "${no}" is not a cue number`);
        const existing = this.getCue(slot, cueNo);

        if (existing && mode === 'ask') {
            this._ask({ action: 'storeCue', slot, no: cueNo, cueName: existing.name, seqName: seq.name });
            return 'ask';
        }

        const content = this._contentFromEntries(entries);
        if (existing && mode === 'merge') {
            const map = this._channelMap(existing);
            this._channelMap(content).forEach((v, k) => map.set(k, v));
            Object.assign(existing, this._fromChannelMap(map));
        } else if (existing) {
            Object.assign(existing, content);
        } else {
            seq.cues.push({ no: cueNo, name: `Cue ${cueNo}`, trig: 'go', time: 0, fade: 0, delay: 0, ...content });
            this._sort(seq);
        }
        this._changed();
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return cueNo;
    }

    /** changes: any of no, name, trig, time, fade, delay */
    updateCue(slot, no, changes = {}) {
        const seq = this.get(slot);
        const cue = this.getCue(slot, no);
        if (!seq || !cue) throw new Error(`Cue ${no} does not exist`);

        if (changes.no !== undefined) {
            const n = SequencesCore.cleanNo(changes.no);
            if (!n) throw new Error('Invalid cue number');
            if (n !== cue.no && this.getCue(slot, n)) throw new Error(`Cue ${n} already exists`);
            cue.no = n;
            this._sort(seq);
        }
        if (changes.name !== undefined) {
            const name = String(changes.name).trim();
            if (name) cue.name = name;
        }
        const seconds = (v) => Math.max(0, Math.min(3600, Number(v) || 0));
        if (changes.fade !== undefined) cue.fade = seconds(changes.fade);
        if (changes.time !== undefined) cue.time = seconds(changes.time);
        if (changes.delay !== undefined) cue.delay = seconds(changes.delay);
        if (changes.trig !== undefined && SequencesCore.TRIGGERS.some(t => t.key === changes.trig)) cue.trig = changes.trig;

        this._changed();
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return cue;
    }

    removeCue(slot, no) {
        const seq = this.get(slot);
        if (!seq) return false;
        const before = seq.cues.length;
        seq.cues = seq.cues.filter(c => c.no !== Number(no));
        if (seq.cues.length === before) return false;
        this._changed();
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return true;
    }

    /** Take a preset (pool + slot) out of a cue — every fixture linked to it. */
    removeLink(slot, no, pool, presetSlot) {
        const cue = this.getCue(slot, no);
        if (!cue) return false;
        cue.links = (cue.links || []).filter(l => !(l.pool === pool && l.slot === Number(presetSlot)));
        this._changed();
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return true;
    }

    /** Take the hard values of one fixture (optionally only one attribute) out of a cue. */
    removeValues(slot, no, fid, attribute = null) {
        const cue = this.getCue(slot, no);
        if (!cue) return false;
        cue.values = (cue.values || []).filter(v => !(v.fid === Number(fid) && (!attribute || v.attribute === attribute)));
        this._changed();
        if (typeof Playback !== 'undefined') Playback.cueChanged(slot);
        return true;
    }

    renameFid(oldFid, newFid) {
        Object.values(this._all()).forEach(seq => (seq.cues || []).forEach(cue => {
            (cue.values || []).forEach(v => { if (v.fid === oldFid) v.fid = newFid; });
            (cue.links || []).forEach(l => { if (l.fid === oldFid) l.fid = newFid; });
        }));
    }

    // ── cue content ──────────────────────────────────────────────────────

    /** Programmer entries → { values, links } (values recalled from a still existing preset become links). */
    _contentFromEntries(entries) {
        const values = [];
        const links = new Map(); // "pool|slot|fid" → link
        entries.forEach(e => {
            const v = { channelKey: e.channelKey, attribute: e.attribute, fnIndex: e.fnIndex, raw: e.raw };
            const src = e.src;
            const preset = src && typeof Pools !== 'undefined' ? Pools.getSlot(src.pool, src.slot) : null;
            if (preset && preset.values) {
                const key = `${src.pool}|${src.slot}|${e.fid}`;
                if (!links.has(key)) links.set(key, { pool: src.pool, slot: src.slot, fid: e.fid, values: [] });
                links.get(key).values.push(v);
            } else {
                values.push({ fid: e.fid, ...v });
            }
        });
        return { values, links: [...links.values()] };
    }

    /** Cue content per channel: "fid\tkey" → { kind: 'value' | 'link', … } */
    _channelMap(cue) {
        const map = new Map();
        (cue.links || []).forEach(l => l.values.forEach(v => {
            map.set(`${l.fid}\t${v.channelKey}`, { kind: 'link', pool: l.pool, slot: l.slot, fid: l.fid, ...v });
        }));
        (cue.values || []).forEach(v => map.set(`${v.fid}\t${v.channelKey}`, { kind: 'value', ...v }));
        return map;
    }

    _fromChannelMap(map) {
        const values = [];
        const links = new Map();
        map.forEach(e => {
            const v = { channelKey: e.channelKey, attribute: e.attribute, fnIndex: e.fnIndex, raw: e.raw };
            if (e.kind === 'link') {
                const key = `${e.pool}|${e.slot}|${e.fid}`;
                if (!links.has(key)) links.set(key, { pool: e.pool, slot: e.slot, fid: e.fid, values: [] });
                links.get(key).values.push(v);
            } else {
                values.push({ fid: e.fid, ...v });
            }
        });
        return { values, links: [...links.values()] };
    }

    /**
     * What a cue outputs on its own: "fid\tkey" → { fid, channelKey, attribute, fnIndex, raw, link }
     * link = { pool, slot, live } for linked channels (live = taken from the preset right now,
     * false = preset gone / channel not in it → stored fallback value).
     */
    resolveCue(cue) {
        const out = new Map();
        (cue.links || []).forEach(l => {
            const preset = typeof Pools !== 'undefined' ? Pools.getSlot(l.pool, l.slot) : null;
            const live = preset && preset.values ? Pools.resolveValues(preset, [l.fid]) : [];
            l.values.forEach(v => {
                const hit = live.find(x => x.channelKey === v.channelKey);
                const src = hit || v;
                out.set(`${l.fid}\t${v.channelKey}`, {
                    fid: l.fid, channelKey: v.channelKey, attribute: src.attribute, fnIndex: src.fnIndex, raw: src.raw,
                    link: { pool: l.pool, slot: l.slot, live: !!hit }
                });
            });
        });
        (cue.values || []).forEach(v => out.set(`${v.fid}\t${v.channelKey}`, { ...v, link: null }));
        return out;
    }

    /**
     * Output state of a cue with tracking: "fid\tkey" → { …resolveCue entry, cueNo }.
     * cueNo tells where a value comes from (< the cue's own number = tracked).
     */
    trackedState(slot, index) {
        const seq = this.get(slot);
        const out = new Map();
        if (!seq || index < 0 || index >= seq.cues.length) return out;
        const from = this.settingsOf(slot).tracking ? 0 : index;
        for (let i = from; i <= index; i++) {
            const cue = seq.cues[i];
            this.resolveCue(cue).forEach((v, k) => out.set(k, { ...v, cueNo: cue.no }));
        }
        return out;
    }

    // ── playback state (server: PlaybackEngine, webpage: copy) ───────────

    /** { index, cueNo, nextNo, progress, fading, paused, releasing } or null */
    playbackOf(slot) {
        if (typeof Playback !== 'undefined') return Playback.runtimeJSON()[String(slot)] || null;
        return this.runtime[String(slot)] || null;
    }

    isRunning(slot) {
        const p = this.playbackOf(slot);
        return !!p && !p.releasing;
    }

    runtimeJSON() {
        return typeof Playback !== 'undefined' ? Playback.runtimeJSON() : {};
    }

    /** Webpage copy: take the server's playback state. */
    hydrateRuntime(rt = {}) {
        this.runtime = rt || {};
        this._emit('runtime', {});
    }

    // ── sequence output (fixture sheet) ──────────────────────────────────

    /** Webpage copy: { full?, set: [[fid, key, attribute, fnIndex, raw, slot]], del: [[fid, key]] } */
    hydrateValues({ full = false, set = [], del = [] } = {}) {
        if (full) this._output.clear();
        del.forEach(([fid, key]) => {
            const m = this._output.get(fid);
            if (!m) return;
            m.delete(key);
            if (!m.size) this._output.delete(fid);
        });
        set.forEach(([fid, key, attribute, fnIndex, raw, slot]) => {
            let m = this._output.get(fid);
            if (!m) { m = new Map(); this._output.set(fid, m); }
            m.set(key, { attribute, fnIndex, raw, slot });
        });
        this._emit('values', {});
    }

    /** What a sequence outputs on this channel ({ raw, slot, … }) or null. Server: computed live. */
    outputOf(fid, channelKey) {
        if (typeof Playback !== 'undefined') {
            const v = Playback.snapshotValues().get(`${fid}\t${channelKey}`);
            return v ? { attribute: v[2], fnIndex: v[3], raw: v[4], slot: v[5] } : null;
        }
        return this._output.get(Number(fid))?.get(channelKey) || null;
    }

    /** Does any sequence output something on this fixture? */
    hasOutput(fid) {
        return (this._output.get(Number(fid))?.size || 0) > 0;
    }

    /** Value of a channel before effects: programmer → sequences → default. */
    resolveRaw(fixture, channel) {
        if (Programmer.isChannelProgrammed(fixture.fid, channel.key)) return Programmer.resolveRaw(fixture, channel);
        const v = this.outputOf(fixture.fid, channel.key);
        return v ? v.raw : channel.default;
    }

    // ── messages / remote dialogs ────────────────────────────────────────

    _fail(message) {
        if (typeof Pools !== 'undefined') Pools.fail(message);
        else console.warn(`Sequences: ${message}`);
        return false;
    }

    _ask(request) {
        if (typeof this.uiRequest === 'function') this.uiRequest(request);
    }

    // ── events ───────────────────────────────────────────────────────────

    _changed() {
        this._emit('changed', {});
    }

    /** Webpage: the server sent new sequences. */
    notify() {
        this._emit('changed', { reason: 'server' });
    }

    on(callback) {
        this._listeners.push(callback);
        return () => { this._listeners = this._listeners.filter(l => l !== callback); };
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('Sequences listener error:', e); }
        });
    }
}

const Sequences = new SequencesCore();
globalThis.Sequences = Sequences;
globalThis.SequencesCore = SequencesCore;
if (typeof module !== 'undefined') module.exports = Sequences;
