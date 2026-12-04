/**
 * FGMPools — the webpage side of the pools (Groups, presets, Effects).
 *
 * The pools and the armed Store / Make / Delete / Label / Move action live on the
 * console server (PoolsCore, global `Pools` — the workflow is described
 * there). This class:
 *   - sends taps on pool slots as command lines ("Pool pool_type_color 5")
 *   - reads the server's copy for the tiles (names, colours, active state)
 *   - flashes the armed key and shows the server's short messages
 *   - opens the dialogs the server asks for (LABEL → name, MAKE → effect template)
 */
class FGMPools {

    static get TYPES() {
        return PoolsCore.TYPES;
    }

    static getType(key) {
        return Pools.getType(key);
    }

    static _flashTimer = null;
    static _messageTimer = null;

    static init() {
        Pools.on((event) => {
            if (event === 'runtime') this._onRuntime();
        });
        ConsoleLink.on((event, request) => {
            if (event === 'ui' && request) this._onServerRequest(request);
        });
    }

    // ── state from the server ────────────────────────────────────────────

    static get armed() {
        return Pools.armed;
    }

    static _onRuntime() {
        // the armed key flashes while the server waits for a slot
        if (Pools.armed && !this._flashTimer) {
            this._flashTimer = setInterval(() => { if (typeof HCWRender !== 'undefined') HCWRender.updateFrame(); }, 150);
        } else if (!Pools.armed && this._flashTimer) {
            clearInterval(this._flashTimer);
            this._flashTimer = null;
        }
        // take the message tag off when it runs out
        clearTimeout(this._messageTimer);
        if (Pools.message) {
            this._messageTimer = setTimeout(() => FGMMapping.refreshAll(false), Math.max(0, Pools.message.until - Date.now()) + 50);
        }
    }

    // ── input ────────────────────────────────────────────────────────────

    static arm(action) {
        ConsoleLink.command(`Key ${action}`);
    }

    static disarm() {
        ConsoleLink.command('Disarm');
    }

    static slotPressed({ pool, slot }) {
        ConsoleLink.command(`Pool ${pool} ${Number(slot)}`);
    }

    /** Show a message right here (things the server never sees, e.g. a dialog was cancelled). */
    static _fail(message) {
        Pools.message = { text: message, until: Date.now() + 4000 };
        console.warn(`Pools: ${message}`);
        FGMMapping.refreshAll(false);
        this._onRuntime();
        return false;
    }

    // ── dialogs the server asks for ──────────────────────────────────────

    static async _onServerRequest(request) {
        try {
            if (request.action === 'label') await this._label(request);
            else if (request.action === 'pageLabel') await this._pageLabel(request);
            else if (request.action === 'make') await this._make(request);
            else if (request.action === 'storeCue') await FGMSequences.askStoreMode(request);
            else if (request.action === 'openSequence') await FGMSequences.openModal({ slot: request.slot });
        } catch (e) {
            console.error('Pool dialog:', e);
        }
    }

    static async _label({ pool, slot, name, short }) {
        const value = await FGMModal.input({
            label: `Name of ${short || 'slot'} ${slot}`,
            initial: name,
            verify: (v) => String(v).trim() ? { valid: true, infoText: '' } : { valid: false, infoText: 'Empty' }
        });
        FGMShowHandler.setPageCursor();
        if (value !== null) await Pools.setLabel(pool, slot, String(value).trim());
    }

    static async _pageLabel({ page, name }) {
        const value = await FGMModal.input({
            label: `Name of page ${page} (empty = default)`,
            initial: name,
            verify: (v) => String(v).trim().length <= 40 ? { valid: true, infoText: '' } : { valid: false, infoText: 'Max 40 characters' }
        });
        FGMShowHandler.setPageCursor();
        if (value !== null) await ConsoleLink.Show.setPageName(page, String(value).trim());
    }

    /** MAKE → effect slot: empty → pick a template, then edit it in the Effect Engine. */
    static async _make({ slot, effectId }) {
        let id = effectId;
        if (!id) {
            const lead = await FGMEffectEngine.makePreset(slot);
            if (!lead) { FGMShowHandler.setPageCursor(); return; }
            id = lead.id;
        }
        await FGMEffectEngine.openModal({ effectId: id });
    }

    // ── reading (server's copy) ──────────────────────────────────────────

    static getPool(poolType) { return Pools.getPool(poolType); }
    static isEffectPool(poolType) { return Pools.isEffectPool(poolType); }
    static getSlot(poolType, slot) { return Pools.getSlot(poolType, slot); }
    static highestSlot(poolType) { return Pools.highestSlot(poolType); }
    static isActive(poolType, slot) { return Pools.isActive(poolType, slot); }
    static currentMessage() { return Pools.currentMessage(); }

    /** Tile text: sequences show the running cue ("Song A · 3/12") or their cue count. */
    static slotLabel(poolType, item, slot) {
        if (!item) return '';
        if (item.sequence) {
            // running: the cue and its phase are in the tile's bar (FGMSequences.tileProgress)
            if (Sequences.isRunning(slot)) return item.name;
            return `${item.name} (${item.sequence.cues.length})`;
        }
        return item.name;
    }

    /** Tile colour: Color presets show the stored colour, others the pool colour. */
    static tileColor(poolType, item) {
        const def = this.getType(poolType);
        if (!item) return GS.MAPPING.POOL_EMPTY;
        if (item.effect) {
            const idx = Effects.list().indexOf(item.effect);
            return FGMMapping._darken(HCWEffectEngineField.effectColor(Math.max(0, idx)), 0.45);
        }
        if (poolType === GLOBAL_TYPES.POOLS.TYPES.COLOR) {
            const hex = this._presetColor(item);
            if (hex) return FGMMapping._darken(hex, 0.6);
        }
        return def.color;
    }

    static _presetColor(item) {
        const v = (attr) => item.values.find(e => e.attribute === attr);
        const r = v('ColorAdd_R'), g = v('ColorAdd_G'), b = v('ColorAdd_B');
        if (r || g || b) {
            const norm = (e) => {
                if (!e) return 0;
                const f = PatchManager.getFixture(e.fid);
                const ch = f?.getChannel(e.channelKey);
                return ch ? e.raw / GDTFParser.maxValue(ch.bytes) : 0;
            };
            const max = Math.max(norm(r), norm(g), norm(b)) || 1;
            return '#' + [r, g, b].map(e => Math.round(norm(e) / max * 255).toString(16).padStart(2, '0')).join('');
        }
        // colour wheel → slot colour
        for (const e of item.values) {
            const f = PatchManager.getFixture(e.fid);
            const ch = f?.getChannel(e.channelKey);
            if (!ch) continue;
            const { fn, set } = f.decodeValue(ch, e.raw);
            if (fn && fn.wheel && set && set.wheelSlotIndex) {
                const slot = f.type.wheels[fn.wheel]?.slots[set.wheelSlotIndex - 1];
                if (slot && slot.hex) return slot.hex;
            }
        }
        return null;
    }

    /** Tag text while Store / Delete / Label waits for a slot. */
    static armedText() {
        if (!Pools.armed) return null;
        if (Pools.armed.action === 'make') return 'MAKE → tap an Effects or Sequences slot (background = cancel)';
        if (Pools.armed.action === 'move') {
            const from = Pools.armed.from;
            return from
                ? `MOVE ${this.getType(from.pool)?.short || ''} ${from.slot} → tap the target slot (background = cancel)`
                : 'MOVE → tap the slot to move (background = cancel)';
        }
        if (Pools.armed.action === 'label') return 'LABEL → tap a pool slot or a page (background = cancel)';
        return `${Pools.armed.action.toUpperCase()} → tap a pool slot (background = cancel)`;
    }
}

globalThis.FGMPools = FGMPools;
