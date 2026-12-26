class PatchTools {
    static get STAGE_KEYS() { return ['x', 'y', 'z', 'rx', 'ry', 'rz']; }

    static cleanStage(stage) {
        if (!stage || typeof stage !== 'object') return null;
        const out = {};
        PatchTools.STAGE_KEYS.forEach(k => { const n = Number(stage[k]); out[k] = Number.isFinite(n) ? Math.round(Math.max(-1000, Math.min(1000, n)) * 1000) / 1000 : 0; });
        return out;
    }

    static _sameFunction(from, to, value) {
        const a = from.getChannel(value.channelKey), b = to.getChannel(value.channelKey);
        const x = a && a.functions[value.fnIndex], y = b && b.functions[value.fnIndex];
        return !!(x && y && a.bytes === b.bytes && x.attribute === y.attribute && x.dmxFrom === y.dmxFrom && x.dmxTo === y.dmxTo);
    }

    static convertValues(from, to, values) {
        if (!values.length) return [];
        const out = new Map();
        const put = (list) => list.forEach(v => out.set(v.channelKey, v));
        const mapOf = (list) => new Map(list.map(v => [v.channelKey, v]));
        const exact = from.typeKey === to.typeKey && values.every(v => PatchTools._sameFunction(from, to, v));
        if (exact) return values.map(v => ({ ...v }));

        put(Pools.convertValues(new Map([[from, mapOf(values)]]), to));
        if (from.cells.length && to.cells.length) from.cells.forEach((cell, i) => {
            const target = to.cells[i];
            const own = new Set(cell.channels.map(ch => ch.key));
            const mine = values.filter(v => own.has(v.channelKey));
            if (target && mine.length) put(Pools.convertValues(new Map([[cell, mapOf(mine)]]), target));
        });
        if (from.typeKey === to.typeKey) values.filter(v => PatchTools._sameFunction(from, to, v)).forEach(v => out.set(v.channelKey, { ...v }));
        return [...out.values()].map(({ fid, ...v }) => v);
    }

    static _refs(refs, from, to) {
        const out = [];
        refs.forEach(ref => {
            const r = FixturePatch.parseRef(ref);
            const next = !r || r.fid !== from.fid || r.cell === null || r.cell <= to.cells.length ? ref : (to.cells.length ? null : from.fid);
            if (next !== null && !out.includes(next)) out.push(next);
        });
        return out;
    }

    static _eachPreset(change) {
        const pools = Pools._pools();
        Object.values(pools).forEach(pool => Object.values(pool).forEach(change));
    }

    static _eachCue(change) {
        Sequences.list().forEach(({ sequence }) => (sequence.cues || []).forEach(change));
    }

    static convertData(from, to) {
        const fid = from.fid;
        const convert = (values) => PatchTools.convertValues(from, to, values);
        const programmed = Programmer._values.get(fid);
        if (programmed) {
            const values = [...programmed].map(([channelKey, e]) => ({ channelKey, ...e }));
            const src = values.find(v => v.src)?.src;
            Programmer._values.set(fid, new Map(convert(values).map(({ channelKey, ...e }) => [channelKey, { attribute: e.attribute, fnIndex: e.fnIndex, raw: e.raw, ...(e.src || src ? { src: e.src || src } : {}) }])));
        }

        Park.convert(fid, convert);

        const oldType = PoolsCore.typeId(from), newType = PoolsCore.typeId(to);
        PatchTools._eachPreset(item => {
            if (Array.isArray(item.fids)) item.fids = PatchTools._refs(item.fids, from, to);
            if (!Array.isArray(item.values)) return;
            const mine = item.values.filter(v => v.fid === fid);
            if (mine.length) item.values = [...item.values.filter(v => v.fid !== fid), ...convert(mine).map(v => ({ fid, ...v }))];
            const global = item.global && item.global[oldType];
            if (global && newType !== oldType && !item.global[newType]) item.global[newType] = convert(global);
            if (item.types && item.types[oldType] === fid) {
                PatchTools._passOn(item, oldType, from, mine);
                if (item.types[newType] === undefined && mine.length) item.types[newType] = fid;
            }
        });

        PatchTools._eachCue(cue => {
            const mine = (cue.values || []).filter(v => v.fid === fid);
            if (mine.length) cue.values = [...cue.values.filter(v => v.fid !== fid), ...convert(mine).map(v => ({ fid, ...v }))];
            (cue.links || []).forEach(l => { if (l.fid === fid) l.values = convert(l.values); });
            cue.effects = (cue.effects || []).map(e => PatchTools._withRefs(e, PatchTools._refs(e.fids, from, to)));
            if (cue.spread?.refs) cue.spread.refs = PatchTools._refs(cue.spread.refs, from, to);
        });
        Effects.list().forEach(e => Object.assign(e, PatchTools._withRefs(e, PatchTools._refs(e.fids, from, to))));
    }

    static _leaving = new Set();

    static _passOn(item, typeId, from, values) {
        delete item.types[typeId];
        const next = values.length && PatchManager.getAllFixtures().find(f => f.fid !== from.fid && !PatchTools._leaving.has(f.fid)
            && PoolsCore.typeId(f) === typeId && !item.values.some(v => v.fid === f.fid));
        if (!next) return;
        item.types[typeId] = next.fid;
        item.values.push(...values.map(v => ({ ...v, fid: next.fid })));
    }

    static _withRefs(effect, refs) {
        return refs.length === effect.fids.length && refs.every((r, i) => r === effect.fids[i]) ? effect : SequencesCore._withFixtures(effect, refs);
    }

    static _changed() {
        Pools.notify();
        Effects.notify();
        Sequences.notify();
        if (typeof Playback !== 'undefined') Playback.refresh();
    }

    static get CHANGES() { return ['invertPan', 'invertTilt', 'stage']; }

    change(fids, changes) {
        const list = FixturePatch.fidsOf([].concat(fids)).filter(fid => PatchManager.getFixture(fid));
        const wanted = Object.fromEntries(Object.entries(changes || {}).filter(([key]) => PatchTools.CHANGES.includes(key)));
        if (list.length) PatchManager.place(list.map(fid => ({ fid, ...wanted })));
        return list.length;
    }

    swapType(fids, typeKey, modeName = null) {
        const list = FixturePatch.fidsOf([].concat(fids)).filter(fid => PatchManager.getFixture(fid));
        if (!PatchManager.getType(typeKey)) throw new Error(`Unknown fixture type "${typeKey}"`);
        const moved = [];
        PatchTools._leaving = new Set(list);
        list.forEach(fid => {
            const f = PatchManager.updateFixture(fid, { typeKey, modeName });
            if (!f.outside && !PatchManager.findCollisions(f).length) return;
            PatchManager.updateFixture(fid, PatchManager.nextFreeAddress(f.size));
            moved.push(fid);
        });
        PatchTools._leaving.clear();
        return { count: list.length, moved };
    }

    copyData(from, to) {
        if (Array.isArray(to)) return to.filter(fid => this.copyData(from, fid)).length;
        const [a, b] = [PatchManager.getFixture(from), PatchManager.getFixture(to)];
        if (!a || !b || a === b) return false;
        const convert = (values) => PatchTools.convertValues(a, b, values);
        const names = new Map([[a.fid, b.fid]]);
        const place = (list) => {
            const mine = list.filter(ref => FixturePatch.fidOf(ref) === a.fid).map(ref => FixturePatch.renamed(ref, names)).filter(ref => PatchManager.getTarget(ref));
            return mine.length ? PatchManager.combineRefs(list, mine, 'add') : list;
        };

        PatchTools._eachPreset(item => {
            if (Array.isArray(item.fids)) item.fids = place(item.fids);
            const mine = (item.values || []).filter(v => v.fid === a.fid);
            if (mine.length) item.values = [...item.values.filter(v => v.fid !== b.fid), ...convert(mine).map(v => ({ ...v, fid: b.fid }))];
        });
        PatchTools._eachCue(cue => {
            const values = (cue.values || []).filter(v => v.fid === a.fid);
            const links = (cue.links || []).filter(l => l.fid === a.fid);
            if (values.length || links.length) {
                cue.values = [...(cue.values || []).filter(v => v.fid !== b.fid), ...convert(values).map(v => ({ ...v, fid: b.fid }))];
                cue.links = [...(cue.links || []).filter(l => l.fid !== b.fid), ...links.map(l => ({ ...l, fid: b.fid, values: convert(l.values) }))];
            }
            cue.effects = (cue.effects || []).map(e => PatchTools._withRefs(e, place(e.fids)));
            if (cue.spread?.refs) cue.spread.refs = place(cue.spread.refs);
        });
        Effects.list().forEach(e => Object.assign(e, PatchTools._withRefs(e, place(e.fids))));
        EffectsStore.copySteps(a.fid, b.fid);
        PatchTools._changed();
        return true;
    }

    clone(fids, { count = 1, fid = null, universe = null, address = null, data = true } = {}) {
        const originals = FixturePatch.fidsOf([].concat(fids)).map(f => PatchManager.getFixture(f)).filter(Boolean);
        if (!originals.length) throw new Error('Clone: no lights');
        const n = Math.max(1, Math.min(512, Math.round(Number(count) || 1)));
        if (originals.length * n > 1000) throw new Error('Clone: more than 1000 lights at once');
        let next = Number(fid) || PatchManager.nextFreeFid();
        let at = universe && address ? { universe: Number(universe), address: Number(address) } : null;
        const made = [], errors = [];
        for (let i = 0; i < n; i++) originals.forEach(original => {
            const base = String(original.name).replace(/ \d+$/, '');
            const result = PatchManager.patch({
                typeKey: original.typeKey, modeName: original.modeName, count: 1, fid: next, ...(at || {}),
                name: `${base} ${PatchManager._highestNameNumber(base) + 1}`
            });
            const copy = result.fixtures[0];
            errors.push(...result.errors);
            made.push([original.fid, copy.fid]);
            if (original.invertPan || original.invertTilt) PatchManager.updateFixture(copy.fid, { invertPan: original.invertPan, invertTilt: original.invertTilt });
            next = copy.fid + 1;
            at = copy.end;
        });
        if (data) made.forEach(([a, b]) => this.copyData(a, b));
        return { fids: made.map(([, b]) => b), errors };
    }

    renumber(fids, first) {
        const list = FixturePatch.fidsOf([].concat(fids)).filter(fid => PatchManager.getFixture(fid));
        const start = Number(first);
        if (!list.length) throw new Error('Renumber: no lights');
        if (!Number.isInteger(start) || start < 1 || start + list.length > 100000) throw new Error('Renumber: the first number has to be 1 or more');
        const wanted = list.map((fid, i) => [fid, start + i]);
        const taken = wanted.map(([, to]) => to).filter(to => PatchManager.getFixture(to) && !list.includes(to));
        if (taken.length) throw new Error(`Renumber: FID ${taken.slice(0, 5).join(', ')}${taken.length > 5 ? ' …' : ''} already used by another light`);
        const moves = wanted.filter(([from, to]) => from !== to);
        if (moves.length) PatchManager.renumber(moves);
        return moves.length;
    }

    importRig(lights, { mode = 'merge' } = {}) {
        const list = (Array.isArray(lights) ? lights : []).slice(0, 10000);
        const before = new Map(PatchManager.getAllFixtures().map(f => [f.fid, JSON.stringify(f.toJSON())]));
        const none = { added: 0, updated: 0, removed: 0, renumbered: [], unpatched: [], overlaps: [], outside: [] };
        const changed = (fids) => fids.filter(fid => before.has(fid) && before.get(fid) !== JSON.stringify(PatchManager.getFixture(fid).toJSON())).length;
        if (mode === 'places') {
            this.setPlaces(list);
            return { ...none, updated: changed(list.map(l => Number(l.fid))) };
        }

        const missing = list.find(l => !PatchManager.getType(l.typeKey));
        if (missing) throw new Error(`Unknown fixture type "${missing.typeKey}"`);
        const number = (l) => (Number.isInteger(l.fid) && l.fid > 0 && l.fid < 100000 ? l.fid : null);
        const taken = new Set([...list.map(number).filter(Boolean), ...before.keys()]);
        const used = new Set();
        const renumbered = [];
        let free = 1;
        const entries = list.map(l => {
            let fid = number(l);
            if (!fid || used.has(fid)) {
                while (taken.has(free)) free++;
                fid = free;
                taken.add(fid);
                renumbered.push(fid);
            }
            used.add(fid);
            const own = FixturePatch.isUniverse(l.universe) && FixturePatch.isAddress(l.address) ? { universe: Number(l.universe), address: Number(l.address) } : {};
            const type = PatchManager.getType(l.typeKey);
            return {
                fid, name: String(l.name || '').trim().slice(0, 80) || `${type.shortName || type.name} ${fid}`, typeKey: l.typeKey, modeName: l.modeName, ...own, breakStarts: l.breakStarts || null,
                stage: PatchTools.cleanStage(l.stage), invertPan: !!l.invertPan, invertTilt: !!l.invertTilt
            };
        });
        const { removed, unpatched } = PatchManager.place(entries, { only: mode === 'replace' });
        const fids = entries.map(e => e.fid);
        const overlaps = PatchManager.overlappingFids();
        return {
            added: fids.filter(fid => !before.has(fid)).length, updated: changed(fids), removed: removed.length,
            renumbered, unpatched, overlaps: fids.filter(fid => overlaps.has(fid)).sort((a, b) => a - b),
            outside: fids.filter(fid => PatchManager.getFixture(fid).outside).sort((a, b) => a - b)
        };
    }

    setStage(fids, changes) {
        FixturePatch.fidsOf([].concat(fids)).forEach(fid => {
            const f = PatchManager.getFixture(fid);
            if (f) PatchManager.updateFixture(fid, { stage: PatchTools.cleanStage({ ...(f.stage || {}), ...changes }) });
        });
    }

    setPlaces(entries) {
        const list = (Array.isArray(entries) ? entries : []).filter(e => e && PatchManager.getFixture(Number(e.fid)));
        if (list.length) PatchManager.place(list.map(e => ({ fid: Number(e.fid), stage: PatchTools.cleanStage(e.stage) })));
        return list.length;
    }

    lineUp(fids, from, to) {
        const list = FixturePatch.fidsOf([].concat(fids)).filter(fid => PatchManager.getFixture(fid));
        list.forEach((fid, i) => {
            const t = list.length > 1 ? i / (list.length - 1) : 0.5;
            const at = Object.fromEntries(['x', 'y', 'z'].map(k => [k, (Number(from[k]) || 0) + ((Number(to[k]) || 0) - (Number(from[k]) || 0)) * t]));
            this.setStage(fid, at);
        });
        return list.length;
    }
}

const patchTools = new PatchTools();
if (globalThis.CONSOLE_AUTHORITY) {
    PatchManager.onSwap = (from, to) => {
        PatchTools.convertData(from, to);
        return () => PatchTools._changed();
    };
}
globalThis.PatchTools = patchTools;
globalThis.PatchToolsClass = PatchTools;
if (typeof module !== 'undefined') module.exports = patchTools;
