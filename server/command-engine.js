/**
 * CommandEngine — runs the command lines the remotes send for control surface
 * input. A line is what a user did, the server decides what it means
 * (assignments in Mapping, pools in Pools, the programmer).
 *
 *   Fader 1.003 At value 0.75                  0..1   (also Encoder / CustomEncoder)
 *   XYPad 1.006 At pan 0.5 tilt 0.25           0..1
 *   ColorMap 1.007 At r 255 g 0 b 0 w 0 a 0 u 0  0..255
 *   Select toggle 101 | add 101 102 | remove 101 | replace 101 102
 *   Select all | none | next | prev
 *   Key store | make | delete | label | move | selectAll | clearSelection | clear | highlight | next | prev
 *   Pool pool_type_color 5                     tap on a pool slot (recall, or the armed STORE / …)
 *   ChannelSet Gobo1 'Gobo 3'                  named channel set on the selection
 *   Page 3                                     tap on a page button — only does something while
 *                                              LABEL is armed (asks that remote for the page name);
 *                                              switching pages is local to each remote
 *   Disarm                                     cancel an armed STORE / MAKE / DELETE / LABEL / MOVE
 *   Highlight [on | off | toggle]
 *   Clear                                      same as Key clear
 *   Seq 1 Go | Back | Pause | Off | Release    sequence playback (Seq = Sequence)
 *   Seq 1 Goto 3.5
 *   Store Seq 1 [Cue 3] [merge | overwrite]    programmer → cue (no cue = append, existing cue
 *                                              without merge / overwrite → the remote asks)
 *
 * Keywords are case-insensitive. Quoted tokens ('…' or "…") keep spaces.
 */
class CommandEngine {

    static tokenize(line) {
        const tokens = String(line || '').match(/'[^']*'|"[^"]*"|[^\s]+/g) || [];
        return tokens.map(t => (/^(['"]).*\1$/.test(t) ? t.slice(1, -1) : t));
    }

    /** "At value 0.5" / "At pan 0.1 tilt 0.2" → { value: 0.5 } / { pan: 0.1, tilt: 0.2 } */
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

    /** Run one line. Returns { ok: true } or { ok: false, error }. */
    static run(line) {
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
                return Mapping.programmerKey(rest[0]) ? { ok: true } : { ok: false, error: `unknown key "${rest[0]}"` };
            case 'clear':
                Mapping.programmerKey('clear');
                return { ok: true };
            case 'pool': {
                const [poolType, slot] = rest;
                if (!Pools.getType(poolType) || !Number.isFinite(Number(slot))) return { ok: false, error: 'Pool <poolType> <slot>' };
                Pools.slotPressed(poolType, Number(slot));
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
                if (Pools.armed && Pools.armed.action === 'label') {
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
                return CommandEngine._sequence(rest);
            case 'store':
                return CommandEngine._store(rest);
            case 'highlight': {
                const mode = (rest[0] || 'toggle').toLowerCase();
                if (mode === 'on') Programmer.setHighlight(true);
                else if (mode === 'off') Programmer.setHighlight(false);
                else Programmer.toggleHighlight();
                return { ok: true };
            }
            default:
                return { ok: false, error: `unknown command "${tokens[0]}"` };
        }
    }

    /** Seq <slot> Go | Back | Pause | Off | Release | Goto <cue> */
    static _sequence(rest) {
        const slot = Number(rest[0]);
        const action = (rest[1] || 'go').toLowerCase();
        if (!Number.isInteger(slot) || slot < 1) return { ok: false, error: 'Seq <slot> Go | Back | Pause | Off | Release | Goto <cue>' };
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
            default:
                return { ok: false, error: `Seq: unknown action "${rest[1]}"` };
        }
    }

    /** Store Seq <slot> [Cue <no>] [merge | overwrite] */
    static _store(rest) {
        const words = rest.map(t => t.toLowerCase());
        if (words[0] !== 'seq' && words[0] !== 'sequence') return { ok: false, error: 'Store Seq <slot> [Cue <no>] [merge | overwrite]' };
        const slot = Number(rest[1]);
        if (!Number.isInteger(slot) || slot < 1) return { ok: false, error: 'Store Seq <slot>' };
        const cueAt = words.indexOf('cue');
        const no = cueAt > -1 ? Number(rest[cueAt + 1]) : null;
        if (cueAt > -1 && !Number.isFinite(no)) return { ok: false, error: 'Store Seq <slot> Cue <no>' };
        const mode = words.includes('merge') ? 'merge' : words.includes('overwrite') ? 'overwrite' : 'ask';
        Pools.disarm();
        Sequences.storeCue(slot, no, mode);
        return { ok: true };
    }

    static _select(rest) {
        const mode = (rest[0] || '').toLowerCase();
        const fids = rest.slice(1).map(Number).filter(Number.isFinite);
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
                // "Select 101 102" = replace
                const direct = rest.map(Number).filter(Number.isFinite);
                if (direct.length) { Programmer.select(direct, 'replace'); return { ok: true }; }
                return { ok: false, error: 'Select toggle|add|remove|replace <fid …> | all | none | next | prev' };
            }
        }
    }
}

module.exports = CommandEngine;
