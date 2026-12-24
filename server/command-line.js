/*
 * CommandLine: the commands somebody types, e.g.
 *
 *   101 Thru 110 At 50          Fixture 101 + 105 - 103      101.1 Thru 101.8 Full
 *   Group 3 At Full             + 107 At 20                  At 0 Thru 100
 *   Pan At -45 Tilt At 20       At + 10                      Color 5
 *   Store Color 3 "Deep Blue"   Store Cue 4 Seq 2            Delete Position 1
 *   Go   Back   Cue 3           GM At 50   Blackout          Undo   Redo   Clear
 *
 * A line is read completely before anything happens, so a typing mistake at the
 * end never leaves half of it done.
 */

class CommandLine {
    static run(line, { history = null } = {}) {
        try {
            const parser = new CommandLine(line, history);
            const steps = parser.parse();
            const notes = steps.map(step => step()).filter(Boolean);
            return { ok: true, message: notes.join(' · ') };
        } catch (e) {
            if (!(e instanceof CommandLine.Mistake)) throw e;
            return { ok: false, error: e.message };
        }
    }

    static Mistake = class extends Error { };

    static fail(message) {
        throw new CommandLine.Mistake(message);
    }

    static get POOLS() {
        const T = GLOBAL_TYPES.POOLS.TYPES;
        return {
            group: T.GROUP, dimmer: T.DIMMER, dim: T.DIMMER, position: T.POSITION, pos: T.POSITION,
            color: T.COLOR, colour: T.COLOR, gobo: T.GOBO, beam: T.BEAM, focus: T.FOCUS,
            preset: T.ALL, all: T.ALL, effect: T.EFFECT, fx: T.EFFECT, seq: T.SEQUENCE, sequence: T.SEQUENCE
        };
    }

    static get ATTRIBUTES() {
        return {
            dimmer: ['Dimmer'], dim: ['Dimmer'], intensity: ['Dimmer'],
            red: ['ColorAdd_R', 'ColorRGB_Red'], green: ['ColorAdd_G', 'ColorRGB_Green'], blue: ['ColorAdd_B', 'ColorRGB_Blue'],
            white: ['ColorAdd_W'], amber: ['ColorAdd_A', 'ColorAdd_RY'], uv: ['ColorAdd_UV'],
            cyan: ['ColorSub_C'], magenta: ['ColorSub_M'], yellow: ['ColorSub_Y'],
            color: ['Color1'], colour: ['Color1'], gobo: ['Gobo1'], focus: ['Focus1'], shutter: ['Shutter1'], prism: ['Prism1'], frost: ['Frost1']
        };
    }

    static get WORDS() {
        return ['at', 'thru', 'group', 'fixture', 'cue', ...Object.keys(CommandLine.POOLS)];
    }

    static tokenize(line) {
        const text = String(line || '');
        const out = [];
        const re = /\s+|'([^']*)'|"([^"]*)"|(\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|([+\-%,@])/y;
        let at = 0;
        while (at < text.length) {
            re.lastIndex = at;
            const m = re.exec(text);
            if (!m) CommandLine.fail(`"${text.slice(at).split(/\s/)[0]}" is not a command`);
            at = re.lastIndex;
            if (m[1] !== undefined || m[2] !== undefined) out.push({ type: 'text', text: m[1] ?? m[2] });
            else if (m[3]) out.push({ type: 'number', text: m[3], tight: /[+-]/.test(text[at - m[3].length - 1] || '') });
            else if (m[4]) {
                const glued = /^([a-z]+)(\d+)$/i.exec(m[4]);
                if (glued && CommandLine.WORDS.includes(glued[1].toLowerCase()) && !CommandLine._attributeNamed(m[4])) {
                    out.push({ type: 'word', text: glued[1] }, { type: 'number', text: glued[2] });
                } else out.push({ type: 'word', text: m[4] });
            } else if (m[5] === '@') out.push({ type: 'word', text: 'At' });
            else if (m[5]) out.push({ type: 'sign', text: m[5] === ',' ? '+' : m[5] });
        }
        return out;
    }

    /* The attribute with this name on any patched fixture, null when there is none. */
    static _attributeNamed(word) {
        const w = word.toLowerCase();
        const wanted = (CommandLine.ATTRIBUTES[w] || []).map(a => a.toLowerCase());
        let pretty = null;
        for (const f of PatchManager.getAllFixtures()) {
            for (const a of f.attributes) {
                const name = a.toLowerCase();
                if (name === w || wanted.includes(name)) return a;
                if (!pretty && (f.type.attributes[a]?.pretty || '').toLowerCase() === w) pretty = a;
            }
        }
        return pretty;
    }

    constructor(line, history) {
        this.tokens = CommandLine.tokenize(line);
        this.history = history;
        this.at = 0;
        this.selection = [...Programmer.selection];
    }

    get next() { return this.tokens[this.at] || null; }

    word(...words) {
        const t = this.next;
        if (!t || t.type !== 'word' || !words.includes(t.text.toLowerCase())) return null;
        this.at++;
        return t.text.toLowerCase();
    }

    sign(...signs) {
        const t = this.next;
        if (!t || t.type !== 'sign' || !signs.includes(t.text)) return null;
        this.at++;
        return t.text;
    }

    number(what) {
        const t = this.next;
        if (!t || t.type !== 'number') CommandLine.fail(`${what} is missing${t ? ` before "${t.text}"` : ''}`);
        this.at++;
        return t;
    }

    slot(what) {
        const n = Number(this.number(what).text);
        if (!Number.isInteger(n) || n < 1) CommandLine.fail(`${what} has to be 1 or more`);
        return n;
    }

    done() {
        if (this.next) CommandLine.fail(`"${this.next.text}" does not fit here`);
    }

    parse() {
        if (!this.next) CommandLine.fail('Nothing typed');
        const single = this.command();
        if (single) { this.done(); return [single]; }

        const steps = [];
        if (this.startsSelection()) {
            this.selection = this.parseSelection();
            const refs = this.selection;
            steps.push(() => {
                Programmer.select(refs, 'replace');
                return `${refs.length} light${refs.length === 1 ? '' : 's'}`;
            });
        }
        while (this.next) steps.push(this.clause());
        return steps;
    }

    /* Commands that stand alone. Returns what to do, or null when the line is something else. */
    command() {
        if (this.word('undo', 'oops')) return () => this.undo('undo');
        if (this.word('redo')) return () => this.undo('redo');
        if (this.word('clear')) return () => { Mapping.programmerKey('clear'); return 'Cleared'; };
        if (this.word('none')) return () => { Programmer.clearSelection(); return 'Nothing selected'; };
        if (this.word('next')) return () => { Programmer.step(1); return `Selected ${Programmer.selection.join(', ')}`; };
        if (this.word('prev', 'previous')) return () => { Programmer.step(-1); return `Selected ${Programmer.selection.join(', ')}`; };

        if (this.word('blackout', 'bo')) {
            const mode = this.word('on', 'off', 'toggle');
            return () => {
                Masters.setBlackout(mode === 'on' ? true : mode === 'off' ? false : undefined);
                return `Blackout ${Masters.blackout ? 'on' : 'off'}`;
            };
        }
        if (this.word('gm', 'grandmaster', 'grand')) {
            this.word('master');
            const level = this.level();
            return () => { Masters.setGrandMaster(level); return `Grand master ${Math.round(level * 100)} %`; };
        }

        const go = this.word('go', 'back', 'pause', 'off');
        if (go) {
            const slot = this.sequence();
            return () => this.playback(slot, go === 'go' ? Playback.go(slot) : go === 'back' ? Playback.back(slot) : go === 'pause' ? Playback.pause(slot) : Playback.off(slot));
        }
        if (this.word('goto', 'cue')) {
            this.word('cue');
            const no = Number(this.number('The cue number').text);
            const slot = this.sequence();
            return () => this.playback(slot, Playback.goto(slot, no));
        }

        if (this.word('store')) return this.store();
        if (this.word('delete')) return this.remove();
        if (this.word('label')) {
            const { pool, short, slot } = this.poolSlot('Label');
            const name = this.name();
            if (!name) CommandLine.fail(`Label ${short} ${slot} "New name"`);
            return () => { this.used(pool, short, slot); Pools.setLabel(pool, slot, name); return `${short} ${slot} is "${name}"`; };
        }
        if (this.word('move', 'copy')) {
            if (this.tokens[0].text.toLowerCase() === 'copy') CommandLine.fail('Copy does not exist, use Move');
            const { pool, short, slot } = this.poolSlot('Move');
            this.word('at', 'to');
            const to = this.slot('The new number');
            return () => { this.used(pool, short, slot); const ok = Pools.move(pool, slot, pool, to); Pools.notify(); return this.pools(ok, `${short} ${slot} moved to ${to}`); };
        }
        return null;
    }

    undo(way) {
        if (!this.history) CommandLine.fail('There is no history here');
        const label = this.history[way]();
        if (!label) CommandLine.fail(`Nothing to ${way}`);
        return `${way === 'undo' ? 'Undone' : 'Done again'}: ${label}`;
    }

    /* [Seq n], without it the sequence used last. */
    sequence() {
        return this.word('seq', 'sequence') ? this.slot('The sequence number') : Playback.current();
    }

    playback(slot, ok) {
        if (ok === false) CommandLine.fail(Pools.currentMessage() || `Sequence ${slot} is off`);
        const run = Sequences.playbackOf(slot);
        return `Seq ${slot}${run && !run.releasing ? ` cue ${run.cueNo}` : ' off'}`;
    }

    /* Result of a pool action: false means the pool left a message why. */
    pools(ok, note) {
        if (ok === false) CommandLine.fail(Pools.currentMessage() || 'Did not work');
        return note;
    }

    poolSlot(verb) {
        const word = this.word(...Object.keys(CommandLine.POOLS));
        if (!word) CommandLine.fail(`${verb} what? e.g. ${verb} Color 3`);
        const pool = CommandLine.POOLS[word];
        const { short } = Pools.getType(pool);
        return { pool, short, slot: this.slot(`The ${short} number`) };
    }

    used(pool, short, slot) {
        if (!Pools.getSlot(pool, slot)) CommandLine.fail(`${short} ${slot} is empty`);
    }

    name() {
        const t = this.next;
        if (!t || t.type !== 'text' || !t.text.trim()) return null;
        this.at++;
        return t.text.trim();
    }

    /* Store Color 3 | Store Cue 4 [Seq 2] | Store Seq 2 [Cue 4], then [Merge | Overwrite] ["Name"]. */
    store() {
        let target;
        if (this.word('cue')) {
            const no = Number(this.number('The cue number').text);
            target = { slot: this.sequence(), no };
        } else {
            const p = this.poolSlot('Store');
            if (Pools.isEffectPool(p.pool)) CommandLine.fail('Effects are made with Make and a tap on the slot');
            if (!Pools.isSequencePool(p.pool)) target = p;
            else target = { slot: p.slot, no: this.word('cue') ? Number(this.number('The cue number').text) : null };
        }
        let mode = this.word('merge', 'overwrite') || 'ask';
        const name = this.name();
        if (mode === 'ask') mode = this.word('merge', 'overwrite') || 'ask';

        return () => {
            Pools.disarm();
            if (target.pool) {
                const { pool, short, slot } = target;
                const result = Pools.store(pool, slot, mode);
                Pools.notify();
                this.pools(result);
                if (result === 'ask') return `${short} ${slot} is used: merge or overwrite?`;
                if (name) Pools.setLabel(pool, slot, name);
                return `${short} ${slot} stored`;
            }
            const no = Sequences.storeCue(target.slot, target.no, mode);
            if (no === false) CommandLine.fail(Pools.currentMessage() || 'Did not work');
            if (no === 'ask') return `Cue ${target.no} is used: merge or overwrite?`;
            if (name) Sequences.updateCue(target.slot, no, { name });
            Playback.lastUsed = target.slot;
            return `Seq ${target.slot} cue ${no} stored`;
        };
    }

    remove() {
        if (this.word('cue')) {
            const no = Number(this.number('The cue number').text);
            const slot = this.sequence();
            return () => {
                if (!Sequences.removeCue(slot, no)) CommandLine.fail(`Sequence ${slot} has no cue ${no}`);
                return `Seq ${slot} cue ${no} deleted`;
            };
        }
        const { pool, short, slot } = this.poolSlot('Delete');
        if (Pools.isSequencePool(pool) && this.word('cue')) {
            const no = Number(this.number('The cue number').text);
            return () => {
                if (!Sequences.removeCue(slot, no)) CommandLine.fail(`Sequence ${slot} has no cue ${no}`);
                return `Seq ${slot} cue ${no} deleted`;
            };
        }
        return () => { this.used(pool, short, slot); Pools.remove(pool, slot); Pools.notify(); return `${short} ${slot} deleted`; };
    }

    startsSelection() {
        const t = this.next;
        if (t.type === 'number' || t.type === 'sign') return true;
        return t.type === 'word' && ['fixture', 'fix', 'group', 'thru', 'through', 'all'].includes(t.text.toLowerCase())
            && !(t.text.toLowerCase() === 'all' && this.tokens[this.at + 1]?.type === 'number');
    }

    parseSelection() {
        let mode = { '+': 'add', '-': 'remove' }[this.sign('+', '-')] || 'replace';
        let refs = mode === 'replace' ? [] : this.selection;
        let more = true;
        while (more) {
            refs = PatchManager.combineRefs(refs, this.term(), mode === 'remove' ? 'remove' : 'add');
            const sign = this.sign('+', '-');
            const t = this.next;
            mode = sign === '-' ? 'remove' : 'add';
            more = !!sign || (!!t && (t.type === 'number' || (t.type === 'word' && ['fixture', 'fix', 'group'].includes(t.text.toLowerCase()))));
        }
        if (!refs.length) CommandLine.fail('Nothing is selected');
        return refs;
    }

    /* 101 | 101 Thru 110 | 101 Thru | Thru 110 | 101.1 Thru 101.8 | Group 3 [Thru 5] | All */
    term() {
        if (this.word('all')) return PatchManager.getAllFixtures().map(f => f.fid);
        if (this.word('group')) {
            const from = this.slot('The Group number');
            const to = this.word('thru', 'through') ? this.slot('The Group number') : from;
            const groups = Pools.getPool(GLOBAL_TYPES.POOLS.TYPES.GROUP);
            const slots = Object.keys(groups).map(Number).filter(n => n >= Math.min(from, to) && n <= Math.max(from, to)).sort((a, b) => a - b);
            if (!slots.length) CommandLine.fail(`Group ${from} is empty`);
            return slots.flatMap(n => groups[String(n)].fids);
        }
        this.word('fixture', 'fix');
        const open = this.word('thru', 'through');
        const from = open ? null : this.number('The fixture number').text;
        if (!open && !this.word('thru', 'through')) {
            if (!PatchManager.getTarget(from)) CommandLine.fail(`There is no fixture ${from}`);
            return [FixturePatch.cleanRef(from)];
        }
        const to = this.next && this.next.type === 'number' ? this.number('The fixture number').text : null;

        const children = from !== null && from.includes('.');
        if (to !== null && from !== null && to.includes('.') !== children) CommandLine.fail('Use Thru with two fixtures or two children, e.g. 101.1 Thru 101.8');
        if (children) {
            const last = to ?? `${FixturePatch.fidOf(from)}.${PatchManager.getTarget(FixturePatch.fidOf(from))?.cells.length}`;
            const all = PatchManager.getAllUnits().map(u => String(u.ref));
            const [a, b] = [all.indexOf(from), all.indexOf(last)];
            if (a < 0) CommandLine.fail(`There is no fixture ${from}`);
            if (b < 0) CommandLine.fail(`There is no fixture ${last}`);
            const list = all.slice(Math.min(a, b), Math.max(a, b) + 1);
            return a > b ? list.reverse() : list;
        }
        const all = PatchManager.getAllFixtures().map(f => f.fid);
        const a = from === null ? -Infinity : Number(from);
        const b = to === null ? Infinity : Number(to);
        const list = all.filter(fid => fid >= Math.min(a, b) && fid <= Math.max(a, b));
        if (!list.length) CommandLine.fail(`There is no fixture from ${from ?? 'the first'} to ${to ?? 'the last'}`);
        return a > b ? list.reverse() : list;
    }

    /* [attribute] At value | Full | Color 5 */
    clause() {
        const t = this.next;
        const after = this.tokens[this.at + 1];
        if (t.type === 'word' && after && after.type === 'number') {
            const word = this.word(...Object.keys(CommandLine.POOLS));
            if (word) {
                this.at--;
                const { pool, short, slot } = this.poolSlot('Recall');
                if (Pools.isSequencePool(pool)) CommandLine.fail(`Seq ${slot} Go stands alone`);
                return () => {
                    this.used(pool, short, slot);
                    const ok = Pools.recall(pool, slot);
                    Pools.notify();
                    return this.pools(ok, Pools.getSlot(pool, slot).name);
                };
            }
        }
        let attribute = 'Dimmer';
        const alone = t.type === 'word' && ['at', 'full', 'zero'].includes(t.text.toLowerCase());
        if (!alone) {
            if (t.type !== 'word') CommandLine.fail(`"${t.text}" does not fit here`);
            attribute = CommandLine._attributeNamed(t.text);
            if (!attribute) CommandLine.fail(`"${t.text}" is not a command or an attribute of the patched fixtures`);
            this.at++;
        }
        const values = this.values();
        if (!this.selection.length) CommandLine.fail('Select lights first, e.g. 101 Thru 110 At 50');
        const refs = this.selection;
        const targets = refs.map(ref => PatchManager.getTarget(ref)).filter(f => f && f.hasAttribute(attribute));
        if (!targets.length) CommandLine.fail(`The selected lights have no ${attribute}`);
        return () => this.apply(attribute, targets, values);
    }

    values() {
        const word = this.word('full', 'zero');
        if (word) return [{ percent: true, n: word === 'full' ? 100 : 0 }];
        if (!this.word('at')) CommandLine.fail(`"At" is missing${this.next ? ` before "${this.next.text}"` : ''}`);
        const list = [this.value()];
        while (this.word('thru', 'through')) list.push(this.value());
        return list;
    }

    value() {
        const word = this.word('full', 'zero');
        if (word) return { percent: true, n: word === 'full' ? 100 : 0 };
        const sign = this.sign('+', '-');
        const t = this.number('A value after At');
        return { n: Number(t.text) * (sign === '-' ? -1 : 1), sign, tight: !!sign && t.tight, percent: !!this.sign('%') };
    }

    level() {
        this.word('at');
        const v = this.value();
        if (v.sign) CommandLine.fail('Type the level from 0 to 100');
        return Math.min(100, v.n) / 100;
    }

    /*
     * Angles are typed in degrees, everything else in percent. Several values are
     * spread over the lights. "At + 10" and "At - 10" change the value there is,
     * "Pan At -45" (no space) is the angle.
     */
    apply(attribute, targets, values) {
        const degrees = (fixture, fn) => fixture.type.attributes[attribute]?.physicalUnit === 'Angle' && Math.abs(fn.physicalTo - fn.physicalFrom) > 1.5;
        const spread = values.length > 1;
        const played = Playback.snapshotValues();
        const before = (fixture, ch) => (Programmer.isChannelProgrammed(fixture.fid, ch.key)
            ? Programmer.resolveRaw(fixture, ch)
            : played.get(`${fixture.fid}\t${ch.key}`)?.[4] ?? ch.default);

        const pick = (i) => {
            if (!spread) return values[0];
            const at = targets.length > 1 ? i / (targets.length - 1) * (values.length - 1) : 0;
            const k = Math.min(values.length - 2, Math.floor(at));
            return { n: values[k].n + (values[k + 1].n - values[k].n) * (at - k), percent: values.some(v => v.percent) };
        };
        const place = new Map(targets.map((f, i) => [f.ref, i]));
        let unit = '%';
        Programmer.setComputed(attribute, targets.map(f => f.ref), (fixture, ch, fn) => {
            const v = pick(place.get(fixture.ref));
            const angle = !v.percent && degrees(fixture, fn);
            if (angle) unit = '°';
            const span = angle ? Math.abs(fn.physicalTo - fn.physicalFrom) : 100;
            if (v.sign && (!v.tight || v.sign === '+' || !angle)) {
                const raw = before(fixture, ch);
                const norm = raw >= fn.dmxFrom && raw <= fn.dmxTo ? FixturePatch.rawToNorm(fn, raw) : 0;
                const way = angle && fn.physicalTo < fn.physicalFrom ? -1 : 1;
                return FixturePatch.normToRaw(fn, norm + way * v.n / span);
            }
            return angle ? FixturePatch.physicalToRaw(fn, v.n) : FixturePatch.normToRaw(fn, v.n / 100);
        });
        const text = values.map(v => `${v.sign && !v.tight ? `${v.sign} ` : ''}${v.sign && !v.tight ? Math.abs(v.n) : v.n}`).join(' … ');
        return `${attribute} ${text} ${unit}`;
    }
}

module.exports = CommandLine;
