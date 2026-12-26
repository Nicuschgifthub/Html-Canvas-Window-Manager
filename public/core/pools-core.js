class PoolsCore {
    constructor() {
        this.armed = null;
        this.lastRecalled = {};
        this.message = null;
        this.uiRequest = null;
        this.askedBy = null;
        this.storeOptions = PoolsCore.STORE_OPTIONS;
        this._listeners = [];
    }

    static get STORE_OPTIONS() { return { selectedOnly: false, universal: false, groups: null }; }

    static get SLOT_COLORS() {
        return ['#8b1e1e', '#a0521a', '#8a7a12', '#2f7a2a', '#1a7a6b', '#1f5f9e', '#3a3fa8', '#6d2fa0', '#9c2a72', '#5b4632', '#5a6470', '#c9d1d9'];
    }

    static get TYPES() {
        const T = GLOBAL_TYPES.POOLS.TYPES;
        return [
            { key: T.GROUP, label: 'Groups', short: 'Group', color: '#24465f', featureGroups: null, isGroup: true },
            { key: T.DIMMER, label: 'Dimmer', short: 'Dimmer', color: '#5a4800', featureGroups: ['Dimmer'] },
            { key: T.POSITION, label: 'Position', short: 'Position', color: '#1d3a63', featureGroups: ['Position'] },
            { key: T.COLOR, label: 'Color', short: 'Color', color: '#5b1f4f', featureGroups: ['Color'] },
            { key: T.GOBO, label: 'Gobo', short: 'Gobo', color: '#2d4a22', featureGroups: ['Gobo'] },
            { key: T.BEAM, label: 'Beam', short: 'Beam', color: '#3d2b56', featureGroups: ['Beam', 'Shapers'] },
            { key: T.FOCUS, label: 'Focus', short: 'Focus', color: '#21453f', featureGroups: ['Focus'] },
            { key: T.ALL, label: 'All', short: 'Preset', color: '#4a3a2a', featureGroups: null },
            { key: T.EFFECT, label: 'Effects', short: 'Effect', color: '#352a5a', featureGroups: null, isEffect: true },
            { key: T.SEQUENCE, label: 'Sequences', short: 'Seq', color: '#4a2a1a', featureGroups: null, isSequence: true }
        ];
    }

    get TYPES() { return PoolsCore.TYPES; }

    getType(key) {
        return PoolsCore.TYPES.find(t => t.key === key) || null;
    }

    init() {
        PatchManager.on((event, data) => {
            if (event === 'patchChanged' && data.names) this.rename(data.names);
        });
        Programmer.on((event, data) => {
            if (event === 'values' && data.cleared) { this.lastRecalled = {}; this._changed(); }
        });
    }

    _pools() {
        const show = FGMShowHandler.getShowFile();
        show.memory = show.memory || {};
        const pools = show.memory.pools = show.memory.pools || {};
        PoolsCore.TYPES.forEach(t => { if (!pools[t.key]) pools[t.key] = {}; });
        return pools;
    }

    getPool(poolType) {
        return this._pools()[poolType] || {};
    }

    isEffectPool(poolType) {
        return poolType === GLOBAL_TYPES.POOLS.TYPES.EFFECT;
    }

    isSequencePool(poolType) {
        return poolType === GLOBAL_TYPES.POOLS.TYPES.SEQUENCE;
    }

    getSlot(poolType, slot) {
        if (this.isEffectPool(poolType)) {
            const lead = Effects.preset(slot);
            return lead ? { name: lead.name, effect: lead } : null;
        }
        if (this.isSequencePool(poolType)) {
            const seq = Sequences.get(slot);
            return seq ? { name: seq.name, sequence: seq, slot: Number(slot) } : null;
        }
        return this.getPool(poolType)[String(slot)] || null;
    }

    usedSlots(poolType) {
        if (this.isEffectPool(poolType)) return [...new Set(Effects.list().map(e => e.preset))].filter(Boolean);
        return Object.keys(this.isSequencePool(poolType) ? Sequences.all() : this.getPool(poolType)).map(Number).filter(Boolean);
    }

    rename(names) {
        FixtureGrid.rename(names);
        Object.values(this._pools()).forEach(pool => {
            Object.values(pool).forEach(item => {
                if (item.fids) item.fids = FixturePatch.renamedRefs(item.fids, names);
                if (item.values) item.values = FixturePatch.renamedValues(item.values, names);
                if (item.types) item.types = Object.fromEntries(Object.entries(item.types).map(([k, fid]) => [k, FixturePatch.renamed(fid, names)]).filter(([, fid]) => fid !== null));
            });
        });
        EffectsStore.renameSteps(names);
        Sequences.rename(names);
        Mapping.rename(names);
        if (typeof Playback !== 'undefined') Playback.rename(names);
        Effects.rename(names);
    }

    arm(action) {
        if (this.armed && this.armed.action === action) { this.disarm(); return; }
        this.armed = { action, screen: this.askedBy?.() ?? null };
        this.message = null;
        this._changed();
    }

    disarm() {
        if (!this.armed) return;
        this.armed = null;
        this._changed();
    }

    screenGone(screen) {
        if (this.armed?.screen !== screen) return;
        this.armed.screen = null;
        this._changed();
    }

    slotPressed(poolType, slot) {
        slot = Number(slot);
        const armed = this.armed;
        if (armed && (armed.action === 'move' || armed.action === 'copy')) {
            const { action } = armed;
            if (!armed.from) {
                if (!this.getSlot(poolType, slot)) return this._fail(`${action === 'move' ? 'Move' : 'Copy'}: slot is empty — tap a used slot first`);
                this.armed = { ...armed, from: { pool: poolType, slot } };
                this._changed();
                return;
            }
            this.disarm();
            this[action](armed.from.pool, armed.from.slot, poolType, slot);
            this._changed();
            return;
        }
        if (armed) {
            this.disarm();
            if (armed.action === 'make') this.make(poolType, slot);
            else if (armed.action === 'store') this.store(poolType, slot);
            else if (armed.action === 'delete') this.remove(poolType, slot);
            else if (armed.action === 'label') this.label(poolType, slot);
            else if (armed.action === 'color') this.askColor(poolType, slot);
            else if (armed.action === 'inside') this.inside(poolType, slot);
            this._changed();
            return;
        }
        this.recall(poolType, slot);
        this._changed();
    }

    edit(poolType, slot) {
        this.disarm();
        if (this.getType(poolType)?.isGroup) this.label(poolType, slot);
        else this.inside(poolType, slot);
        this._changed();
    }

    make(poolType, slot) {
        if (this.isSequencePool(poolType)) {
            Sequences.create(slot);
            this._ask({ action: 'openSequence', slot });
            return true;
        }
        if (!this.isEffectPool(poolType)) return this._fail('MAKE creates effects / edits sequences — tap an Effects or Sequences slot');
        const lead = Effects.preset(slot);
        this._ask({ action: 'make', slot, effectId: lead ? lead.id : null });
        return true;
    }

    _recallEffect(slot) {
        const lead = Effects.preset(slot);
        if (!lead) return this._fail(`Effect ${slot} is empty — MAKE + tap to create it`);
        if (!Programmer.selection.length) {
            if (!lead.fids.length) return this._fail(`${lead.name}: select fixtures, then tap the effect`);
            Effects.toggle(lead.id);
            return true;
        }
        const result = Effects.applyToSelection(slot, Programmer.selection);
        const skipped = Programmer.selection.filter(ref => {
            const target = PatchManager.getTarget(ref);
            return !target || !Effects.presetEffects(slot).some(e => EffectsStore.supports(target, e.attribute));
        });
        if (result === 'added' && skipped.length) this._fail(`${lead.name}: ${skipped.length} selected fixture${skipped.length === 1 ? ' has' : 's have'} no ${lead.attribute}`);
        return !!result;
    }

    setStoreOptions(options = {}) {
        const known = PoolsCore.TYPES.filter(t => t.featureGroups).map(t => t.key);
        const groups = Array.isArray(options.groups) ? options.groups.filter(k => known.includes(k)) : null;
        this.storeOptions = {
            selectedOnly: !!options.selectedOnly,
            universal: !!options.universal,
            groups: groups && groups.length && groups.length < known.length ? groups : null
        };
        this._changed();
        return this.storeOptions;
    }

    hasStoreOptions() {
        const { selectedOnly, universal, groups } = this.storeOptions;
        return selectedOnly || universal || !!groups;
    }

    askStoreOptions() {
        this._ask({ action: 'storeOptions' });
    }

    askParked() {
        this._ask({ action: 'parked' });
    }

    entriesFor(poolType = null, options = this.storeOptions) {
        const def = poolType ? this.getType(poolType) : null;
        const allowed = options.groups && options.groups.flatMap(k => this.getType(k).featureGroups);
        return Programmer.getEntries((fixture, channel, entry) => {
            const group = fixture.type.attributes[entry.attribute]?.featureGroup;
            if (def && def.featureGroups && !def.featureGroups.includes(group)) return false;
            if (allowed && !(def && def.featureGroups) && !allowed.includes(group)) return false;
            return !options.selectedOnly || PoolsCore._selectsChannel(fixture, channel);
        });
    }

    static _selectsChannel(fixture, channel) {
        if (Programmer.isSelected(fixture.ref)) return true;
        if (!Programmer.hasSelectedCells(fixture.fid)) return false;
        return fixture.sharedChannels.includes(channel) || fixture.cells.some(c => c.channels.includes(channel) && Programmer.isSelected(c.ref));
    }

    store(poolType, slot, mode = 'ask', options = this.storeOptions) {
        slot = Number(slot);
        const def = this.getType(poolType);
        if (!def) return false;
        if (def.isEffect) return this._fail('Effects are created with MAKE + tap');
        if (def.isSequence) return Sequences.storeCue(slot, null, mode, options) !== false;
        const pool = this._pools()[poolType];
        const existing = pool[String(slot)];
        const merge = !!existing && mode === 'merge';

        if (def.isGroup) {
            if (!Programmer.selection.length) return this._fail('Store group: nothing selected');
            if (existing && mode === 'ask') return this._askStoreMode(def, poolType, slot, existing, options);
            const fids = merge
                ? PatchManager.combineRefs(existing.fids, Programmer.selection, 'add')
                : [...Programmer.selection];
            pool[String(slot)] = { ...PoolsCore._look(existing), name: PoolsCore._cleanName(options.name) || existing?.name || this._groupName(fids), fids };
            this.lastRecalled[poolType] = slot;
            return true;
        }

        const values = this.entriesFor(poolType, options);
        if (!values.length) {
            const limited = Programmer.hasValues() && (options.selectedOnly || options.groups);
            return this._fail(`Store ${def.label}: no ${def.label.toLowerCase()} values in the programmer${limited ? ' that the store options allow' : ''}`);
        }
        if (existing && mode === 'ask') return this._askStoreMode(def, poolType, slot, existing, options);

        const fresh = values.map(v => ({ fid: v.fid, channelKey: v.channelKey, attribute: v.attribute, fnIndex: v.fnIndex, raw: v.raw }));
        const types = merge ? { ...(existing.types || {}) } : {};
        fresh.forEach(v => {
            const f = PatchManager.getFixture(v.fid);
            const k = PoolsCore.typeId(f);
            if (types[k] === undefined) types[k] = v.fid;
        });

        let stored = fresh;
        if (merge) {
            [...new Set(fresh.map(v => v.fid))].forEach(fid => this._takeBorrowed(existing, fid));
            const map = new Map((existing.values || []).map(v => [`${v.fid}\t${v.channelKey}`, v]));
            fresh.forEach(v => map.set(`${v.fid}\t${v.channelKey}`, v));
            stored = [...map.values()];
        }

        const item = { ...PoolsCore._look(existing), name: PoolsCore._cleanName(options.name) || existing?.name || this._autoName(def, values, slot), values: stored, types };
        if (merge && existing.global) item.global = existing.global;
        if (options.universal || (existing && existing.universal)) item.universal = true;
        pool[String(slot)] = item;
        this.lastRecalled[poolType] = slot;
        this._presetEdited(poolType, slot);
        return merge ? 'merge' : 'overwrite';
    }

    static _look(existing) {
        return existing && existing.color ? { color: existing.color } : {};
    }

    static _cleanName(name) {
        return typeof name === 'string' ? name.trim() : '';
    }

    _askStoreMode(def, poolType, slot, existing, options) {
        const asked = this._ask({ action: 'storePreset', pool: poolType, slot, name: existing.name, short: def.short, isGroup: !!def.isGroup, options },
            `${def.short} ${slot} is already used: type Store ${def.short} ${slot} Merge or Overwrite`);
        return asked && 'ask';
    }

    inside(poolType, slot) {
        slot = Number(slot);
        const def = this.getType(poolType);
        if (!def) return false;
        if (def.isSequence) {
            if (!Sequences.get(slot)) return this._fail(`Sequence ${slot} is empty`);
            this._ask({ action: 'openSequence', slot });
            return true;
        }
        if (def.isEffect) {
            const lead = Effects.preset(slot);
            if (!lead) return this._fail(`Effect ${slot} is empty`);
            this._ask({ action: 'make', slot, effectId: lead.id });
            return true;
        }
        const item = this.getSlot(poolType, slot);
        if (!item) return this._fail(`${def.short} ${slot} is empty`);
        if (def.isGroup) return this._fail(`${item.name}: groups hold fixtures only — tap it to select them`);
        this._ask({ action: 'inside', pool: poolType, slot });
        return true;
    }

    static typeId(fixture) {
        return fixture ? `${fixture.typeKey}|${fixture.modeName}` : null;
    }

    fixtureOfType(typeId) {
        return PatchManager.getAllFixtures().find(f => PoolsCore.typeId(f) === typeId) || null;
    }

    _editable(poolType, slot) {
        const def = this.getType(poolType);
        const item = this.getPool(poolType)[String(Number(slot))];
        if (!def || def.isGroup || def.isEffect || def.isSequence || !item || !item.values) throw new Error('Not an attribute preset');
        return item;
    }

    _entryFor(fixture, channelKey, raw) {
        const channel = fixture && fixture.getChannel(channelKey);
        if (!channel) throw new Error(`Channel ${channelKey} does not exist`);
        const max = GDTFParser.maxValue(channel.bytes);
        const value = Math.max(0, Math.min(max, Math.round(Number(raw) || 0)));
        const { fn } = fixture.decodeValue(channel, value);
        const fnIndex = fn ? channel.functions.indexOf(fn) : 0;
        return { channelKey, attribute: fn ? fn.attribute : channel.functions[0]?.attribute, fnIndex, raw: value };
    }

    setPresetValue(poolType, slot, target, channelKey, raw) {
        const item = this._editable(poolType, slot);
        const keys = [].concat(channelKey);
        if (target && target.type) {
            const fixture = this.fixtureOfType(target.type);
            const entries = keys.map(key => this._entryFor(fixture, key, raw));
            item.global = item.global || {};
            item.global[target.type] = [...(item.global[target.type] || []).filter(v => !keys.includes(v.channelKey)), ...entries];
        } else {
            const fid = Number(target && target.fid);
            const entries = keys.map(key => ({ fid, ...this._entryFor(PatchManager.getFixture(fid), key, raw) }));
            this._takeBorrowed(item, fid);
            item.values = [...item.values.filter(v => !(v.fid === fid && keys.includes(v.channelKey))), ...entries];
        }
        this._presetEdited(poolType, slot);
        return true;
    }

    _takeBorrowed(item, fid) {
        if (item.global?.[PoolsCore.typeId(PatchManager.getFixture(fid))] || item.values.some(v => v.fid === fid)) return;
        item.values.push(...this.resolveValues(item, [fid]).map(({ channelKey, attribute, fnIndex, raw }) => ({ fid, channelKey, attribute, fnIndex, raw })));
    }

    updateValues(poolType, slot, entries) {
        const item = this._editable(poolType, slot);
        const plain = ({ channelKey, attribute, fnIndex, raw }) => ({ channelKey, attribute, fnIndex, raw });
        const same = (a, b) => !!a && a.raw === b.raw && a.fnIndex === b.fnIndex;
        const own = (e) => item.values.find(v => v.fid === e.fid && v.channelKey === e.channelKey);

        const rest = entries.filter(e => { const v = own(e); if (v) Object.assign(v, plain(e)); return !v; });
        const shared = new Map();
        rest.forEach(e => {
            const v = item.global?.[PoolsCore.typeId(PatchManager.getFixture(e.fid))]?.find(g => g.channelKey === e.channelKey);
            if (v) shared.set(v, [...(shared.get(v) || []), e]);
        });
        shared.forEach((list, v) => { if (list.every(e => same(e, list[0]))) Object.assign(v, plain(list[0])); });
        rest.forEach(e => {
            if (same(this.resolveValues(item, [e.fid]).find(v => v.channelKey === e.channelKey), e)) return;
            this._takeBorrowed(item, e.fid);
            const v = own(e);
            if (v) Object.assign(v, plain(e)); else item.values.push({ fid: e.fid, ...plain(e) });
        });
        this._presetEdited(poolType, slot);
        return true;
    }

    removePresetValue(poolType, slot, target, channelKey = null) {
        const item = this._editable(poolType, slot);
        const keys = channelKey === null ? null : [].concat(channelKey);
        const hit = (v) => !keys || keys.includes(v.channelKey);
        if (target && target.type) {
            if (!item.global || !item.global[target.type]) return false;
            item.global[target.type] = item.global[target.type].filter(v => !hit(v));
            if (!item.global[target.type].length) delete item.global[target.type];
            if (!Object.keys(item.global).length) delete item.global;
        } else {
            const fid = Number(target && target.fid);
            item.values = item.values.filter(v => !(v.fid === fid && hit(v)));
            if (item.types && !item.values.some(v => v.fid === fid)) {
                Object.keys(item.types).forEach(k => { if (item.types[k] === fid) delete item.types[k]; });
            }
        }
        this._presetEdited(poolType, slot);
        return true;
    }

    presetToGlobal(poolType, slot, fid) {
        const item = this._editable(poolType, slot);
        fid = Number(fid);
        const typeId = PoolsCore.typeId(PatchManager.getFixture(fid));
        const own = item.values.filter(v => v.fid === fid);
        if (!typeId || !own.length) throw new Error(`Fixture ${fid} has no values in this preset`);
        item.global = item.global || {};
        const keep = (item.global[typeId] || []).filter(g => !own.some(v => v.channelKey === g.channelKey));
        item.global[typeId] = [...keep, ...own.map(({ fid: _f, ...v }) => v)];
        item.values = item.values.filter(v => v.fid !== fid);
        if (item.types) delete item.types[typeId];
        this._presetEdited(poolType, slot);
        return true;
    }

    presetToSelective(poolType, slot, typeId, fids = null) {
        const item = this._editable(poolType, slot);
        const global = item.global && item.global[typeId];
        if (!global) throw new Error('No global values for this fixture type');
        const targets = (fids && fids.length ? FixturePatch.fidsOf(fids) : PatchManager.getAllFixtures().map(f => f.fid))
            .filter(fid => PoolsCore.typeId(PatchManager.getFixture(fid)) === typeId);
        if (!targets.length) throw new Error('No patched fixture of this type to take the values');
        targets.forEach(fid => global.forEach(g => {
            if (!item.values.some(v => v.fid === fid && v.channelKey === g.channelKey)) item.values.push({ fid, ...g });
        }));
        if (!fids || !fids.length) {
            delete item.global[typeId];
            if (!Object.keys(item.global).length) delete item.global;
        }
        this._presetEdited(poolType, slot);
        return targets.length;
    }

    addPresetFixtures(poolType, slot, fids) {
        const item = this._editable(poolType, slot);
        let added = 0;
        FixturePatch.fidsOf(fids).forEach(fid => {
            if (item.values.some(v => v.fid === fid)) return;
            const resolved = this.resolveValues(item, [fid]);
            resolved.forEach(v => item.values.push({ fid, channelKey: v.channelKey, attribute: v.attribute, fnIndex: v.fnIndex, raw: v.raw }));
            if (resolved.length) added++;
        });
        if (added) this._presetEdited(poolType, slot);
        return added;
    }

    setUniversal(poolType, slot, on) {
        const item = this._editable(poolType, slot);
        if (on) item.universal = true; else delete item.universal;
        this._presetEdited(poolType, slot);
        return !!on;
    }

    _presetEdited(poolType, slot) {
        this._emit('presetEdited', { pool: poolType, slot: Number(slot) });
        this._changed();
    }

    remove(poolType, slot) {
        if (this.isEffectPool(poolType)) {
            const lead = Effects.preset(slot);
            if (lead) Effects.remove(lead.id);
            return;
        }
        if (this.isSequencePool(poolType)) {
            Sequences.remove(slot);
            return;
        }
        const item = this.getSlot(poolType, slot);
        if (item?.values) {
            Sequences.freezePreset(poolType, slot);
            EffectsStore.freezeSteps(poolType, slot);
            Programmer.relinkPreset(poolType, s => (s === Number(slot) ? null : s));
        }
        delete this._pools()[poolType][String(slot)];
        if (this.lastRecalled[poolType] === slot) delete this.lastRecalled[poolType];
        if (item?.values) this._presetEdited(poolType, slot);
    }

    move(poolType, from, toPool, to) {
        from = Number(from); to = Number(to);
        if (toPool !== poolType) return this._fail('Move: the target must be in the same pool');
        if (!Number.isInteger(to) || to < 1) return this._fail('Move: invalid target slot');
        if (from === to) return false;
        if (!this.getSlot(poolType, from)) return this._fail('Move: slot is empty');

        if (this.isEffectPool(poolType)) {
            const a = Effects.presetEffects(from), b = Effects.presetEffects(to);
            if (a[0]) Effects.update(a[0].id, { preset: to });
            if (b[0]) Effects.update(b[0].id, { preset: from });
            return true;
        }
        if (this.isSequencePool(poolType)) {
            if (Sequences.playbackOf(from) || Sequences.playbackOf(to)) return this._fail('Move: switch the sequence off first');
            const swapped = !!Sequences.get(to);
            Mapping.relinkSequence((s) => (s === from ? to : s === to && swapped ? from : s));
            return Sequences.move(from, to);
        }

        const pool = this._pools()[poolType];
        const a = pool[String(from)], b = pool[String(to)];
        pool[String(to)] = a;
        if (b) pool[String(from)] = b; else delete pool[String(from)];

        const swap = (s) => (s === from ? to : s === to ? (b ? from : s) : s);
        if (this.lastRecalled[poolType] === from || this.lastRecalled[poolType] === to) {
            this.lastRecalled[poolType] = swap(this.lastRecalled[poolType]);
        }
        Sequences.relinkPreset(poolType, swap);
        Programmer.relinkPreset(poolType, swap);
        EffectsStore.relinkSteps(poolType, swap);
        this._presetEdited(poolType, to);
        return true;
    }

    copy(poolType, from, toPool, to) {
        from = Number(from); to = Number(to);
        if (toPool !== poolType) return this._fail('Copy: the target must be in the same pool');
        if (!Number.isInteger(to) || to < 1) return this._fail('Copy: invalid target slot');
        if (from === to) return false;
        const item = this.getSlot(poolType, from);
        if (!item) return this._fail('Copy: slot is empty');
        const used = this.getSlot(poolType, to);
        if (used) return this._fail(`Copy: slot ${to} is used by "${used.name}" — delete it first`);

        if (this.isEffectPool(poolType)) Effects.copyPreset(from, to);
        else if (this.isSequencePool(poolType)) Sequences.copy(from, to);
        else {
            const copy = JSON.parse(JSON.stringify(item));
            copy.name = PoolsCore.copyName(item.name);
            this._pools()[poolType][String(to)] = copy;
        }
        return true;
    }

    static copyName(name) {
        const m = /^(.*) copy(?: (\d+))?$/.exec(name);
        return m ? `${m[1]} copy ${(Number(m[2]) || 1) + 1}` : `${name} copy`;
    }

    colorOf(poolType, slot) {
        const item = this.getSlot(poolType, slot);
        return (item && (item.effect || item.sequence || item).color) || null;
    }

    askColor(poolType, slot) {
        const item = this.getSlot(poolType, slot);
        if (!item) return this._fail('Slot Color: slot is empty');
        this._ask({ action: 'slotColor', pool: poolType, slot, name: item.name, color: this.colorOf(poolType, slot) });
        return true;
    }

    setColor(poolType, slot, color) {
        const item = this.getSlot(poolType, slot);
        if (!item || (color && !/^#[0-9a-f]{6}$/i.test(color))) return false;
        if (item.effect) Effects.update(item.effect.id, { color: color || null });
        else {
            const owner = item.sequence || item;
            if (color) owner.color = color; else delete owner.color;
            if (item.sequence) Sequences.notify();
        }
        this._changed();
        return true;
    }

    label(poolType, slot) {
        const item = this.getSlot(poolType, slot);
        if (!item) return this._fail('Label: slot is empty');
        this._ask({ action: 'label', pool: poolType, slot, name: item.name, short: this.getType(poolType)?.short || 'Slot' });
        return true;
    }

    setLabel(poolType, slot, name) {
        const item = this.getSlot(poolType, slot);
        const text = String(name || '').trim();
        if (!item || !text) return false;
        if (item.effect) Effects.update(item.effect.id, { name: text });
        else if (item.sequence) Sequences.update(slot, { name: text });
        else item.name = text;
        this._changed();
        return true;
    }

    recall(poolType, slot) {
        if (this.isEffectPool(poolType)) return this._recallEffect(slot);
        if (this.isSequencePool(poolType)) {
            if (!Sequences.get(slot)) return this._fail(`Sequence ${slot} is empty — STORE + tap to record a cue`);
            return typeof Playback !== 'undefined' ? Playback.go(slot) : false;
        }
        const item = this.getSlot(poolType, slot);
        if (!item) return false;

        if (item.fids) {
            Programmer.select(item.fids, 'replace');
            this.lastRecalled[poolType] = slot;
            return true;
        }

        if (!Programmer.selection.length) return this._fail(`${item.name}: select fixtures first`);

        const entries = this.resolveValues(item, Programmer.selection);
        if (!entries.length) return this._fail(`${item.name}: not stored for the selected fixtures`);
        this.lastRecalled[poolType] = slot;
        Programmer.applyEntries(entries, { pool: poolType, slot });
        return true;
    }

    static valuesByFid(item) {
        const byFid = new Map();
        item.values.forEach(v => {
            if (!byFid.has(v.fid)) byFid.set(v.fid, []);
            byFid.get(v.fid).push(v);
        });
        return byFid;
    }

    resolveValues(item, fids, byFid = PoolsCore.valuesByFid(item)) {
        if (!fids) return item.values.map(v => ({ ...v }));

        const out = [];
        fids.forEach(ref => {
            const f = PatchManager.getTarget(ref);
            const fid = FixturePatch.fidOf(ref);
            const typeId = PoolsCore.typeId(f);
            const own = byFid.get(fid) || [];
            const global = (item.global && typeId && item.global[typeId]) || [];
            let base = global;
            if (!global.length && !own.length) {
                const donor = item.types && typeId ? item.types[typeId] : undefined;
                base = donor !== undefined ? (byFid.get(donor) || []) : [];
            }
            const merged = new Map(base.map(v => [v.channelKey, v]));
            own.forEach(v => merged.set(v.channelKey, v));
            if (!merged.size && item.universal && f) { out.push(...this._universalEntries(item, f)); return; }
            const mine = f && f.parent ? new Set(f.channels.map(ch => ch.key)) : null;
            merged.forEach(v => { if (!mine || mine.has(v.channelKey)) out.push({ ...v, fid }); });
        });
        return out;
    }

    _universalEntries(item, target) {
        const donors = new Map();
        const add = (fixture, v) => {
            if (!fixture || !fixture.getChannel(v.channelKey)) return;
            if (!donors.has(fixture)) donors.set(fixture, new Map());
            donors.get(fixture).set(v.channelKey, v);
        };
        item.values.forEach(v => add(PatchManager.getFixture(v.fid), v));
        Object.entries(item.global || {}).forEach(([typeId, list]) => list.forEach(v => add(this.fixtureOfType(typeId), v)));
        return this.convertValues(donors, target);
    }

    convertValues(donors, target) {
        const out = new Map();
        const write = (ch, fn, raw) => out.set(ch.key, { fid: target.fid, channelKey: ch.key, attribute: fn.attribute, fnIndex: fn.index, raw });
        const writeAttribute = (attribute, raw) => target.getChannelsForAttribute(attribute).forEach(ch => {
            const fn = target.pickFunction(ch, attribute);
            if (fn) write(ch, fn, raw(fn));
        });
        let color = null;
        const done = new Set();
        donors.forEach((values, fixture) => {
            const isColor = [...values.values()].some(v => VirtualDimmer.isColor(v.attribute) || /^Color(Sub_|\d)/.test(v.attribute));
            if (isColor && !color) {
                const place = [fixture, ...fixture.cells].find(t => ColorMix.systemOf(t) && t.channels.some(ch => values.has(ch.key) && /^Color/.test(values.get(ch.key).attribute)));
                color = place && ColorMix.colorOf(place, (ch) => values.get(ch.key)?.raw ?? ch.default);
            }
            values.forEach((v, key) => {
                const ch = fixture.getChannel(key);
                const fn = ch && ch.functions[v.fnIndex];
                if (!fn || done.has(v.attribute) || /^Color(Add|RGB|Sub)?_|^Color\d$/.test(v.attribute) || !target.hasAttribute(v.attribute)) return;
                done.add(v.attribute);
                if (fn.wheel) {
                    const { set } = fixture.decodeValue(ch, v.raw);
                    target.getChannelsForAttribute(v.attribute).forEach(c => {
                        const hit = set && set.name && c.functions.map(f => ({ f, s: f.sets.find(s => s.name.toLowerCase() === set.name.toLowerCase()) })).find(x => x.s);
                        if (hit) write(c, hit.f, hit.s.dmxFrom);
                    });
                    return;
                }
                const unit = (t) => t.type.attributes[v.attribute]?.physicalUnit || 'None';
                const norm = FixtureProgrammer.normIn(fn, v.raw);
                const physical = FixturePatch.rawToPhysical(fn, v.raw);
                const same = unit(fixture) !== 'None' && unit(fixture) === unit(target);
                writeAttribute(v.attribute, (to) => (same && to.physicalTo !== to.physicalFrom && fn.physicalTo !== fn.physicalFrom
                    ? FixturePatch.physicalToRaw(to, physical) : FixturePatch.normToRaw(to, norm)));
            });
        });
        if (color) {
            const mode = FGMShowHandler.getShowFile().settings?.colorMix || 'direct';
            const levels = ColorMix.levels(target, color, mode);
            if (levels.wheel) {
                const { attribute, set } = levels.wheel;
                target.getChannelsForAttribute(attribute).forEach(ch => {
                    const fn = ch.functions.find(f => f.attribute === attribute && f.sets.some(s => s.name === set));
                    if (fn) write(ch, fn, fn.sets.find(s => s.name === set).dmxFrom);
                });
            } else Object.entries(levels).forEach(([attribute, level]) => writeAttribute(attribute, (fn) => FixturePatch.normToRaw(fn, level)));
        }
        return [...out.values()];
    }

    isActive(poolType, slot) {
        const item = this.getSlot(poolType, slot);
        if (!item) return false;
        if (item.effect) return !!item.effect.running && item.effect.fids.length > 0;
        if (item.sequence) return Sequences.isRunning(slot);
        if (item.fids) {
            const sel = Programmer.selection;
            return sel.length === item.fids.length && item.fids.every((f, i) => sel[i] === f);
        }
        return this.lastRecalled[poolType] === slot && Programmer.hasValues();
    }

    _groupName(fids) {
        const fixtures = fids.map(ref => PatchManager.getTarget(ref)).filter(Boolean);
        const types = [...new Set(fixtures.map(f => f.type.shortName || f.type.name))];
        const range = fids.length > 1 ? `${fids[0]}-${fids[fids.length - 1]}` : String(fids[0]);
        return types.length === 1 ? `${types[0]} ${range}` : `Mixed ${range}`;
    }

    _autoName(def, values, slot) {
        const names = new Set();
        values.forEach(e => {
            const f = PatchManager.getFixture(e.fid);
            const ch = f?.getChannel(e.channelKey);
            if (!ch) return;
            const { set } = f.decodeValue(ch, e.raw);
            if (set && set.name) names.add(set.name.replace(/\s*-\s*Positioning$/i, ''));
        });
        if (names.size === 1 && (def.key === GLOBAL_TYPES.POOLS.TYPES.COLOR || def.key === GLOBAL_TYPES.POOLS.TYPES.GOBO)) {
            return [...names][0];
        }
        return `${def.short} ${slot}`;
    }

    _fail(message) {
        this.message = { text: message, ok: false, until: Date.now() + 4000 };
        console.warn(`Pools: ${message}`);
        this._changed();
        return false;
    }

    fail(message) {
        return this._fail(message);
    }

    info(message) {
        this.message = { text: message, ok: true, until: Date.now() + 4000 };
        this._changed();
    }

    notify() {
        this._changed();
    }

    currentMessage() {
        return this.message && Date.now() < this.message.until ? this.message.text : null;
    }

    _ask(request, otherwise = 'This needs a screen: do it in the browser') {
        if (typeof this.uiRequest !== 'function' || this.uiRequest(request) !== false) return true;
        return this._fail(otherwise);
    }

    runtimeJSON() {
        const left = this.message ? this.message.until - Date.now() : 0;
        return {
            armed: this.armed,
            lastRecalled: this.lastRecalled,
            storeOptions: this.storeOptions,
            message: left > 0 ? { text: this.message.text, ok: this.message.ok, ms: left } : null
        };
    }

    hydrateRuntime(rt = {}) {
        this.armed = rt.armed || null;
        this.lastRecalled = rt.lastRecalled || {};
        this.storeOptions = rt.storeOptions || PoolsCore.STORE_OPTIONS;
        this.message = rt.message ? { text: rt.message.text, ok: rt.message.ok, until: Date.now() + rt.message.ms } : null;
        this._emit('runtime', {});
    }

    resetRuntime() {
        this.armed = null;
        this.lastRecalled = {};
        this.message = null;
        this.storeOptions = PoolsCore.STORE_OPTIONS;
        this._changed();
    }

    _changed() {
        this._emit('changed', {});
    }

    on(callback) {
        this._listeners.push(callback);
        return () => { this._listeners = this._listeners.filter(l => l !== callback); };
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('Pools listener error:', e); }
        });
    }
}

const Pools = new PoolsCore();
globalThis.Pools = Pools;
globalThis.PoolsCore = PoolsCore;
if (typeof module !== 'undefined') module.exports = Pools;
