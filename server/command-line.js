/*
 * CommandLine: the commands somebody types, e.g.
 *
 *   101 Thru 110 At 50          Fixture 101 + 105 - 103      101.1 Thru 101.8 Full
 *   Group 3 At Full             + 107 At 20                  At 0 Thru 100
 *   Pan At -45 Tilt At 20       At + 10                      Color 5
 *   Odd   Even   Reverse        Shuffle   Invert             Position Off
 *   Store Color 3 "Deep Blue"   Store Cue 4 Seq 2            Delete Position 1
 *   Clone 101 Thru 104 At 201   Renumber 101 Thru 104 At 11
 *   Speed A At 120   Tap A      Programmer Time 2           Macro "Lamp on"
 *   Store All 2 Selected        Copy Color 3 At 7            Knockout
 *   Go   Back   Cue 3           GM At 50   Blackout          Undo   Redo   Clear
 *   Cue 3 Time 0 Thru 2 Fade 1  Store Cue 4 Fade 2           (one light after the other)
 *   Update                      Blind   Blind Off            Blind Cue 3 Seq 2
 *   101 Park                    Park Group 3 Dimmer At 40    Unpark 101   Unpark All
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
        return ['at', 'thru', 'group', 'fixture', 'cue', 'park', 'unpark', ...Object.keys(CommandLine.POOLS)];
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
        if (this.word('update')) {
            return () => {
                const { message, error } = ProgrammerUpdate.run();
                return error ? CommandLine.fail(error) : message;
            };
        }
        if (this.word('blind')) return this.blind();
        if (this.word('none')) return () => { Programmer.clearSelection(); return 'Nothing selected'; };
        if (this.word('next')) return () => { Programmer.step(1); return `Selected ${Programmer.selection.join(', ')}`; };
        if (this.word('prev', 'previous')) return () => { Programmer.step(-1); return `Selected ${Programmer.selection.join(', ')}`; };

        if (this.word('group') && this.word('again')) return () => (Programmer.stepAll() ? `${Programmer.selection.length} lights` : CommandLine.fail('Nobody stepped through a group with Next / Prev'));
        this.at = 0;
        const pattern = this.word(...FixtureProgrammer.PATTERNS);
        if (pattern) return () => { Programmer.selectPattern(pattern); return `${Programmer.selection.length} lights`; };
        if (this.word('knockout') || (this.word('knock') && (this.word('out') || CommandLine.fail('Type Knock Out')))) {
            return () => {
                if (!Programmer.selection.length) CommandLine.fail('Knock Out: select lights first');
                Mapping.programmerKey('knockOut');
                return 'Knocked out';
            };
        }
        const isolate = this.word('lowlight', 'solo');
        if (isolate) {
            const mode = isolate === 'solo' ? 'solo' : 'low';
            const on = this.word('on', 'off');
            return () => {
                if (on) Programmer.setIsolate(on === 'on' ? mode : null); else Programmer.toggleIsolate(mode);
                return `${isolate === 'solo' ? 'Solo' : 'Lowlight'} ${Programmer.isolate === mode ? 'on' : 'off'}`;
            };
        }

        if (this.word('blackout', 'bo')) {
            const mode = this.word('on', 'off', 'toggle');
            return () => {
                Masters.setBlackout(mode === 'on' ? true : mode === 'off' ? false : undefined);
                return `Blackout ${Masters.blackout ? 'on' : 'off'}${Masters.blackout && Park.note() ? `, ${Park.note()}` : ''}`;
            };
        }
        if (this.word('gm', 'grandmaster', 'grand')) {
            this.word('master');
            const level = this.level();
            return () => { Masters.setGrandMaster(level); return `Grand master ${Math.round(level * 100)} %`; };
        }

        if (this.word('pt') || (this.word('programmer') && (this.word('time', 'fade') || CommandLine.fail('Type Programmer Time 2')))) {
            this.word('at');
            const seconds = Number(this.number('The time in seconds').text);
            return () => { Masters.setProgrammerTime(seconds); return `Programmer time ${Masters.programmerTime} s`; };
        }
        const speed = this.word('speed', 'tap');
        if (speed) {
            const t = this.next;
            const key = t && t.type === 'word' ? SpeedGroups.clean(t.text) : null;
            if (!key) CommandLine.fail(`${speed === 'tap' ? 'Tap' : 'Speed'} what? ${SpeedGroups.KEYS.join(', ')}`);
            this.at++;
            if (speed === 'tap') return () => `Speed ${key} ${Speed.tap(key)} BPM`;
            this.word('at');
            const bpm = Number(this.number('The BPM').text);
            return () => { Speed.set(key, bpm); return `Speed ${key} ${Speed.bpm(key)} BPM`; };
        }

        if (this.word('macro')) {
            const name = this.tokens.slice(this.at).map(t => t.text).join(' ');
            this.at = this.tokens.length;
            if (!name) CommandLine.fail('Which macro? e.g. Macro "Lamp on"');
            return () => this.macro(name);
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
            const times = this.times();
            return () => (times ? this.setTimes(slot, no, times) : this.playback(slot, Playback.goto(slot, no)));
        }

        const job = this.word('clone', 'renumber');
        if (job) {
            if (!this.next) CommandLine.fail(`${job === 'clone' ? 'Clone' : 'Renumber'} 101 Thru 104 At 201`);
            const fids = FixturePatch.fidsOf(this.startsSelection() ? this.parseSelection() : this.selection);
            const to = this.word('at', 'to') ? this.slot('The first new number') : null;
            if (!to && job === 'renumber') CommandLine.fail('Renumber 101 Thru 104 At 201');
            return () => {
                try {
                    if (job === 'renumber') { PatchTools.renumber(fids, to); return `${fids.length} lights are ${to} Thru ${to + fids.length - 1} now`; }
                    const { fids: made, errors } = PatchTools.clone(fids, { fid: to });
                    return `Cloned to ${made[0]}${made.length > 1 ? ` … ${made[made.length - 1]}` : ''}${errors.length ? ` · ${errors[0]}` : ''}`;
                } catch (e) { return CommandLine.fail(e.message); }
            };
        }

        if (this.word('store')) return this.store();
        if (this.word('delete')) return this.remove();
        if (this.word('label')) {
            const { pool, short, slot } = this.poolSlot('Label');
            const name = this.name();
            if (!name) CommandLine.fail(`Label ${short} ${slot} "New name"`);
            return () => { this.used(pool, short, slot); Pools.setLabel(pool, slot, name); return `${short} ${slot} is "${name}"`; };
        }
        const way = this.word('move', 'copy');
        if (way) {
            const { pool, short, slot } = this.poolSlot(way === 'move' ? 'Move' : 'Copy');
            this.word('at', 'to');
            const to = this.slot('The new number');
            return () => {
                this.used(pool, short, slot);
                const ok = Pools[way](pool, slot, pool, to);
                Pools.notify();
                return this.pools(ok, `${short} ${slot} ${way === 'move' ? 'moved' : 'copied'} to ${to}`);
            };
        }
        return null;
    }

    /* Time 2 | Time 0 Thru 2 | Fade 3 | Delay 1, any of them behind each other. null = none typed. */
    times() {
        const out = {};
        for (let word = this.word('time', 'fade', 'delay'); word; word = this.word('time', 'fade', 'delay')) {
            this.word('at');
            const from = Number(this.number('The time in seconds').text);
            const to = this.word('thru', 'through') ? Number(this.number('The time of the last light').text) : null;
            if (to !== null && word === 'delay') CommandLine.fail(`Delay is the wait before the next cue. One light after the other is Time ${from} Thru ${to}`);
            out[word] = to === null ? from : [from, to];
        }
        return Object.keys(out).length ? out : null;
    }

    setTimes(slot, no, times) {
        if (!Sequences.getCue(slot, no)) CommandLine.fail(`Sequence ${slot} has no cue ${no}`);
        const cue = Sequences.updateCue(slot, no, times);
        return `Seq ${slot} cue ${no}: ${Object.keys(times).map(key => `${key} ${SequencesCore.timeText(cue, key)} s`).join(', ')}`;
    }

    /* Blind [On | Off] | Blind Cue 3 [Seq 2] | Blind Seq 2 Cue 3. */
    blind() {
        const mode = this.word('on', 'off');
        if (mode || !this.next) return () => Mapping.blind(mode ? mode === 'on' : undefined);
        const first = this.word('seq', 'sequence') ? this.slot('The sequence number') : null;
        if (!this.word('cue')) CommandLine.fail('Type Blind, Blind Off or Blind Cue 3');
        const no = Number(this.number('The cue number').text);
        const slot = first ?? this.sequence();
        return () => {
            if (!Sequences.getCue(slot, no)) CommandLine.fail(`Sequence ${slot} has no cue ${no}`);
            return Mapping.blind(true, slot, no);
        };
    }

    /* A macro of the fixture type on the selected lights. */
    macro(name) {
        if (!Programmer.selection.length) CommandLine.fail('Macro: select lights first');
        if (name.toLowerCase() === 'off') { Macros.stop(Programmer.selection); return 'Macro off'; }
        const count = Macros.start(Programmer.selection, name);
        if (count) return `${name} on ${count} light${count === 1 ? '' : 's'}`;
        const names = [...new Set(FixturePatch.fidsOf(Programmer.selection).flatMap(fid => PatchManager.getFixture(fid)?.macros.map(m => m.name) || []))];
        return CommandLine.fail(names.length ? `No macro "${name}", there is ${names.join(', ')}` : 'These lights have no macros');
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

    /* Store Color 3 | Store Cue 4 [Seq 2] | Store Seq 2 [Cue 4], then [Merge | Overwrite] [Selected] [Universal] ["Name"], for a cue also times. */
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
        let mode = 'ask', name = null, more = true;
        const times = {};
        const options = {};
        while (more) {
            const word = this.word('merge', 'overwrite', 'selected', 'universal');
            if (word === 'selected') options.selectedOnly = true;
            else if (word === 'universal') options.universal = true;
            else if (word) mode = word;
            else if (this.next && this.next.type === 'text') name = this.name() || name;
            else {
                const typed = target.pool ? null : this.times();
                Object.assign(times, typed);
                more = !!typed;
            }
        }

        return () => {
            Pools.disarm();
            const take = { ...Pools.storeOptions, ...options };
            if (target.pool) {
                const { pool, short, slot } = target;
                const result = Pools.store(pool, slot, mode, take);
                Pools.notify();
                this.pools(result);
                if (result === 'ask') return `${short} ${slot} is used: merge or overwrite?`;
                if (name) Pools.setLabel(pool, slot, name);
                return `${short} ${slot} stored`;
            }
            const no = Sequences.storeCue(target.slot, target.no, mode, take);
            if (no === false) CommandLine.fail(Pools.currentMessage() || 'Did not work');
            if (no === 'ask') return `Cue ${target.no} is used: merge or overwrite?`;
            if (name || Object.keys(times).length) Sequences.updateCue(target.slot, no, { ...times, ...(name ? { name } : {}) });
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

    /*
     * Park holds what the lights do now or a new value, Unpark (Park Off) lets go of it:
     * Park [lights] [Dimmer | Position | Pan At 20 …]. Without lights the
     * selected ones, only when Park comes `first` lights can follow.
     */
    park(release, first) {
        const refs = first && this.next && this.startsSelection() ? this.parseSelection() : this.selection;
        if (!refs.length) CommandLine.fail(release ? 'Select lights first, or type Unpark All' : 'Select lights first, e.g. Park 101 Dimmer At 40');
        const lights = (n) => `${n} light${n === 1 ? '' : 's'}`;
        const jobs = [];
        while (this.next && !(this.next.type === 'word' && ['park', 'unpark'].includes(this.next.text.toLowerCase()))) jobs.push(this.parkPart(refs, release));
        if (!jobs.length) jobs.push({ job: () => (release ? Park.release(refs) : Park.hold(refs)) });
        return () => jobs.map(({ label, job }) => {
            const done = job();
            const what = label ? `${label} of ` : '';
            if (typeof done === 'string') return `${done} parked`;
            if (release) return done ? `${what}${lights(done)} not parked any more` : label ? `${label} was not parked` : 'Nothing was parked';
            if (!done) CommandLine.fail(`These lights have no ${label}`);
            return `${what}${lights(done)} parked${Masters.blackout ? ' dark, Blackout is on' : ''}`;
        }).join(' · ');
    }

    /* One part behind Park: an attribute, a group of them, or an attribute with values. */
    parkPart(refs, release) {
        const t = this.next;
        if (t.type !== 'word') CommandLine.fail(t.type === 'number' ? `Type At before the value: Park At ${t.text}` : `"${t.text}" does not fit here`);
        const valued = (token) => !!token && token.type === 'word' && ['at', 'full', 'zero'].includes(token.text.toLowerCase());
        const alone = valued(t);
        const attribute = alone ? 'Dimmer' : CommandLine._attributeNamed(t.text);
        if (!alone) this.at++;
        if (valued(this.next)) {
            if (release) CommandLine.fail('Unpark needs no value');
            if (!attribute) CommandLine.fail(`"${t.text}" is not an attribute of the patched fixtures`);
            const targets = refs.map(ref => PatchManager.getTarget(ref)).filter(f => f && f.hasAttribute(attribute));
            if (!targets.length) CommandLine.fail(`The lights have no ${attribute}`);
            const values = this.values();
            return { job: () => this.apply(attribute, targets, values, Park) };
        }
        const type = Pools.getType(CommandLine.POOLS[t.text.toLowerCase()]);
        const only = type && type.featureGroups ? { featureGroups: type.featureGroups } : attribute ? { attribute } : null;
        if (!only) CommandLine.fail(`"${t.text}" is not an attribute of the patched fixtures`);
        return { label: only.attribute || type.short, job: () => (release ? Park.release(refs, only) : Park.hold(refs, only)) };
    }

    /* [attribute] At value | Full | Color 5 | Position Off | Park … */
    clause() {
        const first = this.at === 0;
        const park = this.word('park', 'unpark');
        if (park) return this.park(park === 'unpark' || !!this.word('off'), first);
        const t = this.next;
        const after = this.tokens[this.at + 1];
        if (t.type === 'word' && after && after.type === 'word' && after.text.toLowerCase() === 'off') return this.off();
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

    /* Position Off | Zoom Off: takes it out of the programmer again. */
    off() {
        const { text } = this.next;
        this.at += 2;
        const type = Pools.getType(CommandLine.POOLS[text.toLowerCase()]);
        if (type && type.featureGroups) return () => { Mapping.attributesOff(type.featureGroups); return `${type.short} off`; };
        const attribute = CommandLine._attributeNamed(text);
        if (!attribute) CommandLine.fail(`"${text}" is not an attribute of the patched fixtures`);
        return () => {
            Programmer.clearAttribute(attribute, Programmer.selection.length ? null : PatchManager.getAllFixtures().map(f => f.fid));
            return `${attribute} off`;
        };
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
     * "Pan At -45" (no space) is the angle. `into` = Programmer or Park.
     */
    apply(attribute, targets, values, into = Programmer) {
        const degrees = (fixture, fn) => fixture.type.attributes[attribute]?.physicalUnit === 'Angle' && Math.abs(fn.physicalTo - fn.physicalFrom) > 1.5;
        const spread = values.length > 1;
        const played = Playback.snapshotValues();
        const before = (fixture, ch) => (into === Park ? Park.rawOf(fixture.fid, ch.key) : undefined) ?? (Programmer.isChannelProgrammed(fixture.fid, ch.key)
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
        into.setComputed(attribute, targets.map(f => f.ref), (fixture, ch, fn) => {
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
