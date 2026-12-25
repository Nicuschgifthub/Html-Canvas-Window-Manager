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
            else if (request.action === 'slotColor') await this._slotColor(request);
            else if (request.action === 'storeOptions') await this._storeOptions();
            else if (request.action === 'parked') await this._parked();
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

    static async _slotColor({ pool, slot, name, color }) {
        const value = await FGMModal.choose({
            title: `Color of "${name}"`,
            options: [
                { label: 'Automatic', value: 'auto', color: GS.MENU_BUTTONS.NONE, selected: !color },
                ...PoolsCore.SLOT_COLORS.map((hex, i) => ({ label: `Color ${i + 1}`, value: hex, color: hex, selected: hex === color }))
            ]
        });
        FGMShowHandler.setPageCursor();
        if (value) await Pools.setColor(pool, slot, value === 'auto' ? null : value);
    }

    /* The options stay until somebody changes them, so the dialog stays open until it is closed. */
    static async _storeOptions() {
        while (true) {
            const { selectedOnly, universal, groups } = Pools.storeOptions;
            const types = this.TYPES.filter(t => t.featureGroups);
            const value = await FGMModal.choose({
                title: 'Store takes…',
                options: [
                    { label: selectedOnly ? 'Only the selected lights' : 'All lights in the programmer', value: 'selected', selected: selectedOnly },
                    { label: universal ? 'Presets are universal' : 'Presets: only their own light types', value: 'universal', selected: universal },
                    { label: 'All attributes', value: 'all', selected: !groups },
                    ...types.map(t => ({ label: `${groups ? '' : 'Only '}${t.label}`, value: t.key, color: t.color, selected: !!groups && groups.includes(t.key) })),
                    { label: 'Done', value: null, color: GS.MENU_BUTTONS.CREATE }
                ]
            });
            if (!value) break;
            const next = { selectedOnly, universal, groups };
            if (value === 'selected') next.selectedOnly = !selectedOnly;
            else if (value === 'universal') next.universal = !universal;
            else if (value === 'all') next.groups = null;
            else next.groups = (groups || []).includes(value) ? groups.filter(k => k !== value) : [...(groups || []), value];
            await Pools.setStoreOptions(next);
        }
        FGMShowHandler.setPageCursor();
    }

    static _parkedLabel(fid) {
        const fixture = PatchManager.getFixture(fid);
        const attributes = Park.attributesOf(fid);
        const what = attributes ? attributes.map(a => FGMFixtureSheet.columnLabel(a, fixture.type.attributes[a]?.pretty)).join(', ') : 'everything';
        return `${fid} ${fixture.name}: ${what}`;
    }

    /* What is parked, a tap lets go of a light. Stays open until it is closed or nothing is left. */
    static async _parked() {
        while (Park.fids.length) {
            const value = await FGMModal.choose({
                title: 'Parked lights: tap one to unpark it',
                options: [
                    ...Park.fids.map(fid => ({ label: this._parkedLabel(fid), value: fid })),
                    { label: 'Unpark all', value: 'all', color: GS.MENU_BUTTONS.DANGER },
                    { label: 'Done', value: null, color: GS.MENU_BUTTONS.CREATE }
                ]
            });
            if (!value) break;
            await Park.release(value === 'all' ? null : [value]);
        }
        FGMShowHandler.setPageCursor();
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
        const own = (item.effect || item.sequence || item).color;
        if (own) return own;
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

    /* Picture of a preset: the gobo it puts in, or where the lights look to. */
    static tileArt(poolType, item) {
        const T = GLOBAL_TYPES.POOLS.TYPES;
        if (!item || !item.values || (poolType !== T.GOBO && poolType !== T.POSITION)) return null;
        const values = [...item.values.map(v => ({ fixture: PatchManager.getFixture(v.fid), v })),
            ...Object.entries(item.global || {}).flatMap(([type, list]) => list.map(v => ({ fixture: Pools.fixtureOfType(type), v })))]
            .map(({ fixture, v }) => ({ fixture, v, ch: fixture && fixture.getChannel(v.channelKey) })).filter(e => e.ch);

        if (poolType === T.GOBO) {
            for (const { fixture, v, ch } of values) {
                const { fn, set } = fixture.decodeValue(ch, v.raw);
                const slot = fn && fn.wheel && set && set.wheelSlotIndex ? fixture.type.wheels[fn.wheel]?.slots[set.wheelSlotIndex - 1] : null;
                if (slot && slot.media && fixture.type.images[slot.media]) return { image: fixture.type.images[slot.media] };
            }
            return null;
        }
        const lights = new Map();
        values.forEach(({ fixture, v, ch }) => {
            if (v.attribute !== 'Pan' && v.attribute !== 'Tilt') return;
            const key = fixture.fid;
            const p = lights.get(key) || { x: 0.5, y: 0.5 };
            const norm = FixtureProgrammer.normIn(ch.functions[v.fnIndex] || ch.functions[0], v.raw);
            if (v.attribute === 'Pan') p.x = norm; else p.y = 1 - norm;
            lights.set(key, p);
        });
        return lights.size ? { dots: [...lights.values()].slice(0, 40) } : null;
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

    static storeOptionsText() {
        const { selectedOnly, universal, groups } = Pools.storeOptions;
        return [selectedOnly && 'selected lights', universal && 'universal', groups && groups.map(k => this.getType(k).short).join(' + ')].filter(Boolean).join(', ');
    }

    static armedText() {
        if (!Pools.armed) return null;
        if (Pools.armed.action === 'make') return 'MAKE → tap an Effects or Sequences slot (background = cancel)';
        if (Pools.armed.action === 'move' || Pools.armed.action === 'copy') {
            const { action, from } = Pools.armed;
            return from
                ? `${action.toUpperCase()} ${this.getType(from.pool)?.short || ''} ${from.slot} → tap the ${action === 'copy' ? 'empty ' : ''}target slot (background = cancel)`
                : `${action.toUpperCase()} → tap the slot to ${action} (background = cancel)`;
        }
        if (Pools.armed.action === 'store' && Pools.hasStoreOptions()) return `STORE (${this.storeOptionsText()}) → tap a pool slot (background = cancel)`;
        if (Pools.armed.action === 'label') return 'LABEL → tap a pool slot or a page (background = cancel)';
        if (Pools.armed.action === 'inside') return 'INSIDE → tap a preset to see and edit what it holds (background = cancel)';
        return `${Pools.armed.action.toUpperCase()} → tap a pool slot (background = cancel)`;
    }
}

globalThis.FGMPools = FGMPools;
