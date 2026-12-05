/*
 * PoolsCore (global `Pools`): the Groups and attribute preset pools plus the
 * armed Store / Make / Delete / Label / Move actions. Runs on the console
 * server, the webpage holds a copy.
 */

class PoolsCore {
    constructor() {
        this.armed = null;
        this.lastRecalled = {};
        this.message = null;
        this.uiRequest = null;
        this._listeners = [];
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
            if (event === 'patchChanged' && data.previousFid !== undefined && data.updated !== undefined && data.previousFid !== data.updated) {
                this.renameFid(data.previousFid, data.updated);
            }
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

    highestSlot(poolType) {
        if (this.isEffectPool(poolType)) return Effects.highestPreset();
        if (this.isSequencePool(poolType)) return Sequences.highestSlot();
        return Object.keys(this.getPool(poolType)).reduce((n, k) => Math.max(n, Number(k) || 0), 0);
    }

    renameFid(oldFid, newFid) {
        Object.values(this._pools()).forEach(pool => {
            Object.values(pool).forEach(item => {
                if (item.fids) item.fids = item.fids.map(f => f === oldFid ? newFid : f);
                if (item.values) item.values.forEach(v => { if (v.fid === oldFid) v.fid = newFid; });
                if (item.types) Object.keys(item.types).forEach(k => { if (item.types[k] === oldFid) item.types[k] = newFid; });
            });
        });
        Effects.renameFid(oldFid, newFid);
        Sequences.renameFid(oldFid, newFid);
    }

    arm(action) {
        if (this.armed && this.armed.action === action) { this.disarm(); return; }
        this.armed = { action };
        this.message = null;
        this._changed();
    }

    disarm() {
        if (!this.armed) return;
        this.armed = null;
        this._changed();
    }

    slotPressed(poolType, slot) {
        slot = Number(slot);
        const armed = this.armed;
        if (armed && armed.action === 'move') {
            if (!armed.from) {
                if (!this.getSlot(poolType, slot)) return this._fail('Move: slot is empty — tap a used slot first');
                this.armed = { action: 'move', from: { pool: poolType, slot } };
                this._changed();
                return;
            }
            this.disarm();
            this.move(armed.from.pool, armed.from.slot, poolType, slot);
            this._changed();
            return;
        }
        if (armed) {
            this.disarm();
            if (armed.action === 'make') this.make(poolType, slot);
            else if (armed.action === 'store') this.store(poolType, slot);
            else if (armed.action === 'delete') this.remove(poolType, slot);
            else if (armed.action === 'label') this.label(poolType, slot);
            this._changed();
            return;
        }
        this.recall(poolType, slot);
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
        const skipped = Programmer.selection.filter(fid => !Effects.presetEffects(slot).some(e => PatchManager.getFixture(fid)?.hasAttribute(e.attribute)));
        if (result === 'added' && skipped.length) this._fail(`${lead.name}: ${skipped.length} selected fixture${skipped.length === 1 ? ' has' : 's have'} no ${lead.attribute}`);
        return !!result;
    }

    entriesFor(poolType) {
        const def = this.getType(poolType);
        return Programmer.getEntries((fixture, channel, entry) => {
            if (!def.featureGroups) return true;
            const group = fixture.type.attributes[entry.attribute]?.featureGroup;
            return def.featureGroups.includes(group);
        });
    }

    store(poolType, slot) {
        const def = this.getType(poolType);
        if (!def) return false;
        if (def.isEffect) return this._fail('Effects are created with MAKE + tap');
        if (def.isSequence) return Sequences.storeCue(slot, null, 'ask') !== false;
        const pool = this._pools()[poolType];
        const existing = pool[String(slot)];

        if (def.isGroup) {
            if (!Programmer.selection.length) return this._fail('Store group: nothing selected');
            pool[String(slot)] = {
                name: existing?.name || this._groupName(Programmer.selection),
                fids: [...Programmer.selection]
            };
            this.lastRecalled[poolType] = slot;
            return true;
        }

        const values = this.entriesFor(poolType);
        if (!values.length) return this._fail(`Store ${def.label}: no ${def.label.toLowerCase()} values in the programmer`);

        const types = {};
        values.forEach(v => {
            const f = PatchManager.getFixture(v.fid);
            const k = `${f.typeKey}|${f.modeName}`;
            if (types[k] === undefined) types[k] = v.fid;
        });

        pool[String(slot)] = {
            name: existing?.name || this._autoName(def, values, slot),
            values: values.map(v => ({ fid: v.fid, channelKey: v.channelKey, attribute: v.attribute, fnIndex: v.fnIndex, raw: v.raw })),
            types
        };
        this.lastRecalled[poolType] = slot;
        return true;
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
        delete this._pools()[poolType][String(slot)];
        if (this.lastRecalled[poolType] === slot) delete this.lastRecalled[poolType];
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
        if (typeof Sequences !== 'undefined' && Sequences.relinkPreset) Sequences.relinkPreset(poolType, swap);
        if (typeof Programmer !== 'undefined' && Programmer.relinkPreset) Programmer.relinkPreset(poolType, swap);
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

    resolveValues(item, fids) {
        if (!fids) return item.values.map(v => ({ ...v }));

        const byFid = new Map();
        item.values.forEach(v => {
            if (!byFid.has(v.fid)) byFid.set(v.fid, []);
            byFid.get(v.fid).push(v);
        });

        const out = [];
        fids.forEach(fid => {
            let own = byFid.get(fid);
            if (!own) {
                const f = PatchManager.getFixture(fid);
                const ref = f && item.types ? item.types[`${f.typeKey}|${f.modeName}`] : undefined;
                own = ref !== undefined ? byFid.get(ref) : null;
            }
            if (own) own.forEach(v => out.push({ ...v, fid }));
        });
        return out;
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
        const fixtures = fids.map(fid => PatchManager.getFixture(fid)).filter(Boolean);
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
        this.message = { text: message, until: Date.now() + 4000 };
        console.warn(`Pools: ${message}`);
        this._changed();
        return false;
    }

    fail(message) {
        return this._fail(message);
    }

    currentMessage() {
        return this.message && Date.now() < this.message.until ? this.message.text : null;
    }

    _ask(request) {
        if (typeof this.uiRequest === 'function') this.uiRequest(request);
    }

    runtimeJSON() {
        const left = this.message ? this.message.until - Date.now() : 0;
        return {
            armed: this.armed,
            lastRecalled: this.lastRecalled,
            message: left > 0 ? { text: this.message.text, ms: left } : null
        };
    }

    hydrateRuntime(rt = {}) {
        this.armed = rt.armed || null;
        this.lastRecalled = rt.lastRecalled || {};
        this.message = rt.message ? { text: rt.message.text, until: Date.now() + rt.message.ms } : null;
        this._emit('runtime', {});
    }

    resetRuntime() {
        this.armed = null;
        this.lastRecalled = {};
        this.message = null;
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
