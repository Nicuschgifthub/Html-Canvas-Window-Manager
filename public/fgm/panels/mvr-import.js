class FGMMvrImport {
    static pick() {
        return new Promise((resolve) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.mvr';
            input.onchange = () => resolve((input.files && input.files[0]) || null);
            input.addEventListener('cancel', () => resolve(null));
            input.click();
        });
    }

    static async dropped(file) {
        if (FGMPanels.busy) { Pools.fail('Close the open window first, then drop the file again'); return; }
        let text;
        try { text = await this.run(file); } catch (e) { text = `⚠ ${e.message || e}`; }
        FGMPanels.say('patch', text);
        await FGMPanels.open('patch');
    }

    static async run(file = null) {
        file = file || await this.pick();
        if (!file) return null;
        const plan = await MVRParser.loadFromFile(file);
        if (!plan.lights.length) return `⚠ ${file.name} has no lights`;
        const mode = await this._askMode(file.name, plan);
        if (!mode) return null;

        const notes = [];
        const types = mode === 'places' ? new Map() : await this._types(plan, notes);
        if (!types) return null;
        const keys = new Map();
        for (const found of types.values()) {
            if (!found || found.key) continue;
            if (!keys.has(found.type)) keys.set(found.type, await PatchManager.addType(found.type));
            found.key = keys.get(found.type);
        }
        const lights = plan.lights.map(l => this._entry(l, types.get(l.spec), mode, notes)).filter(Boolean);
        if (!lights.length) return '⚠ no light of the plan was used';
        const done = await PatchTools.importRig(lights, { mode });
        this._note(notes, done, plan);
        if (notes.length) await this._show(`${file.name} — ${this._summary(done)}`, notes);
        return `✓ ${file.name}: ${this._summary(done)}`;
    }

    static _summary({ added, updated, removed }) {
        const lights = (n, word) => `light${n === 1 ? '' : 's'}${word}`;
        return [
            added && `${added} new ${lights(added, '')}`,
            updated && `${updated} ${lights(updated, ' changed')}`,
            removed && `${removed} ${lights(removed, ' unpatched')}`
        ].filter(Boolean).join(', ') || 'nothing changed';
    }

    static async _askMode(name, { lights, provider }) {
        const fids = new Set(lights.map(l => l.fid).filter(Boolean));
        const patched = PatchManager.getAllFixtures();
        const same = patched.filter(f => fids.has(f.fid)).length;
        const others = patched.length - same;
        return FGMModal.choose({
            title: `${name}: ${lights.length} light${lights.length === 1 ? '' : 's'}${provider ? ` from ${provider}` : ''}`,
            options: [
                { label: same ? `Import all. The ${same} with a number that is patched already get type, address and place of the plan and keep their data` : `Import all ${lights.length}`, value: 'merge', color: GS.MENU_BUTTONS.CREATE },
                ...(same ? [{ label: `Only the places on the stage, for the ${same} lights that are patched already`, value: 'places' }] : []),
                ...(others ? [{ label: `Import all and unpatch the ${others} other light${others === 1 ? '' : 's'}`, value: 'replace', color: GS.MENU_BUTTONS.DANGER }] : [])
            ]
        });
    }

    static async _types(plan, notes) {
        const out = new Map(), fresh = [];
        const specs = new Map();
        plan.lights.forEach(l => specs.set(l.spec, [...(specs.get(l.spec) || []), l]));
        const server = await FixtureLibrary.listServerFiles();
        let n = 0;
        for (const [spec, lights] of specs) {
            const { window } = FGMModal.openTable({ title: `Reading the lights … ${++n} of ${specs.size}`, headers: ['Light'], rows: [[FixtureLibrary.prettyFileName(spec) || 'without a type']] });
            let found = null;
            try {
                found = await this._typeFor(spec, lights, plan, server, fresh);
            } catch (e) {
                notes.push([FixtureLibrary.prettyFileName(spec), `the GDTF file cannot be read: ${e.message}`]);
            } finally {
                HCWDB.removeWindowByWindowId(window.getId());
            }
            if (!found) {
                found = await this._askType(spec, lights, fresh);
                if (found === null) return null;
                if (!found) notes.push([FixtureLibrary.prettyFileName(spec) || lights[0].name || 'without a type', `no GDTF file, ${lights.length} light${lights.length === 1 ? '' : 's'} left out`]);
            }
            out.set(spec, found || null);
        }
        return out;
    }

    static _new(type, fresh) {
        const same = fresh.find(t => t.type.manufacturer === type.manufacturer && t.type.name === type.name && JSON.stringify(t.type.modes) === JSON.stringify(type.modes));
        if (same) return same;
        const found = { key: null, type };
        fresh.push(found);
        return found;
    }

    static async _typeFor(spec, lights, plan, server, fresh) {
        const plain = (name) => MVRParser._decode(String(name || '')).replace(/\.gdtf$/i, '').toLowerCase();
        const fits = (type) => lights.every(l => !l.modeName || this._mode(type, l.modeName));
        const data = spec && await plan.gdtf(spec);
        if (data) {
            const type = await GDTFParser.loadFromFile(data, { fileName: /\.gdtf$/i.test(spec) ? spec : `${spec}.gdtf`, log: false });
            const own = PatchManager.getTypes().find(t => t.type.manufacturer === type.manufacturer && t.type.name === type.name && fits(t.type));
            return own || this._new(type, fresh);
        }
        if (!spec) return null;
        const [maker, name] = plain(spec).split('@');
        const known = PatchManager.getTypes().find(({ key, type }) => plain(type.source?.fileName) === plain(spec) || key === FixturePatchManager.typeKeyFor({ manufacturer: maker, name: name || '' }));
        if (known) return known;
        const file = server.find(f => plain(f.name) === plain(spec)) || (name && server.find(f => plain(f.name).replace(/_/g, ' ').startsWith(`${maker}@${name}`.replace(/_/g, ' '))));
        if (!file) return null;
        return this._new(await FixtureLibrary.loadServerFile(file.name), fresh);
    }

    static _mode(type, name) {
        const plain = (s) => String(s).trim().toLowerCase();
        return type.modes.find(m => m.name === name) || type.modes.find(m => plain(m.name) === plain(name)) || null;
    }

    static async _askType(spec, lights, fresh) {
        const what = FixtureLibrary.prettyFileName(spec) || lights[0].name || 'lights without a type';
        const types = PatchManager.getTypes();
        const generic = GenericTypes.LIST.filter(g => !types.some(({ type }) => GenericTypes.isGeneric(type) && type.name === g.name));
        const own = this._sameType(lights);
        const pick = await FGMModal.choose({
            title: `The plan has no GDTF file for ${lights.length} × ${what}. Use…`,
            options: [
                ...(own ? [{ label: `Keep ${own.type.name}, ${own.modeName}`, value: own, color: GS.MENU_BUTTONS.CREATE }] : []),
                { label: 'Leave them out', value: { out: true }, color: GS.MENU_BUTTONS.DANGER },
                ...types.map(({ key, type }) => ({ label: `${type.manufacturer} ${type.name}`, value: { key, type } })),
                ...generic.map(g => ({ label: `Generic ${g.name}`, value: { generic: g.name }, color: GS.MENU_BUTTONS.FIXTURE }))
            ]
        });
        if (!pick) return null;
        if (pick.out) return undefined;
        if (pick.modeName) return pick;
        const found = pick.generic ? this._new(GenericTypes.create(pick.generic), fresh) : { key: pick.key, type: pick.type };
        const { type } = found;
        if (type.modes.length < 2) return found;
        const modeName = await FGMModal.choose({ title: `${type.name}: which mode?`, options: type.modes.map(m => ({ label: `${m.name} (${m.footprint} ch)`, value: m.name })) });
        return modeName ? { ...found, modeName } : null;
    }

    static _sameType(lights) {
        const own = lights.map(l => l.fid && PatchManager.getFixture(l.fid));
        const [first] = own;
        if (!first || !own.every(f => f && f.typeKey === first.typeKey && f.modeName === first.modeName)) return null;
        const type = PatchManager.getType(first.typeKey);
        return type ? { key: first.typeKey, type, modeName: first.modeName } : null;
    }

    static _entry(light, found, mode, notes) {
        const { fid, name, stage, invertPan, invertTilt } = light;
        if (mode === 'places') return fid ? { fid, stage } : null;
        if (!found) return null;
        const dmxMode = this._mode(found.type, found.modeName || light.modeName) || found.type.modes[0];
        if (light.modeName && !found.modeName && !this._mode(found.type, light.modeName)) {
            const text = `there is no mode "${light.modeName}", "${dmxMode.name}" is used`;
            if (!notes.some(([a, b]) => a === found.type.name && b === text)) notes.push([found.type.name, text]);
        }
        const inputs = Object.keys(dmxMode.breaks).map(Number).sort((a, b) => a - b);
        const [first = null, ...more] = light.addresses;
        const breakStarts = Object.fromEntries(more.map((at, i) => [inputs[i + 1], at]).filter(([b]) => b));
        return { fid, name, typeKey: found.key, modeName: dmxMode.name, ...(first || {}), breakStarts, stage, invertPan, invertTilt };
    }

    static _note(notes, done, plan) {
        const range = (fids) => FGMPatchPanel.rangeText(fids);
        const copies = plan.lights.filter(l => l.copy).length;
        if (done.renumbered.length) notes.push([`Light ${range(done.renumbered)}`, `had no free number in the plan and got ${done.renumbered.length === 1 ? 'this one' : 'these'}${copies ? ` (${copies} multipatch)` : ''}`]);
        if (done.unpatched.length) notes.push([`Light ${range(done.unpatched)}`, 'had no address in the plan and got the next free one']);
        if (done.overlaps.length) notes.push([`Light ${range(done.overlaps)}`, '⚠ overlap with the address of another light']);
        if (done.outside.length) notes.push([`Light ${range(done.outside)}`, '⚠ reach over address 512, the channels above it do nothing']);
    }

    static async _show(title, notes) {
        const { window } = FGMModal.openTable({ title, headers: ['What', 'Note'], rows: notes, addLabel: 'OK' });
        while (!['close', 'add'].includes((await FGMModal.nextTableAction()).type)) { }
        HCWDB.removeWindowByWindowId(window.getId());
    }
}

globalThis.FGMMvrImport = FGMMvrImport;
