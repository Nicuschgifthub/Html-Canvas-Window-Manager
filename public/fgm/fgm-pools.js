/*
 * FGMPools: webpage side of the pools (Groups, presets, Effects). Draws pool
 * tiles from the server state, shows messages and the armed action and sends
 * pool taps to the server.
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

    static get armed() {
        return Pools.armed;
    }

    static _onRuntime() {
        if (Pools.armed && !this._flashTimer) {
            this._flashTimer = setInterval(() => { if (typeof HCWRender !== 'undefined') HCWRender.updateFrame(); }, 150);
        } else if (!Pools.armed && this._flashTimer) {
            clearInterval(this._flashTimer);
            this._flashTimer = null;
        }
        clearTimeout(this._messageTimer);
        if (Pools.message) {
            this._messageTimer = setTimeout(() => FGMMapping.refreshAll(false), Math.max(0, Pools.message.until - Date.now()) + 50);
        }
    }

    static arm(action) {
        ConsoleLink.command(`Key ${action}`);
    }

    static disarm() {
        ConsoleLink.command('Disarm');
    }

    static slotPressed({ pool, slot }) {
        ConsoleLink.command(`Pool ${pool} ${Number(slot)}`);
    }

    static _fail(message) {
        Pools.message = { text: message, until: Date.now() + 4000 };
        console.warn(`Pools: ${message}`);
        FGMMapping.refreshAll(false);
        this._onRuntime();
        return false;
    }

    static async _onServerRequest(request) {
        try {
            if (request.action === 'label') await this._label(request);
            else if (request.action === 'pageLabel') await this._pageLabel(request);
            else if (request.action === 'make') await this._make(request);
            else if (request.action === 'storeCue') await FGMSequences.askStoreMode(request);
            else if (request.action === 'storePreset') await this._askStoreMode(request);
            else if (request.action === 'inside') await FGMPresetEditor.open(request);
            else if (request.action === 'openSequence') await FGMSequences.openModal({ slot: request.slot });
        } catch (e) {
            console.error('Pool dialog:', e);
        }
    }

    static async _askStoreMode({ pool, slot, name, short, isGroup }) {
        const mode = await FGMModal.choose({
            title: `${short || 'Slot'} ${slot} "${name}" is already used`,
            options: [
                { label: isGroup ? 'Merge — add the selected fixtures' : 'Merge — add / replace the programmed values', value: 'merge', color: GS.MENU_BUTTONS.CREATE },
                { label: isGroup ? 'Overwrite — only the selection' : 'Overwrite — only the programmer', value: 'overwrite', color: GS.MENU_BUTTONS.DANGER },
                { label: 'Cancel', value: null, color: GS.MENU_BUTTONS.NONE }
            ]
        });
        FGMShowHandler.setPageCursor();
        if (mode) await Pools.store(pool, slot, mode);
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

    static async _make({ slot, effectId }) {
        let id = effectId;
        if (!id) {
            const lead = await FGMEffectEngine.makePreset(slot);
            if (!lead) { FGMShowHandler.setPageCursor(); return; }
            id = lead.id;
        }
        await FGMEffectEngine.openModal({ effectId: id });
    }

    static getPool(poolType) { return Pools.getPool(poolType); }
    static isEffectPool(poolType) { return Pools.isEffectPool(poolType); }
    static getSlot(poolType, slot) { return Pools.getSlot(poolType, slot); }
    static highestSlot(poolType) { return Pools.highestSlot(poolType); }
    static isActive(poolType, slot) { return Pools.isActive(poolType, slot); }
    static currentMessage() { return Pools.currentMessage(); }

    static slotLabel(poolType, item, slot) {
        if (!item) return '';
        if (item.sequence) {
            if (Sequences.isRunning(slot)) return item.name;
            return `${item.name} (${item.sequence.cues.length})`;
        }
        return item.name;
    }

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
        if (Pools.armed.action === 'inside') return 'INSIDE → tap a preset to see and edit what it holds (background = cancel)';
        return `${Pools.armed.action.toUpperCase()} → tap a pool slot (background = cancel)`;
    }
}

globalThis.FGMPools = FGMPools;
