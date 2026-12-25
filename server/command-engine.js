/*
 * CommandEngine: runs the command lines remotes send (Select, Seq Go / Back,
 * Store, control values …) on the console state. Everything it does not know is
 * read as typed by a person, see CommandLine.
 */

const CommandLine = require('./command-line.js');

class CommandEngine {
    static tokenize(line) {
        const tokens = String(line || '').match(/'[^']*'|"[^"]*"|[^\s]+/g) || [];
        return tokens.map(t => (/^(['"]).*\1$/.test(t) ? t.slice(1, -1) : t));
    }

    static pairs(tokens) {
        const out = {};
        for (let i = 0; i + 1 < tokens.length; i += 2) {
            const n = Number(tokens[i + 1]);
            if (Number.isFinite(n)) out[tokens[i].toLowerCase()] = n;
        }
        return out;
    }

    static CONTROL_KEYS() {
        return {
            fader: { keyword: 'Fader', keys: ['value'] },
            encoder: { keyword: 'Encoder', keys: ['value'] },
            customencoder: { keyword: 'CustomEncoder', keys: ['value'] },
            xypad: { keyword: 'XYPad', keys: ['pan', 'tilt'] },
            colormap: { keyword: 'ColorMap', keys: ['r', 'g', 'b', 'w', 'a', 'u'] }
        };
    }

    /* `client` is the remote that sent the line, `history` the UndoHistory. */
    static run(line, { client = '', history = null } = {}) {
        const tokens = CommandEngine.tokenize(line);
        if (!tokens.length) return { ok: false, error: 'empty command' };
        const head = tokens[0].toLowerCase();
        const rest = tokens.slice(1);

        const control = CommandEngine.CONTROL_KEYS()[head];
        if (control) {
            const [locationId, at, ...vals] = rest;
            if (!locationId || !at || at.toLowerCase() !== 'at') return { ok: false, error: `${control.keyword} <location> At …` };
            const all = CommandEngine.pairs(vals);
            const values = {};
            control.keys.forEach(k => { if (all[k] !== undefined) values[k] = all[k]; });
            if (!Object.keys(values).length) return { ok: false, error: `${control.keyword}: no values` };
            Mapping.applyControl(control.keyword, locationId, values);
            return { ok: true };
        }

        switch (head) {
            case 'select': return CommandEngine._select(rest);
            case 'key':
                if (rest[0] === 'undo' || rest[0] === 'redo') return CommandEngine._typed(rest[0], history);
                return Mapping.programmerKey(rest[0]) !== false ? { ok: true } : { ok: false, error: `unknown key "${rest[0]}"` };
            case 'pool': {
                const [poolType, slot, edit] = rest;
                if (!Pools.getType(poolType) || !Number.isFinite(Number(slot))) return { ok: false, error: 'Pool <poolType> <slot> [edit]' };
                if (edit === 'edit') Pools.edit(poolType, Number(slot));
                else Pools.slotPressed(poolType, Number(slot));
                return { ok: true };
            }
            case 'channelset': {
                const [attribute, setName] = rest;
                if (!attribute || !setName) return { ok: false, error: "ChannelSet <attribute> '<set>'" };
                Mapping.channelSet(attribute, setName);
                return { ok: true };
            }
            case 'page': {
                const page = Number(rest[0]);
                if (!Number.isInteger(page) || page < 0) return { ok: false, error: 'Page <number>' };
                if (rest[1] === 'label' || (Pools.armed && Pools.armed.action === 'label')) {
                    Pools.disarm();
                    const names = FGMShowHandler.getShowFile().pageNames || {};
                    Pools.uiRequest && Pools.uiRequest({ action: 'pageLabel', page, name: names[page] || (page === 0 ? 'Menu' : `Page ${page}`) });
                }
                return { ok: true };
            }
            case 'disarm':
                Pools.disarm();
                return { ok: true };
            case 'seq':
            case 'sequence':
                return CommandEngine._sequence(rest, client);
            case 'highlight': {
                const mode = (rest[0] || 'toggle').toLowerCase();
                if (mode === 'on') Programmer.setHighlight(true);
                else if (mode === 'off') Programmer.setHighlight(false);
                else Programmer.toggleHighlight();
                return { ok: true };
            }
            default:
                return CommandEngine._typed(line, history);
        }
    }

    static _typed(line, history) {
        const result = CommandLine.run(line, { history });
        if (!result.ok) Pools.fail(result.error);
        else if (/^\s*(undo|oops|redo)\b/i.test(line)) Pools.info(result.message);
        return result;
    }

    static _sequence(rest, client) {
        const slot = Number(rest[0]);
        const action = (rest[1] || 'go').toLowerCase();
        if (!Number.isInteger(slot) || slot < 1) return { ok: false, error: 'Seq <slot> Go | Back | Pause | Off | Release | Goto <cue> | At <0-100> | Flash on | off' };
        switch (action) {
            case 'go': Playback.go(slot); return { ok: true };
            case 'back': Playback.back(slot); return { ok: true };
            case 'pause': Playback.pause(slot); return { ok: true };
            case 'off': Playback.off(slot); return { ok: true };
            case 'release': Playback.release(slot); return { ok: true };
            case 'goto': {
                const no = Number(rest[2]);
                if (!Number.isFinite(no)) return { ok: false, error: 'Seq <slot> Goto <cue>' };
                Playback.goto(slot, no);
                return { ok: true };
            }
            case 'flash': Playback.flash(slot, (rest[2] || 'on').toLowerCase() !== 'off', client); return { ok: true };
            case 'at':
            case 'master': {
                const level = (rest[2] || '').toLowerCase() === 'full' ? 100 : Number(rest[2]);
                if (!Number.isFinite(level)) return { ok: false, error: 'Seq <slot> At <0-100>' };
                Masters.setSequence(slot, level / 100);
                return { ok: true };
            }
            default:
                return { ok: false, error: `Seq: unknown action "${rest[1]}"` };
        }
    }

    /* 101 = fixture, 101.3 = its third cell. */
    static _refs(tokens) {
        return tokens.map(FixturePatch.cleanRef).filter(ref => ref !== null);
    }

    static _select(rest) {
        const mode = (rest[0] || '').toLowerCase();
        const fids = CommandEngine._refs(rest.slice(1));
        switch (mode) {
            case 'all': Programmer.selectAll(); return { ok: true };
            case 'none':
            case 'clear': Programmer.clearSelection(); return { ok: true };
            case 'next': Programmer.step(1); return { ok: true };
            case 'prev': Programmer.step(-1); return { ok: true };
            case 'toggle':
            case 'add':
            case 'remove':
            case 'replace':
                if (!fids.length) return { ok: false, error: `Select ${mode} <fid …>` };
                Programmer.select(fids, mode);
                return { ok: true };
            default: {
                const direct = CommandEngine._refs(rest);
                if (direct.length) { Programmer.select(direct, 'replace'); return { ok: true }; }
                return { ok: false, error: 'Select toggle|add|remove|replace <fid …> | all | none | next | prev' };
            }
        }
    }
}

module.exports = CommandEngine;
