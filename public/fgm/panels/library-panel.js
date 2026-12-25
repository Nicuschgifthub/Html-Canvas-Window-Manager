/*
 * FGMLibraryPanel: the fixture types of the show. Import (built-in, ./gdtf or
 * the GDTF share) and an inspector for what the GDTF parser made of a file:
 * modes, channels, channel functions, channel sets and facts about the light.
 */

class FGMLibraryPanel {
    static _files = [];

    static open() {
        return FGMPanels.open('types');
    }

    static async prepare() {
        this._files = await FixtureLibrary.listServerFiles();
    }

    static view() {
        const types = PatchManager.getTypes();
        const more = this._files.filter(f => !FixtureLibrary.loadedKeyForFile(f.name)).length;
        const used = new Map();
        PatchManager.getAllFixtures().forEach(f => used.set(f.typeKey, (used.get(f.typeKey) || 0) + 1));
        return {
            title: `Fixture Types — ${types.length} in show${more ? `, ${more} more in ./gdtf` : ''}`,
            headers: ['Manufacturer', 'Fixture', 'Modes', 'GDTF', 'Patched'],
            rows: types.map(({ key, type }) => [
                type.manufacturer,
                type.name,
                String(type.modes.length),
                GenericTypes.isGeneric(type) ? 'built in' : type.gdtfVersion + (type.warnings.length ? ` ⚠${type.warnings.length}` : ''),
                String(used.get(key) || 0)
            ]),
            keys: types.map(({ key }) => key),
            addLabel: '+ Import',
            removable: true
        };
    }

    static async act({ type, key }) {
        if (type === 'add') return this.importFlow();
        if (type === 'cell') { await this.openType(key); return null; }
        return (await PatchManager.removeType(key)) ? null : '⚠ this type is patched, unpatch the lights first';
    }

    static async importFlow() {
        await this.prepare();
        const choice = await FGMModal.choose({
            title: 'Import a fixture type  (or drop a .gdtf file on the window)',
            options: [
                { label: 'GDTF Share (internet) …', value: { share: true }, color: GS.MENU_BUTTONS.CREATE },
                ...GenericTypes.LIST.map(g => ({ label: `Generic ${g.name}`, value: { generic: g.name }, color: GS.MENU_BUTTONS.FIXTURE })),
                ...this._files.filter(f => !FixtureLibrary.loadedKeyForFile(f.name)).map(f => ({ label: FixtureLibrary.prettyFileName(f.name), value: { file: f.name } }))
            ]
        });
        if (!choice) return null;
        if (choice.share) return this.shareFlow();
        const key = choice.generic ? await PatchManager.addType(GenericTypes.create(choice.generic)) : await FixtureLibrary.importServerFile(choice.file);
        const type = PatchManager.getType(key);
        return `✓ ${type ? `${type.manufacturer} ${type.name}` : 'imported'}`;
    }

    static async _share(job, body = null) {
        const res = await fetch(`/api/gdtf-share/${job}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
        const answer = await res.json();
        if (!answer.ok) throw Object.assign(new Error(answer.error), { login: answer.login });
        return answer;
    }

    /* The account of gdtf-share.com goes to the share only, it is not saved anywhere. */
    static async _shareLogin() {
        if ((await this._share('status')).loggedIn) return true;
        const user = await FGMModal.input({ label: 'GDTF Share: your user name (free account on gdtf-share.com)' });
        if (!user) return false;
        const password = await FGMModal.input({ label: 'GDTF Share: your password (it is not saved)', secret: true });
        if (!password) return false;
        await this._share('login', { user, password });
        return true;
    }

    static async shareFlow() {
        if (!await this._shareLogin()) return null;
        while (true) {
            const text = await FGMModal.input({ label: 'Look for a light, e.g. robe pointe', verify: (v) => (String(v).trim().length >= 2 ? { valid: true, infoText: '' } : { valid: false, infoText: '2 letters or more' }) });
            if (!text) return null;
            const { count, list } = await this._share('search', { text });
            const { window } = FGMModal.openTable({
                title: `${count} found${count > list.length ? `, the first ${list.length}` : ''} — tap one to download  ·  Powered by GDTF`,
                headers: ['Manufacturer', 'Fixture', 'Revision', 'From', 'Rating', 'Modes', 'Size'],
                rows: list.map(e => [e.manufacturer, e.fixture, e.revision, e.official ? 'manufacturer' : 'user', e.rating ? e.rating.toFixed(1) : '-', String(e.modes), `${(e.size / 1e6).toFixed(1)} MB`]),
                addLabel: 'Look for something else'
            });
            const action = await FGMModal.nextTableAction();
            HCWDB.removeWindowByWindowId(window.getId());
            if (action.type === 'add') continue;
            const entry = action.type === 'cell' ? list[action.rowIndex] : null;
            if (!entry) return null;
            const { fileName } = await this._share('download', { rid: entry.rid });
            await FixtureLibrary.importServerFile(fileName);
            return `✓ ${entry.manufacturer} ${entry.fixture}`;
        }
    }

    static async openType(typeKey) {
        const type = PatchManager.getType(typeKey);
        if (!type) return;
        const personality = (mode) => (type.rdm?.personalities || []).filter(p => p.mode === mode.name).map(p => p.value);

        while (true) {
            const { window } = FGMModal.openTable({
                title: `${type.manufacturer} ${type.name} — modes`,
                headers: ['Mode', 'Footprint', 'Parameters', '16 bit', 'Functions', 'RDM no.'],
                rows: type.modes.map(m => [
                    m.name,
                    `${m.footprint} ch` + (Object.keys(m.breaks).length > 1 ? ` / ${Object.keys(m.breaks).length} inputs` : ''),
                    String(m.channels.length) + (m.instances ? ` (${m.instances}×)` : ''),
                    String(m.channels.filter(c => c.bytes > 1).length),
                    String(m.channels.reduce((n, c) => n + c.functions.length, 0)),
                    personality(m).join(', ') || '-'
                ]),
                addLabel: 'About this light: versions, light sources, macros, RDM'
            });

            const action = await FGMModal.nextTableAction();
            if (action.type === 'close') { HCWDB.removeWindowByWindowId(window.getId()); return; }
            if (action.type === 'add') await this.openAbout(type);
            if (action.type === 'cell') {
                const mode = type.modes[action.rowIndex];
                if (mode) await this.openMode(type, mode);
            }
        }
    }

    static _aboutRows(type) {
        const rows = [];
        const add = (what, value) => { if (value !== null && value !== undefined && value !== '') rows.push([what, String(value)]); };
        add('Name', type.longName || type.name);
        add('Description', type.description);
        add('File', type.source?.fileName);
        const p = type.physical;
        if (p) {
            add('Weight', p.weight ? `${p.weight} kg` : null);
            add('Temperature', p.operatingTemperature ? `${p.operatingTemperature.low} … ${p.operatingTemperature.high} °C` : null);
            (p.connectors || []).forEach(c => add('Connector', `${c.name} ${c.type}`.trim()));
        }
        const beams = [];
        const visit = (node) => { if (node.beam) beams.push(node.beam); (node.children || []).forEach(visit); };
        (type.geometry || []).forEach(visit);
        [...new Set(beams.map(b => [b.lampType, b.luminousFlux && `${Math.round(b.luminousFlux)} lm`, b.colorTemperature && `${Math.round(b.colorTemperature)} K`, b.beamAngle && `${b.beamAngle}°`,
            b.colorRenderingIndex && `CRI ${b.colorRenderingIndex}`].filter(Boolean).join(', ')))].forEach(text => add('Light source', text));
        Object.values(type.emitters || {}).forEach(e => add('Emitter', `${e.name} ${e.hex || ''}${e.dominantWaveLength ? ` ${e.dominantWaveLength} nm` : ''}`));
        [...new Set(type.modes.flatMap(m => (m.macros || []).map(x => `${x.name} (${x.steps.reduce((s, st) => s + st.duration, 0)} s)`)))].forEach(text => add('Macro', text));
        if (type.rdm) add('RDM', `maker ${type.rdm.manufacturerId}, model ${type.rdm.deviceModelId}`);
        [...(type.revisions || [])].sort((a, b) => String(b.date).localeCompare(String(a.date))).forEach(r => add(`Version ${String(r.date).replace('T', ' ').slice(0, 16)}`, r.text || r.modifiedBy || '-'));
        type.warnings.forEach(w => add('⚠', w));
        return rows;
    }

    static async _show(table) {
        const { window } = FGMModal.openTable(table);
        while ((await FGMModal.nextTableAction()).type !== 'close') { /* only to read */ }
        HCWDB.removeWindowByWindowId(window.getId());
    }

    static openAbout(type) {
        return this._show({ title: `About ${type.manufacturer} ${type.name}`, headers: ['What', 'Value'], rows: this._aboutRows(type) });
    }

    static async openMode(type, mode) {
        while (true) {
            const { window } = FGMModal.openTable({
                title: `${type.name} — ${mode.name}`,
                headers: ['DMX', 'Geometry', 'Attribute', 'Res', 'Default', 'Functions'],
                rows: mode.channels.map(ch => [
                    (ch.dmxBreak > 1 ? `B${ch.dmxBreak}:` : '') + ch.offsets.join(','),
                    ch.geometry || '',
                    this._pretty(type, ch.attribute),
                    `${ch.bytes * 8}`,
                    String(ch.default),
                    ch.functions.length > 1 ? `${ch.functions.length} functions` : ch.functions[0].name
                ])
            });

            const action = await FGMModal.nextTableAction();
            if (action.type === 'close') { HCWDB.removeWindowByWindowId(window.getId()); return; }
            if (action.type === 'cell') {
                const ch = mode.channels[action.rowIndex];
                if (ch) await this.openChannel(type, mode, ch);
            }
        }
    }

    static openChannel(type, mode, ch) {
        const rows = [];
        ch.functions.forEach(fn => {
            const unit = type.attributes[fn.attribute]?.physicalUnit;
            rows.push([
                `${fn.dmxFrom}-${fn.dmxTo}`,
                `${this._pretty(type, fn.attribute)} · ${fn.name}`,
                `${this._num(fn.physicalFrom)} … ${this._num(fn.physicalTo)}${unit && unit !== 'None' ? ' ' + unit : ''}`,
                [fn.wheel ? `wheel ${fn.wheel}` : fn.modeMaster ? `if ${fn.modeMaster} ${fn.modeFrom}-${fn.modeTo}` : '', fn.profile ? `curve ${fn.profile}` : ''].filter(Boolean).join(', ')
            ]);
            fn.sets.filter(s => s.name).forEach(s => {
                const slot = fn.wheel && s.wheelSlotIndex ? type.wheels[fn.wheel]?.slots[s.wheelSlotIndex - 1] : null;
                rows.push([
                    `   ${s.dmxFrom}-${s.dmxTo}`,
                    `   ↳ ${s.name}`,
                    s.physicalFrom !== null ? `${this._num(s.physicalFrom)} … ${this._num(s.physicalTo)}` : '',
                    slot ? `slot ${slot.index} ${slot.name}${slot.hex ? ' ' + slot.hex : ''}` : ''
                ]);
            });
        });
        return this._show({
            title: `${mode.name} · ${ch.name} — ${ch.bytes * 8} bit, default ${ch.default}${ch.highlight !== null ? `, highlight ${ch.highlight}` : ''}`,
            headers: ['DMX', 'Function / Set', 'Physical', 'Info'],
            rows
        });
    }

    static _pretty(type, attribute) {
        return type.attributes[attribute]?.pretty || attribute;
    }

    static _num(v) {
        if (v === null || v === undefined || isNaN(v)) return '';
        return Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 100) / 100);
    }
}

globalThis.FGMLibraryPanel = FGMLibraryPanel;
