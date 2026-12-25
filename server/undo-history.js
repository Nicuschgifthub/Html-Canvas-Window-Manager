/*
 * UndoHistory: Undo / Redo for the programmer, the patch and everything that is
 * stored (presets, groups, cues, effects, fixture grid, stage objects, parked
 * lights). The console server hands it the state before and after every change, a
 * step keeps only what is different. Playback, masters and settings are not part of it, only
 * the fader level and the assigned keys of a sequence that was deleted or moved
 * come back with it. Of the windows only a deleted one is a step, not moving them.
 */

const CueTexts = require('./cue-texts.js');

class UndoHistory {
    static get MEMORY_KEYS() { return ['pools', 'effects', 'fixtureGrid', 'scenery', 'parked']; }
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
            'PatchTools.swapType': 'Swap fixture type', 'PatchTools.clone': 'Clone lights', 'PatchTools.renumber': 'Renumber', 'PatchTools.copyData': 'Copy light data', 'PatchTools.setStage': 'Stage position', 'PatchTools.setPlaces': 'Move lights', 'PatchTools.lineUp': 'Stage position', 'PatchTools.importRig': 'Import stage plan',
            'Effects.create': 'New effect', 'Effects.remove': 'Delete effect',
            'Sequences.create': 'New sequence', 'Sequences.remove': 'Delete sequence', 'Sequences.update': 'Change sequence',
            'Sequences.storeCue': 'Store cue', 'Sequences.removeCue': 'Delete cue', 'Sequences.updateCue': 'Change cue',
            'Pools.store': 'Store preset', 'Pools.setLabel': 'Label',
            'Scenery.add': 'New stage object', 'Scenery.copy': 'Copy stage object', 'Scenery.remove': 'Delete stage object',
            'Park.hold': 'Park', 'Park.release': 'Unpark'
        };
        const byTarget = { Programmer: 'Programmer', Effects: 'Change effect', FixtureGrid: 'Fixture grid', Sequences: 'Change cue', Pools: 'Change preset', Scenery: 'Move stage object' };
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
        const step = { key: action ? action.key : null, label: action ? action.label : 'Change', moving: !!(action && action.moving), at: Date.now(), memory: {}, patch: null, cues: CueTexts.pairs(before.cues, after.cues) };
        UndoHistory.MEMORY_KEYS.forEach(k => {
            if (before.memory[k] !== after.memory[k]) step.memory[k] = [before.memory[k], after.memory[k]];
        });
        if (before.patch !== after.patch) step.patch = [before.patch, after.patch];
        if (!values.length && !step.patch && !step.cues && !Object.keys(step.memory).length) return;
        step.values = new Map(values.map(([key, a, b]) => [key, [a, b]]));
        step.selection = [before.selection, after.selection];

        step.beside = step.cues ? UndoHistory._beside(before.memory, after.memory) : [];

        const last = this.done[this.done.length - 1];
        if (last && last.moving && step.moving && last.key === step.key && step.at - last.at < UndoHistory.PAUSE_MS) {
            this.undone = [];
            UndoHistory._append(last, step);
            return;
        }
        this._add(step);
    }

    _add(step) {
        this.undone = [];
        this.done.push(step);
        this._trim();
    }

    /* A deleted window, `bin` is what WindowBin took out. */
    recordWindow(bin) {
        const name = bin.data.contextfield?.label;
        this._add({ key: null, label: name ? `Delete window "${name}"` : 'Delete window', moving: false, at: Date.now(), memory: {}, patch: null, cues: null, values: new Map(), window: bin });
    }

    /* A deleted layout: its windows have no place to come back to. */
    forgetLayout(name) {
        const keep = (step) => !step.window || step.window.layout !== name;
        this.done = this.done.filter(keep);
        this.undone = this.undone.filter(keep);
    }

    /* Executor levels and assigned faders / keys that a change of the sequences moved: [store, key, before, after]. */
    static _beside(before, after) {
        const list = [];
        ['executor', 'mapping', 'inputs'].forEach(store => {
            if (before[store] === after[store]) return;
            const [a, b] = [before, after].map(memory => UndoHistory._entries(store, memory[store] ? JSON.parse(memory[store]) : {}));
            new Set([...Object.keys(a), ...Object.keys(b)]).forEach(key => {
                if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) list.push([store, key, a[key], b[key]]);
            });
        });
        return list;
    }

    static _entries(store, data) {
        return store === 'mapping' ? (data.controls = data.controls || {}) : data;
    }

    static restoreBeside(step, side, memory) {
        step.beside.forEach(([store, key, ...pair]) => {
            const entries = UndoHistory._entries(store, memory[store] = memory[store] || {});
            if (pair[side] === undefined) delete entries[key];
            else entries[key] = JSON.parse(JSON.stringify(pair[side]));
        });
    }

    static _append(last, step) {
        step.values.forEach(([a, b], key) => last.values.set(key, [last.values.has(key) ? last.values.get(key)[0] : a, b]));
        Object.entries(step.memory).forEach(([k, [a, b]]) => { last.memory[k] = [last.memory[k] ? last.memory[k][0] : a, b]; });
        if (step.cues) {
            last.cues = last.cues || {};
            Object.entries(step.cues).forEach(([slot, [a, b]]) => { last.cues[slot] = [slot in last.cues ? last.cues[slot][0] : a, b]; });
        }
        if (step.patch) last.patch = [last.patch ? last.patch[0] : step.patch[0], step.patch[1]];
        last.selection[1] = step.selection[1];
        last.at = step.at;
    }

    static _size(step) {
        const text = (pair) => pair.reduce((n, s) => n + (s ? s.length : 0), 0);
        const cues = Object.values(step.cues || {}).reduce((n, pair) => n + CueTexts.size(pair), 0);
        return Object.values(step.memory).reduce((n, pair) => n + text(pair), step.patch ? text(step.patch) : 0) + cues + step.values.size * 100;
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
