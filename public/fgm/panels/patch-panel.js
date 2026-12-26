class FGMPatchPanel {
    static open() {
        return FGMPanels.open('patch');
    }

    static view() {
        const fixtures = PatchManager.getAllFixtures();
        const clash = PatchManager.overlappingFids();
        return {
            title: `Patch — ${fixtures.length} fixture${fixtures.length === 1 ? '' : 's'}`,
            headers: ['FID', 'Name', 'Type', 'Mode', 'Address', 'Invert', 'Stage'],
            rows: fixtures.map(f => [
                String(f.fid),
                f.name,
                f.type.shortName || f.type.name,
                `${f.modeName} (${f.size})`,
                f.dmxInputs.map(i => this._address(i)).join(' / ') + (clash.has(f.fid) || f.outside ? ' ⚠' : ''),
                f.invertLabel || '—',
                this._stageText(f.stage)
            ]),
            keys: fixtures.map(f => f.fid),
            addLabel: '+ Add / Import a plan / Clone …',
            removable: true
        };
    }

    static async act({ type, key, col }) {
        if (type === 'add') return this.tools();
        const f = PatchManager.getFixture(key);
        if (!f) return null;
        if (type === 'cell') return this.editCell(f, col);
        if (await this.confirmRemove(f)) await PatchManager.removeFixture(f.fid);
        return null;
    }

    static _address({ universe, address }) {
        return `${universe}.${String(address).padStart(3, '0')}`;
    }

    static _stageText(stage) {
        if (!stage) return '—';
        const num = (v) => String(Math.round(v * 100) / 100);
        const turned = stage.rx || stage.ry || stage.rz;
        return `${num(stage.x)} / ${num(stage.y)} / ${num(stage.z)}${turned ? ' ↻' : ''}`;
    }

    static async confirmRemove(f) {
        const answer = await FGMModal.choose({
            title: `Unpatch FID ${f.fid} "${f.name}"?`,
            options: [
                { label: 'Unpatch', value: 'yes', color: GS.MENU_BUTTONS.DANGER },
                { label: 'Keep', value: 'no' }
            ]
        });
        return answer === 'yes';
    }

    static _targets(f) {
        return Programmer.isSelected(f.fid) ? FixturePatch.fidsOf(Programmer.selection) : [f.fid];
    }

    static async editCell(f, col) {
        switch (col) {
            case 0: {
                const v = await FGMModal.input({
                    label: `FID for ${f.name}`,
                    initial: f.fid,
                    numeric: true,
                    verify: (val) => {
                        const r = FGMModal.verifyInt(1, 99999)(val);
                        if (!r.valid) return r;
                        if (Number(val) !== f.fid && PatchManager.getFixture(Number(val))) return { valid: false, infoText: 'FID in use' };
                        return r;
                    }
                });
                if (v !== null) await PatchManager.updateFixture(f.fid, { fid: Number(v) });
                return null;
            }
            case 1: {
                const v = await FGMModal.input({
                    label: `Name of FID ${f.fid}`,
                    initial: f.name,
                    verify: (val) => String(val).trim() ? { valid: true, infoText: '' } : { valid: false, infoText: 'Empty' }
                });
                if (v !== null) await PatchManager.updateFixture(f.fid, { name: String(v).trim() });
                return null;
            }
            case 2: return this.editType(f);
            case 3: {
                if (f.type.modes.length === 1) return `${f.type.name} has only one mode`;
                const mode = await this.chooseMode(f.type, f.modeName);
                if (!mode) return null;
                await PatchManager.updateFixture(f.fid, { modeName: mode });
                return this._warning(f.fid);
            }
            case 4: return this.editAddress(f);
            case 5: return this.editInvert(f);
            case 6: return this.editStage(f);
        }
        return null;
    }

    static async editType(f) {
        const targets = this._targets(f);
        const what = await FGMModal.choose({
            title: targets.length > 1 ? `Type of ${targets.length} selected lights` : `FID ${f.fid}: ${f.typeName}`,
            options: [
                { label: 'Use another type, keep the programmed data', value: 'swap', color: GS.MENU_BUTTONS.CREATE },
                { label: 'Show what is in this type', value: 'show' }
            ]
        });
        if (what === 'show') { await FGMLibraryPanel.openType(f.typeKey); return null; }
        if (what !== 'swap') return null;
        const typeKey = await this.chooseType();
        if (!typeKey) return null;
        const mode = await this.chooseMode(PatchManager.getType(typeKey));
        if (!mode) return null;
        const { count, moved } = await PatchTools.swapType(targets, typeKey, mode);
        return `✓ ${count} light${count === 1 ? '' : 's'} changed${moved.length ? `, new address for ${this.rangeText(moved)}` : ''}`;
    }

    static async editAddress(f) {
        const inputs = f.dmxInputs;
        let input = inputs[0];
        if (inputs.length > 1) {
            const picked = await FGMModal.choose({
                title: `FID ${f.fid} has ${inputs.length} DMX inputs`,
                options: [
                    ...inputs.map(i => ({ label: `Input ${i.dmxBreak}: ${this._address(i)} (${i.size} ch)${i.own ? '' : ' follows'}`, value: i.dmxBreak })),
                    ...(inputs.some(i => i.dmxBreak > 1 && i.own) ? [{ label: 'All inputs behind each other', value: 'follow', color: GS.MENU_BUTTONS.NONE }] : [])
                ]
            });
            if (!picked) return null;
            if (picked === 'follow') { await PatchManager.updateFixture(f.fid, { breakStarts: {} }); return this._warning(f.fid); }
            input = inputs.find(i => i.dmxBreak === picked);
        }
        const v = await FGMModal.input({ label: `Address of FID ${f.fid}${inputs.length > 1 ? `, input ${input.dmxBreak}` : ''} (universe.address)`, initial: this._address(input), verify: FGMModal.verifyAddress() });
        if (v === null) return null;
        const at = FGMModal.parseAddress(v);
        await PatchManager.updateFixture(f.fid, !input || input.dmxBreak === 1 ? at : { breakStarts: { ...f.breakStarts, [input.dmxBreak]: at } });
        return this._warning(f.fid);
    }

    static async editInvert(f) {
        const targets = this._targets(f);
        const picked = await FGMModal.choose({
            title: targets.length > 1 ? `Invert — ${targets.length} selected fixtures` : `Invert — FID ${f.fid}`,
            multi: true,
            selected: [f.invertPan && 'pan', f.invertTilt && 'tilt'].filter(Boolean),
            options: [
                { label: 'Invert Pan', value: 'pan' },
                { label: 'Invert Tilt', value: 'tilt' }
            ]
        });
        if (!picked) return null;
        const changes = { invertPan: picked.includes('pan'), invertTilt: picked.includes('tilt') };
        await PatchTools.change(targets, changes);
        return targets.length > 1 ? `✓ invert set on ${targets.length} fixtures` : null;
    }

    static get STAGE_FIELDS() {
        return [
            ['x', 'Left − / right +', 'm'], ['y', 'Front − / back +', 'm'], ['z', 'Height', 'm'],
            ['rx', 'Tilt over (0 = hanging, 180 = standing)', '°'], ['ry', 'Lean to the side', '°'], ['rz', 'Turn', '°']
        ];
    }

    static async editStage(f) {
        const targets = this._targets(f);
        while (true) {
            const stage = PatchManager.getFixture(f.fid)?.stage;
            const drawn = new Map(FGMStageView.scene().lights.map(l => [l.fid, l.stage]));
            const at = stage || drawn.get(f.fid);
            const key = await FGMModal.choose({
                title: targets.length > 1 ? `Stage — ${targets.length} selected lights` : `Stage — FID ${f.fid} ${f.name}`,
                options: [
                    ...this.STAGE_FIELDS.map(([k, label, unit]) => ({ label: `${label}: ${at ? at[k] : 0} ${unit}`, value: k })),
                    ...(targets.length > 1 ? [{ label: 'Line them up between two points', value: 'line', color: GS.MENU_BUTTONS.CREATE }] : []),
                    { label: 'Done', value: null, color: GS.MENU_BUTTONS.CONFIRM },
                    ...(stage ? [{ label: 'Take off the stage', value: 'off', color: GS.MENU_BUTTONS.DANGER }] : [])
                ]
            });
            if (!key) return null;
            if (key === 'off') { await PatchTools.change(targets, { stage: null }); return null; }
            if (key === 'line') return this.lineUp(targets);
            const [, label, unit] = this.STAGE_FIELDS.find(([k]) => k === key);
            const limit = unit === 'm' ? 1000 : 360;
            const v = await FGMModal.input({ label: `${label} in ${unit === 'm' ? 'metres' : 'degrees'}`, initial: at ? at[key] : 0, verify: FGMEffectEngine.verifyNumber(-limit, limit) });
            if (v !== null) await PatchTools.setPlaces(targets.filter(fid => PatchManager.getFixture(fid)).map(fid => ({
                fid, stage: { ...(PatchManager.getFixture(fid).stage || drawn.get(fid)), [key]: FGMEffectEngine._parse(v) }
            })));
        }
    }

    static async lineUp(fids) {
        const point = async (label, initial) => {
            const v = await FGMModal.input({ label, initial, verify: (s) => (this._point(s) ? { valid: true, infoText: '' } : { valid: false, infoText: 'x / y / z, e.g. -4 / 0 / 5' }) });
            return v === null ? null : this._point(v);
        };
        const from = await point(`First light ${fids[0]}: x / y / z in metres`, '-4 / 0 / 5');
        if (!from) return null;
        const to = await point(`Last light ${fids[fids.length - 1]}: x / y / z in metres`, `${-from.x} / ${from.y} / ${from.z}`);
        if (!to) return null;
        await PatchTools.lineUp(fids, from, to);
        return `✓ ${fids.length} lights lined up`;
    }

    static _point(text) {
        const n = String(text).split(/[\/;]/).map(s => Number(s.trim().replace(',', '.')));
        return n.length === 3 && n.every(Number.isFinite) ? { x: n[0], y: n[1], z: n[2] } : null;
    }

    static _warning(fid) {
        const f = PatchManager.getFixture(fid);
        const clash = f ? PatchManager.findCollisions(f) : [];
        if (clash.length) return `⚠ ${fid} overlaps ${this.rangeText(clash.map(c => c.fid))}`;
        return f && f.outside ? `⚠ ${f.outsideText}` : null;
    }

    static rangeText(fids) {
        const out = [];
        fids.forEach(fid => {
            const last = out[out.length - 1];
            if (last && fid === last[1] + 1) last[1] = fid; else out.push([fid, fid]);
        });
        return out.map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a} + ${b}` : `${a} Thru ${b}`)).join(' + ');
    }

    static async tools() {
        const tool = await FGMModal.choose({
            title: 'Patch',
            options: [
                { label: 'Add lights', value: 'add', color: GS.MENU_BUTTONS.CREATE },
                { label: 'Import a stage plan (.mvr)', value: 'mvr', color: GS.MENU_BUTTONS.CREATE },
                { label: 'Clone lights with their data', value: 'clone' },
                { label: 'Renumber', value: 'renumber' },
                { label: 'Copy the data of one light to others', value: 'copy' },
                { label: 'Line up on the stage', value: 'line' },
                { label: 'Run a macro (lamp on, reset …)', value: 'macro' }
            ]
        });
        if (tool === 'add') return this.addFlow();
        if (tool === 'mvr') return FGMMvrImport.run();
        if (tool === 'macro') return this.macroFlow();
        if (tool === 'copy') return this.copyFlow();
        if (!tool) return null;
        const fids = await this.askLights({ clone: 'Clone which lights?', renumber: 'Renumber which lights?', line: 'Line up which lights?' }[tool]);
        if (!fids) return null;
        if (tool === 'line') return this.lineUp(fids);

        const first = await FGMModal.input({ label: 'First new FID', initial: PatchManager.nextFreeFid(), verify: FGMModal.verifyInt(1, 99999) });
        if (first === null) return null;
        if (tool === 'renumber') {
            await PatchTools.renumber(fids, Number(first));
            return `✓ ${fids.length} lights renumbered`;
        }
        const count = await FGMModal.input({ label: `How many copies of ${this.rangeText(fids)}?`, initial: 1, verify: FGMModal.verifyInt(1, 512) });
        if (count === null) return null;
        const data = await FGMModal.choose({
            title: 'The copies…',
            options: [
                { label: 'do the same in groups, presets, cues and effects', value: 'same', color: GS.MENU_BUTTONS.CREATE },
                { label: 'are only patched', value: 'empty' }
            ]
        });
        if (!data) return null;
        const made = await PatchTools.clone(fids, { count: Number(count), fid: Number(first), data: data === 'same' });
        return made.errors.length ? `⚠ ${made.errors[0]}` : `✓ new: ${this.rangeText(made.fids)}`;
    }

    static async askLights(label) {
        const v = await FGMModal.input({ label, initial: this.rangeText(FixturePatch.fidsOf(Programmer.selection)), keys: 'lights', verify: FGMModal.verifyLights() });
        return v === null ? null : FGMModal.parseLights(v);
    }

    static async copyFlow() {
        const from = await FGMModal.input({ label: 'Copy the data of which light?', initial: FixturePatch.fidsOf(Programmer.selection)[0] ?? '', keys: 'lights', verify: FGMModal.verifyLights(1) });
        if (from === null) return null;
        const [source] = FGMModal.parseLights(from);
        const to = await this.askLights(`${source} → to which lights? What they did in the same places is replaced`);
        if (!to) return null;
        const targets = to.filter(fid => fid !== source);
        await PatchTools.copyData(source, targets);
        return `✓ copied ${source} to ${this.rangeText(targets)}`;
    }

    static async macroFlow() {
        const fids = FixturePatch.fidsOf(Programmer.selection);
        const names = [...new Set(fids.flatMap(fid => PatchManager.getFixture(fid)?.macros.map(m => m.name) || []))];
        if (!fids.length) return '⚠ select the lights first';
        if (!names.length) return '⚠ the selected lights have no macros in their GDTF file';
        const name = await FGMModal.choose({
            title: `Macro for ${this.rangeText(fids)}`,
            options: [...names.map(n => ({ label: n, value: n })), { label: 'Stop', value: 'off', color: GS.MENU_BUTTONS.NONE }]
        });
        if (!name) return null;
        const r = await ConsoleLink.Console.run(`Macro "${name.replace(/"/g, '')}"`);
        return r.ok ? `✓ ${r.message}` : `⚠ ${r.error}`;
    }

    static async chooseType() {
        const loaded = PatchManager.getTypes();
        const files = await FixtureLibrary.listServerFiles();
        const generic = GenericTypes.LIST.filter(g => !loaded.some(({ type }) => GenericTypes.isGeneric(type) && type.name === g.name));

        const choice = await FGMModal.choose({
            title: 'Fixture type  (green = already in show)',
            options: [
                ...loaded.map(({ key, type }) => ({ label: `${type.manufacturer} ${type.name}`, value: { key }, color: GS.MENU_BUTTONS.CREATE })),
                ...generic.map(g => ({ label: `Generic ${g.name}`, value: { generic: g.name }, color: GS.MENU_BUTTONS.FIXTURE })),
                ...files.filter(file => !FixtureLibrary.loadedKeyForFile(file.name))
                    .map(file => ({ label: FixtureLibrary.prettyFileName(file.name), value: { file: file.name } }))
            ]
        });
        if (!choice) return null;
        if (choice.key) return choice.key;
        if (choice.generic) return PatchManager.addType(GenericTypes.create(choice.generic));
        return FixtureLibrary.importServerFile(choice.file);
    }

    static async chooseMode(type, current = null) {
        if (type.modes.length === 1) return type.modes[0].name;
        return FGMModal.choose({
            title: `${type.name} — DMX mode`,
            options: type.modes.map(m => ({
                label: `${m.name} (${FixturePatch.sizeOf(m)} ch)`,
                value: m.name,
                selected: m.name === current
            }))
        });
    }

    static async addFlow() {
        const typeKey = await this.chooseType();
        if (!typeKey) return null;
        const type = PatchManager.getType(typeKey);
        if (!type) return '⚠ the type did not arrive from the server, try again';

        const modeName = await this.chooseMode(type);
        if (!modeName) return null;
        const mode = type.modes.find(m => m.name === modeName);

        const count = await FGMModal.input({ label: `How many ${type.name}?`, initial: 1, verify: FGMModal.verifyInt(1, 512) });
        if (count === null) return null;

        const fid = await FGMModal.input({ label: 'First FID', initial: PatchManager.nextFreeFid(), verify: FGMModal.verifyInt(1, 99999) });
        if (fid === null) return null;

        const addr = await FGMModal.input({
            label: `Start address (universe.address) — ${FixturePatch.sizeOf(mode)} ch each`,
            initial: this._address(PatchManager.nextFreeAddress(FixturePatch.sizeOf(mode))),
            verify: FGMModal.verifyAddress()
        });
        if (addr === null) return null;
        const { universe, address } = FGMModal.parseAddress(addr);

        const result = await PatchManager.patch({ typeKey, modeName, count: Number(count), fid: Number(fid), universe, address });
        return result.errors.length
            ? `⚠ ${result.errors[0]}${result.errors.length > 1 ? ` (+${result.errors.length - 1})` : ''}`
            : `✓ patched ${result.fixtures.length}`;
    }
}

globalThis.FGMPatchPanel = FGMPatchPanel;
