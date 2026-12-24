/*
 * UndoHistory: Undo / Redo for the programmer, the patch and everything that is
 * stored (presets, groups, cues, effects, fixture grid). The console server
 * hands it the state before and after every change, a step keeps only what is
 * different. Playback, masters, windows and settings are not part of it.
 */

class UndoHistory {
    static get MEMORY_KEYS() { return ['pools', 'sequences', 'effects', 'fixtureGrid']; }
    static get MAX_STEPS() { return 100; }
    static get MAX_CHARS() { return 40e6; }
    /* Moving a fader or a slider is one step as long as no pause is longer than this. */
    static get PAUSE_MS() { return 1200; }

    constructor(restore) {
        this._restore = restore;
        this.clear();
    }

    clear() {
        this.done = [];
        this.undone = [];
    }

    /* What a message from a remote does, asked before it runs. */
    static actionOf(msg) {
        if (msg.type === 'cmd' || (msg.type === 'call' && msg.target === 'Console')) {
            const line = String(msg.type === 'cmd' ? msg.line : (msg.args || [])[0]).trim();
            const [head = '', a = '', b = ''] = line.split(/\s+/);
            switch (head.toLowerCase()) {
                case 'fader': case 'encoder': case 'customencoder': case 'xypad': case 'colormap':
                    return { key: `${head} ${a}`, label: `${head} ${a}`, moving: true };
                case 'pool': {
                    const type = Pools.getType(a);
                    const verb = Pools.armed ? `${Pools.armed.action[0].toUpperCase()}${Pools.armed.action.slice(1)} ` : '';
                    return { key: line, label: `${verb}${type ? type.short : a} ${b}` };
                }
                case 'key':
                    return { key: line, label: a === 'clear' ? 'Clear' : a };
                default:
                    return { key: line, label: line };
            }
        }
        if (msg.type !== 'call') return null;
        const labels = {
            'PatchManager.patch': 'Patch', 'PatchManager.updateFixture': 'Change fixture', 'PatchManager.removeFixture': 'Unpatch', 'PatchManager.clearPatch': 'Clear patch',
            'Effects.create': 'New effect', 'Effects.remove': 'Delete effect',
            'Sequences.create': 'New sequence', 'Sequences.remove': 'Delete sequence', 'Sequences.update': 'Change sequence',
            'Sequences.storeCue': 'Store cue', 'Sequences.removeCue': 'Delete cue', 'Sequences.updateCue': 'Change cue',
            'Pools.store': 'Store preset', 'Pools.setLabel': 'Label'
        };
        const byTarget = { Programmer: 'Programmer', Effects: 'Change effect', FixtureGrid: 'Fixture grid', Sequences: 'Change cue', Pools: 'Change preset' };
        const name = `${msg.target}.${msg.method}`;
        const args = Array.isArray(msg.args) ? msg.args : [];
        const moving = name === 'Effects.update' || msg.target === 'Programmer' || name === 'Pools.setPresetValue';
        const about = args.filter(v => typeof v !== 'object' && (name !== 'Pools.setPresetValue' || typeof v === 'string'));
        const fields = name === 'Effects.update' ? Object.keys(args[1] || {}) : [];
        return { key: moving ? [name, ...(msg.target === 'Programmer' ? about.slice(0, 1) : about), ...fields].join(' ') : `${name}#${msg.id}`, label: labels[name] || byTarget[msg.target] || name, moving };
    }

    /*
     * `before` / `after` are snapshots of the console server, `values` the programmer
     * values that differ as [key, before, after].
     */
    record(before, after, values, action) {
        const step = { key: action ? action.key : null, label: action ? action.label : 'Change', moving: !!(action && action.moving), at: Date.now(), memory: {}, patch: null };
        UndoHistory.MEMORY_KEYS.forEach(k => {
            if (before.memory[k] !== after.memory[k]) step.memory[k] = [before.memory[k], after.memory[k]];
        });
        if (before.patch !== after.patch) step.patch = [before.patch, after.patch];
        if (!values.length && !step.patch && !Object.keys(step.memory).length) return;
        step.values = new Map(values.map(([key, a, b]) => [key, [a, b]]));
        step.selection = [before.selection, after.selection];

        this.undone = [];
        const last = this.done[this.done.length - 1];
        if (last && last.moving && step.moving && last.key === step.key && step.at - last.at < UndoHistory.PAUSE_MS) {
            UndoHistory._append(last, step);
            return;
        }
        this.done.push(step);
        this._trim();
    }

    static _append(last, step) {
        step.values.forEach(([a, b], key) => last.values.set(key, [last.values.has(key) ? last.values.get(key)[0] : a, b]));
        Object.entries(step.memory).forEach(([k, [a, b]]) => { last.memory[k] = [last.memory[k] ? last.memory[k][0] : a, b]; });
        if (step.patch) last.patch = [last.patch ? last.patch[0] : step.patch[0], step.patch[1]];
        last.selection[1] = step.selection[1];
        last.at = step.at;
    }

    static _size(step) {
        const text = (pair) => pair.reduce((n, s) => n + (s ? s.length : 0), 0);
        return Object.values(step.memory).reduce((n, pair) => n + text(pair), step.patch ? text(step.patch) : 0) + step.values.size * 100;
    }

    _trim() {
        let room = UndoHistory.MAX_CHARS;
        let keep = 0;
        for (let i = this.done.length - 1; i >= 0 && keep < UndoHistory.MAX_STEPS; i--, keep++) {
            room -= UndoHistory._size(this.done[i]);
            if (room < 0 && keep > 0) break;
        }
        this.done.splice(0, this.done.length - keep);
    }

    undo() {
        const step = this.done.pop();
        if (!step) return null;
        this._restore(step, 0);
        this.undone.push(step);
        return step.label;
    }

    redo() {
        const step = this.undone.pop();
        if (!step) return null;
        this._restore(step, 1);
        step.moving = false;
        this.done.push(step);
        return step.label;
    }
}

module.exports = UndoHistory;
