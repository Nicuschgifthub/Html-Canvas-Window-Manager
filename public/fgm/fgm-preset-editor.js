class FGMPresetEditor {
    static get MODAL() { return { ID: 1017, LOCATION_ID: '0.017' }; }
    static get CLOSE() { return 'ACTION_PRESET_EDITOR_CLOSE'; }

    static _rows = new Map();

    static async open({ pool, slot }) {
        const open = HCWDB.getWindowById(this.MODAL.ID);
        if (open) {
            const field = open.getContextField();
            field.setPreset(pool, slot);
            this.refresh(field);
            FGMModal.showOnly(open);
            return;
        }

        const field = new HCWPresetEditorField('Preset').setLocationId(this.MODAL.LOCATION_ID);
        field.modal = true;
        field.setPreset(pool, slot);

        const { x, y, sx, sy } = FGMModal._focusRect();
        const win = new HCWWindow()
            .setTouchZoneColor(GLOBAL_STYLES.FIELDS_GLOBAL.TEMP_TOUCH_ZONE_COLOR)
            .setPosition(x, y)
            .setSize(sx, sy)
            .setContextField(field)
            .setPageId(GLOBAL_CORE.DEFS.PAGES.EMPTY)
            .setId(this.MODAL.ID);

        FGMShowHandler.setPageEmpty();
        HCWDB.addWindows([win]);
        win.setHidden(false);
        this.refresh(field);

        const refresh = () => { if (!field._sub) this.refresh(field); };
        const offPools = Pools.on((e) => { if (e === 'changed' || e === 'runtime') refresh(); });
        const offPatch = PatchManager.on(refresh);
        const offProg = Programmer.on(refresh);

        try {
            while (true) {
                const { GlobalActionType } = await GlobalInterrupter.waitForSome(
                    GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED,
                    GLOBAL_TYPES.ACTIONS.BACKGROUND_DRAG,
                    GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED,
                    this.CLOSE
                );
                if (GlobalActionType === GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED) continue;
                if (GlobalActionType !== this.CLOSE && field._sub) continue;
                break;
            }
        } finally {
            offPools();
            offPatch();
            offProg();
            FGMModal.close(win);
        }
    }

    static handle(field, intent, data) {
        const run = async () => {
            if (intent === 'button') await this._button(field, data.key);
            else if (intent === 'cell') await this._cell(field, data.rowId, data.col);
            else if (intent === 'row') await this._row(field, data.rowId);
        };
        run().catch(e => {
            console.error('Preset editor:', e);
            field.setStatus(e.message || String(e), false);
        });
    }

    static async _sub(field, fn) {
        field._sub = true;
        try {
            return await fn();
        } finally {
            setTimeout(() => { field._sub = false; }, 0);
            const win = HCWDB.getWindowById(this.MODAL.ID);
            if (win) FGMModal.showOnly(win);
            this.refresh(field);
        }
    }

    static _item(field) {
        const item = Pools.getSlot(field.pool, field.slot);
        return item && item.values ? item : null;
    }

    static _channelAttr(channelKey) {
        const parts = String(channelKey).split('|');
        return parts[parts.length - 1];
    }

    static _typeLabel(typeId) {
        const [typeKey, mode] = String(typeId).split('|');
        const type = PatchManager.getType(typeKey);
        const name = type ? (type.shortName || type.name) : typeKey;
        return { name, mode: mode || '' };
    }

    static _cellText(fixture, channelKey, raw) {
        const ch = fixture && fixture.getChannel(channelKey);
        if (!ch) return { text: String(raw), sub: 'DMX' };
        const { fn, set } = fixture.decodeValue(ch, raw);
        const pct = fn ? `${Math.round(FixturePatch.rawToNorm(fn, raw) * 100)} %` : String(raw);
        return set && set.name ? { text: set.name, sub: pct } : { text: pct, sub: `DMX ${raw}` };
    }

    static _part(fixture, channelKey) {
        const cell = fixture ? fixture.cells.findIndex(c => c.channels.some(ch => ch.key === channelKey)) : -1;
        return cell > -1 ? `Pixel ${cell + 1}` : String(channelKey).split('|').slice(0, -1).join(' ') || String(channelKey);
    }

    static _several(fixture, channelKeys) {
        const pixels = !!fixture && channelKeys.every(key => fixture.cells.some(c => c.channels.some(ch => ch.key === key)));
        return `${channelKeys.length} ${pixels ? 'pixels' : 'channels'}`;
    }

    static _cellsOf(fixture, entries, look) {
        const byAttribute = new Map();
        entries.forEach(v => {
            const attr = this._channelAttr(v.channelKey);
            byAttribute.set(attr, [...(byAttribute.get(attr) || []), v]);
        });
        return Object.fromEntries([...byAttribute].map(([attr, list]) => {
            const texts = list.map(v => this._cellText(fixture, v.channelKey, v.raw));
            const same = texts.every(t => t.text === texts[0].text);
            const text = list.length === 1 ? texts[0] : { text: same ? texts[0].text : 'mixed', sub: this._several(fixture, list.map(v => v.channelKey)) };
            return [attr, { ...text, ...look(list) }];
        }));
    }

    static _pretty(fixture, attr) {
        const a = fixture && fixture.type.attributes[attr];
        return a ? (a.pretty || attr) : attr;
    }

    static buildView(field) {
        const S = GS.FIELDS.PRESET_EDITOR;
        const item = this._item(field);
        const def = Pools.getType(field.pool);
        this._rows = new Map();
        if (!item) {
            return {
                title: `${def ? def.short : 'Preset'} ${field.slot}`,
                subtitle: 'This preset no longer exists',
                columns: [], sections: []
            };
        }

        const columns = new Map();
        const addColumn = (fixture, channelKey) => {
            const attr = this._channelAttr(channelKey);
            if (columns.has(attr)) return;
            const index = fixture ? fixture.channels.findIndex(c => c.key === channelKey) : 999;
            columns.set(attr, { key: attr, label: this._pretty(fixture, attr), order: index < 0 ? 999 : index });
        };

        const global = item.global || {};
        const globalRows = Object.keys(global).sort().map(typeId => {
            const fixture = Pools.fixtureOfType(typeId);
            const { name, mode } = this._typeLabel(typeId);
            const patched = PatchManager.getAllFixtures().filter(f => PoolsCore.typeId(f) === typeId).length;
            global[typeId].forEach(v => addColumn(fixture, v.channelKey));
            const cells = this._cellsOf(fixture, global[typeId], () => ({ color: S.CELL_GLOBAL }));
            const id = `type|${typeId}`;
            this._rows.set(id, { kind: 'type', typeId });
            return {
                id, label: name,
                sub: `${mode} · ${patched} patched`,
                color: fixture ? S.SECTION_GLOBAL_TEXT : S.TEXT_DIM,
                cells
            };
        });

        const byFid = new Map();
        item.values.forEach(v => {
            if (!byFid.has(v.fid)) byFid.set(v.fid, []);
            byFid.get(v.fid).push(v);
        });
        const selection = new Set(FixturePatch.fidsOf(Programmer.selection));
        const selectiveRows = [...byFid.keys()].sort((a, b) => a - b).map(fid => {
            const fixture = PatchManager.getFixture(fid);
            const typeId = PoolsCore.typeId(fixture);
            const own = new Set(byFid.get(fid));
            own.forEach(v => addColumn(fixture, v.channelKey));
            const values = new Map([...(global[typeId] || []), ...own].map(v => [v.channelKey, v]));
            const cells = this._cellsOf(fixture, [...values.values()], (list) => (list.some(v => own.has(v)) ? { color: S.CELL_OWN } : { sub: 'global', color: S.CELL_INHERITED }));
            const id = `fid|${fid}`;
            this._rows.set(id, { kind: 'fid', fid });
            return {
                id,
                label: fixture ? `${fid} ${fixture.name}` : `${fid} (not patched)`,
                sub: fixture ? `${this._typeLabel(typeId).name} · ${fixture.modeName}` : 'removed from the patch',
                color: fixture ? null : S.TEXT_DIM,
                selected: selection.has(fid),
                cells
            };
        });

        const borrowed = Object.keys(item.types || {}).filter(t => !global[t]).length;
        const parts = ['Tap a value to change it, a name for more'];
        if (borrowed) parts.push('fixtures not listed take the values of a listed fixture of the same type');

        return {
            title: `Inside ${def ? def.short : 'Preset'} ${field.slot} · ${item.name}`,
            subtitle: parts.join(' · '),
            universal: !!item.universal,
            columns: [...columns.values()].sort((a, b) => a.order - b.order),
            sections: [
                {
                    id: 'global',
                    title: `GLOBAL — every fixture of the type (${globalRows.length})`,
                    rows: globalRows,
                    empty: 'No global values — tap a fixture name → "Make global" to use its values for its whole type'
                },
                {
                    id: 'selective',
                    title: `SELECTED FIXTURES — own values, win over global (${selectiveRows.length})`,
                    rows: selectiveRows,
                    empty: 'No fixture has own values — select fixtures and tap "+ Add selected"'
                }
            ]
        };
    }

    static refresh(field) {
        if (!field) return;
        field.setView(this.buildView(field));
    }

    static _target(row) {
        return row.kind === 'type' ? { type: row.typeId } : { fid: row.fid };
    }

    static _rowFixture(row) {
        return row.kind === 'type' ? Pools.fixtureOfType(row.typeId) : PatchManager.getFixture(row.fid);
    }

    static _ownEntry(item, row, channelKey) {
        if (row.kind === 'type') return ((item.global || {})[row.typeId] || []).find(v => v.channelKey === channelKey) || null;
        return item.values.find(v => v.fid === row.fid && v.channelKey === channelKey) || null;
    }

    static async _recall(field) {
        const { error } = await ConsoleLink.Console.run(`${Pools.getType(field.pool).short} ${field.slot}`);
        field.setStatus(error || 'Recalled into the programmer', !error);
    }

    static async _button(field, key) {
        switch (key) {
            case 'close':
                GlobalInterrupter.resolveEvent(this.CLOSE, {});
                return;
            case 'recall':
                if (!Programmer.selection.length) { field.setStatus('Select fixtures first, then Recall', false); return; }
                await this._recall(field);
                return;
            case 'universal': {
                const item = this._item(field);
                if (!item) return;
                const on = !item.universal;
                await Pools.setUniversal(field.pool, field.slot, on);
                field.setStatus(on ? 'Works for all light types now, also for those it was not stored with' : 'Works only for the light types inside');
                return;
            }
            case 'add': {
                const fids = FixturePatch.fidsOf(Programmer.selection);
                if (!fids.length) { field.setStatus('Select fixtures first — they get the values of their type', false); return; }
                const item = this._item(field);
                const already = fids.filter(fid => item && item.values.some(v => v.fid === fid)).length;
                const added = await Pools.addPresetFixtures(field.pool, field.slot, fids);
                const missing = fids.length - already - added;
                const parts = [`${added} fixture${added === 1 ? '' : 's'} added`];
                if (already) parts.push(`${already} already inside`);
                if (missing > 0) parts.push(`${missing} without values of their type — use Store → Merge for those`);
                field.setStatus(parts.join(' · '), added > 0 || !missing);
                return;
            }
        }
    }

    static async _cell(field, rowId, attr) {
        const row = this._rows.get(rowId);
        const item = this._item(field);
        if (!row || !item) return;
        const fixture = this._rowFixture(row);
        if (!fixture) { field.setStatus('No patched fixture of this type — values cannot be decoded', false); return; }
        const channels = fixture.channels.filter(c => this._channelAttr(c.key) === attr);
        if (!channels.length) { field.setStatus(`${fixture.name} has no ${attr}`, false); return; }

        const who = row.kind === 'type' ? `${this._typeLabel(row.typeId).name} (global)` : `${row.fid} ${fixture.name}`;
        const valueOf = (ch) => { const own = this._ownEntry(item, row, ch.key); return own ? this._cellText(fixture, ch.key, own.raw).text : 'not set'; };
        if (channels.length === 1) return this._sub(field, () => this._changeValue(field, row, fixture, channels, attr, who));

        await this._sub(field, async () => {
            const all = `All ${this._several(fixture, channels.map(ch => ch.key))}`;
            const pick = await FGMModal.choose({
                title: `${this._pretty(fixture, attr)} of ${who}: which one?`,
                options: [
                    { label: all, value: { channels, part: all }, color: GS.MENU_BUTTONS.CREATE },
                    ...channels.map(ch => ({ label: `${this._part(fixture, ch.key)}: ${valueOf(ch)}`, value: { channels: [ch], part: this._part(fixture, ch.key) } })),
                    { label: 'Cancel', value: null, color: GS.MENU_BUTTONS.NONE }
                ]
            });
            if (pick) await this._changeValue(field, row, fixture, pick.channels, attr, `${who}, ${pick.part}`);
        });
    }

    static async _changeValue(field, row, fixture, channels, attr, who) {
        const item = this._item(field);
        if (!item) return;
        const [channel] = channels;
        const keys = channels.map(ch => ch.key);
        const owned = keys.map(key => this._ownEntry(item, row, key));
        const alike = owned.every(v => v?.raw === owned[0]?.raw);
        const own = alike ? owned[0] : null;
        const current = !alike ? 'mixed' : own ? this._cellText(fixture, channel.key, own.raw).text : 'not set';
        const named = channel.functions.length > 1;

        const options = [];
        channel.functions.forEach(fn => fn.sets.forEach(set => {
            if (!set.name) return;
            options.push({
                label: named ? `${this._pretty(fixture, fn.attribute)}: ${set.name}` : set.name,
                value: { raw: Math.round((set.dmxFrom + set.dmxTo) / 2) },
                selected: !!own && own.raw >= set.dmxFrom && own.raw <= set.dmxTo
            });
        }));
        options.push({ label: '% …', value: { ask: 'pct' }, color: GS.MENU_BUTTONS.SUBMENU });
        options.push({ label: 'DMX …', value: { ask: 'dmx' }, color: GS.MENU_BUTTONS.SUBMENU });
        const some = owned.some(Boolean);
        if (some) options.push({ label: 'Remove', value: { remove: true }, color: GS.MENU_BUTTONS.DANGER });
        options.push({ label: 'Cancel', value: null, color: GS.MENU_BUTTONS.NONE });

        const pick = await FGMModal.choose({ title: `${this._pretty(fixture, attr)} of ${who} — now: ${current}${some && row.kind === 'fid' ? ' · Remove = use global' : ''}`, options });
        if (!pick) return;
        if (pick.remove) {
            await Pools.removePresetValue(field.pool, field.slot, this._target(row), keys);
            return;
        }
        let raw = pick.raw;
        if (pick.ask) {
            const fn = own ? fixture.decodeValue(channel, own.raw).fn : channel.functions[0];
            const max = GDTFParser.maxValue(channel.bytes);
            if (pick.ask === 'pct') {
                const initial = own && fn ? String(Math.round(FixturePatch.rawToNorm(fn, own.raw) * 100)) : '';
                const v = await FGMModal.input({ label: `${this._pretty(fixture, attr)} in % (0 – 100)`, initial, verify: FGMEffectEngine.verifyNumber(0, 100) });
                if (v === null) return;
                raw = FixturePatch.normToRaw(fn || channel.functions[0], FGMEffectEngine._parse(v) / 100);
            } else {
                const v = await FGMModal.input({ label: `${this._pretty(fixture, attr)} DMX value (0 – ${max})`, initial: own ? String(own.raw) : '', verify: FGMModal.verifyInt(0, max) });
                if (v === null) return;
                raw = Number(String(v).trim());
            }
        }
        await Pools.setPresetValue(field.pool, field.slot, this._target(row), keys, raw);
    }

    static async _row(field, rowId) {
        const row = this._rows.get(rowId);
        if (!row) return;
        const D = GS.MENU_BUTTONS;

        if (row.kind === 'fid') {
            const fixture = PatchManager.getFixture(row.fid);
            const typeName = fixture ? this._typeLabel(PoolsCore.typeId(fixture)).name : 'its type';
            await this._sub(field, async () => {
                const pick = await FGMModal.choose({
                    title: `${row.fid} ${fixture ? fixture.name : ''} — Make global = these values for every ${typeName}`,
                    options: [
                        ...(fixture ? [{ label: 'Make global', value: 'global', color: D.CREATE }] : []),
                        ...(fixture ? [{ label: 'Select', value: 'select' }] : []),
                        { label: 'Remove', value: 'remove', color: D.DANGER },
                        { label: 'Cancel', value: null, color: D.NONE }
                    ]
                });
                if (pick === 'global') {
                    await Pools.presetToGlobal(field.pool, field.slot, row.fid);
                    field.setStatus(`${typeName}: global values taken from fixture ${row.fid} — other fixtures keep their own values`);
                } else if (pick === 'select') {
                    await Programmer.select([row.fid], 'replace');
                } else if (pick === 'remove') {
                    await Pools.removePresetValue(field.pool, field.slot, { fid: row.fid }, null);
                }
            });
            return;
        }

        const { name } = this._typeLabel(row.typeId);
        const selected = FixturePatch.fidsOf(Programmer.selection).filter(fid => PoolsCore.typeId(PatchManager.getFixture(fid)) === row.typeId);
        await this._sub(field, async () => {
            const pick = await FGMModal.choose({
                title: `${name} — global values (own values = per fixture, they win over global)`,
                options: [
                    ...(selected.length ? [{ label: `Own → ${selected.length} sel.`, value: 'some', color: D.CREATE }] : []),
                    { label: 'Own → all', value: 'all' },
                    { label: 'Remove', value: 'remove', color: D.DANGER },
                    { label: 'Cancel', value: null, color: D.NONE }
                ]
            });
            if (pick === 'some') {
                const n = await Pools.presetToSelective(field.pool, field.slot, row.typeId, selected);
                field.setStatus(`${n} fixture${n === 1 ? '' : 's'} got own values`);
            } else if (pick === 'all') {
                const n = await Pools.presetToSelective(field.pool, field.slot, row.typeId, null);
                field.setStatus(`Global values moved to ${n} fixture${n === 1 ? '' : 's'}`);
            } else if (pick === 'remove') {
                await Pools.removePresetValue(field.pool, field.slot, { type: row.typeId }, null);
            }
        });
    }
}

globalThis.FGMPresetEditor = FGMPresetEditor;
