class FGMEffectEngine {
    static _timer = null;

    static get MODAL() { return { ID: 1013, LOCATION_ID: '0.013' }; }
    static get CURVE_COLORS() { return GS.EFFECTS.CURVE_COLORS; }

    static init() {
        const queue = () => this.queueRedraw();
        Programmer.on(queue);
        PatchManager.on(queue);
        Effects.on(() => { this._live = new WeakMap(); queue(); });
        Pools.on((event) => { if (event !== 'runtime') { this._live = new WeakMap(); queue(); } });
        Speed.on(queue);
        let poolSig = null;
        Effects.on(() => {
            const sig = JSON.stringify(Effects.list().map(e => [e.preset, e.name, e.running, e.fids.length]));
            if (sig === poolSig) return;
            poolSig = sig;
            Promise.resolve().then(() => FGMMapping.refreshEffectPools());
        });
        FixtureGrid.on(queue);
        ConsoleLink.on(queue);
        this._timer = setInterval(() => {
            if (this.visibleFields().some(f => Effects.list().some(e => e.running))) HCWRender.updateFrame();
        }, 50);
    }

    static queueRedraw() {
        if (typeof HCWRender !== 'undefined' && this.visibleFields().length) HCWRender.updateFrame();
    }

    static fields() {
        if (typeof HCWDB === 'undefined') return [];
        return HCWDB.getWindows()
            .map(w => ({ w, f: w.getContextField && w.getContextField() }))
            .filter(({ f }) => f instanceof HCWEffectEngineField);
    }

    static visibleFields() {
        return this.fields().filter(({ w }) => !w.getHiddenStatus()).map(({ f }) => f);
    }

    static _live = new WeakMap();

    static live(effect) {
        if (effect.wave !== 'steps') return effect;
        if (!this._live.has(effect)) this._live.set(effect, { ...effect, lightPoints: EffectsStore.lightPoints(effect) });
        return this._live.get(effect);
    }

    static cyclesOf(effect) {
        const st = DMXOutput.status;
        if (!effect || !effect.running || !st || !st.effectCycles || st.effectCycles[effect.id] === undefined) return null;
        const dt = performance.now() - (DMXOutput._statusAt || performance.now());
        return st.effectCycles[effect.id] + dt * SpeedGroups.of(effect) * (effect.rate || 1) / 60000;
    }

    static _num(v) {
        return String(Math.round(Number(v) * 100) / 100);
    }

    static waveLabel(e) {
        if (e.wave === 'steps') return `${(e.steps || []).length} steps`;
        if (e.wave === 'custom') return `curve ${(e.points || []).length}pt`;
        if (e.wave === 'square' && !(e.duty > 0)) return 'chase';
        return e.wave;
    }

    static countLabel(refs) {
        const children = refs.filter(ref => typeof ref === 'string').length;
        const fixtures = refs.length - children;
        const part = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : null);
        return [part(fixtures, 'fixture', 'fixtures'), part(children, 'child', 'children')].filter(Boolean).join(' + ') || 'no fixtures';
    }

    static rangeLabel(e) {
        if (e.mode === 'relative') return `± ${Math.round((e.size ?? 0) * 50)}%`;
        return `${Math.round((e.low ?? 0) * 100)}–${Math.round((e.high ?? 1) * 100)}%`;
    }

    static prettyAttribute(attribute) {
        const f = PatchManager.getAllFixtures().find(x => x.type.attributes[attribute]);
        const pretty = f && f.type.attributes[attribute].pretty;
        return typeof FGMFixtureSheet !== 'undefined' ? FGMFixtureSheet.columnLabel(attribute, pretty) : attribute;
    }

    static verifyNumber(min, max) {
        return FGMModal._numeric((v) => {
            const n = Number(String(v).trim().replace(',', '.'));
            if (String(v).trim() === '' || !Number.isFinite(n)) return { valid: false, infoText: 'Number' };
            if (n < min || n > max) return { valid: false, infoText: `${min} … ${max}` };
            return { valid: true, infoText: '' };
        });
    }

    static _parse(v) {
        return Number(String(v).trim().replace(',', '.'));
    }

    static settingsButtons(e) {
        const off = !e;
        const phaser = !!e && e.wave === 'steps';
        return [
            [
                { key: 'attribute', label: e ? this.prettyAttribute(e.attribute) : 'Attribute', weight: 1.2, disabled: off || phaser },
                { key: 'range', label: e ? (phaser ? 'Range: steps' : `Range ${this.rangeLabel(e)}`) : 'Range', weight: 1.2, disabled: off || phaser },
                { key: 'bpm', label: e ? `${SpeedGroups.clean(e.speedGroup) ? `${e.speedGroup}: ` : ''}${this._num(SpeedGroups.of(e))} BPM` : 'BPM', active: !!(e && SpeedGroups.clean(e.speedGroup)), disabled: off },
                { key: 'spread', label: e ? `Spread ${Math.round((e.spread ?? 1) * 100)}%` : 'Spread', disabled: off },
                { key: 'direction', label: e ? `Order ${FixtureGridStore.directionIcon(e.direction)}` : 'Order', disabled: off }
            ],
            [
                { key: 'wings', label: e ? `Wings ${e.wings || 1}` : 'Wings', disabled: off },
                { key: 'blocks', label: e ? `Blocks ${e.blocks || 1}` : 'Blocks', disabled: off },
                { key: 'groups', label: e ? `Groups ${e.groups || 'off'}` : 'Groups', disabled: off },
                { key: 'use-selection', label: 'Fixtures ← selection', weight: 1.4, disabled: off },
                { key: 'rename', label: 'Name', disabled: off },
                { key: 'run', label: e && e.running ? '■ Stop' : '▶ Run', active: !!(e && e.running), disabled: off },
                { key: 'delete', label: 'Delete', bg: GS.MENU_BUTTONS.DANGER_SOFT, disabled: off }
            ]
        ];
    }

    static _firstPoints(e) {
        return (this.live(e).lightPoints || []).find(p => p.length) || [{ pos: 0, value: 0, curve: 'smooth' }];
    }

    static curvesFor(group) {
        return group.map((e, i) => {
            const idx = Effects.list().indexOf(e);
            return {
                id: e.id,
                label: this.prettyAttribute(e.attribute),
                color: group.length > 1 ? this.CURVE_COLORS[i % 4] : HCWEffectEngineField.effectColor(Math.max(0, idx)),
                effect: e.wave === 'steps' ? { ...e, wave: 'custom', points: this._firstPoints(e) } : { ...e, points: e.points ? e.points.map(p => ({ ...p })) : null },
                rangeTop: e.mode === 'relative' ? `+${Math.round((e.size ?? 0.2) * 50)}%` : `${Math.round((e.high ?? 1) * 100)}%`,
                rangeBottom: e.mode === 'relative' ? `−${Math.round((e.size ?? 0.2) * 50)}%` : `${Math.round((e.low ?? 0) * 100)}%`
            };
        });
    }

    static syncCurve(field, selected) {
        const editor = field.curveEditor;
        if (editor.dragging) return;
        const group = Effects.groupOf(selected);
        const active = Math.max(0, group.indexOf(selected));
        const sig = JSON.stringify(group.map(e => [e.id, e.wave, e.points, e.duty, e.fids, e.slots, e.spread, e.wings, e.phase, e.mode, e.size, e.low, e.high, e.bpm, e.rate, e.running, e.attribute, e.speedGroup, e.blocks, e.groups, e.wave === 'steps' ? this._firstPoints(e) : null]));
        if (sig !== field._curveSig) {
            field._curveSig = sig;
            editor.setCurves(this.curvesFor(group), active, false);
            editor.setCyclesSource(() => this.cyclesOf(Effects.get(selected.id)), false);
        }
        const pts = editor._points();
        const sel = pts && editor.selected !== null ? pts[editor.selected] : null;
        const transition = sel ? sel.curve : (pts && pts.every(p => p.curve === pts[0].curve) ? pts[0].curve : 'mixed');
        const room = editor.renderProps.graph ? Math.floor(editor.renderProps.graph.w / this.TAB_WIDTH) : 12;
        const tabs = group.length < 2 ? [] : group.length + 6 > Math.max(8, room)
            ? [{ key: 'tabs', label: `${active + 1}/${group.length} ${this.prettyAttribute(selected.attribute)} ▾`, active: true, color: this.CURVE_COLORS[active % 4] }]
            : group.map((g, i) => ({ key: `tab:${g.id}`, label: this.prettyAttribute(g.attribute), active: g.id === selected.id, color: this.CURVE_COLORS[i % 4] }));
        if (selected.wave === 'steps') {
            editor.selected = null;
            editor.hint = 'The curve comes from the steps: tap Steps, or change the presets';
            editor.label = `Phaser — ${selected.name}`;
            editor.subtitle = `${this.countLabel(selected.fids)} · ${(selected.steps || []).map(s => EffectsStore.stepLabel(s)).join(' → ')}`;
            editor.toolbar = [
                ...tabs,
                { key: 'steps', label: 'Steps ▾' },
                { key: 'step-programmer', label: '+ Programmer', disabled: !Programmer.hasValues() },
                { key: 'step-curve', label: `Curve: ${selected.stepCurve || 'smooth'}` }
            ];
            return;
        }
        editor.hint = '';
        editor.label = `Curve — ${selected.name}`;
        editor.subtitle = `${this.prettyAttribute(selected.attribute)} · ${this.countLabel(selected.fids)} · ${EffectCurve.slotCount(selected)} phase steps`;
        editor.toolbar = [
            ...tabs,
            { key: 'template', label: 'Template ▾' },
            { key: 'copy-curve', label: 'Copy from ▾', disabled: !this._curveSources(selected).length },
            { key: 'remove', label: '− Point', disabled: !pts || pts.length <= 1 },
            { key: 'add', label: '+ Point', disabled: !pts },
            { key: 'even', label: 'Even', disabled: !pts || pts.length < 2 },
            { key: 'transition', label: `Curve: ${transition}${sel ? '' : ' (all)'}`, disabled: !pts }
        ];
    }

    static _curveSources(effect) {
        return Effects.list().filter(e => e.id !== effect.id && e.wave !== 'steps');
    }

    static async handle(field, intent, data) {
        try {
            switch (intent) {
                case 'select-toggle': Programmer.toggle(data.fid); return;
                case 'select-box': Programmer.select(data.fids, 'add'); return;
                case 'grid-move': return this._gridMove(field, data);
                case 'effect-select': this._select(field, data.id); return;
                case 'effect-toggle': Effects.toggle(data.id); return;
                case 'button': return await this._button(field, data.key);
                case 'curve': return await this._curve(field, data);
            }
        } catch (e) {
            console.error('Effect engine:', e);
            field.flash(`⚠ ${e.message}`);
        }
    }

    static _gridMove(field, { fid, dx, dy, cx, cy }) {
        const sel = FixturePatch.fidsOf(Programmer.selection);
        fid = FixturePatch.fidOf(fid);
        if (sel.includes(fid) && sel.length > 1) {
            FixtureGrid.moveGroup(sel, dx, dy);
        } else if (cx >= 0 && cy >= 0) {
            FixtureGrid.move(fid, cx, cy);
        }
    }

    static get TAB_WIDTH() { return 60; }

    static _select(field, id) {
        field.selectedEffectId = id;
        field.curveEditor.selected = null;
        field._curveSig = null;
        field.updateFrame();
    }

    static titleOf(field) {
        const e = field.modal && Effects.get(field.selectedEffectId);
        return e ? `Effect Engine — Effect ${e.preset}: ${e.name}` : field.getLabel();
    }

    static _selected(field) {
        const e = Effects.get(field.selectedEffectId);
        if (!e && field.selectedEffectId) field.selectedEffectId = null;
        return e;
    }

    static async _sub(field, fn) {
        field._sub = true;
        try {
            return await fn();
        } finally {
            setTimeout(() => { field._sub = false; }, 0);
            const win = this.fields().find(({ f }) => f === field)?.w;
            if (field.modal && win) FGMModal.showOnly(win);
            else { FGMShowHandler.setPageCursor(); HCWRender.updateFrame(); }
        }
    }

    static async _button(field, key) {
        const e = this._selected(field);
        switch (key) {
            case 'close': GlobalInterrupter.resolveEvent('ACTION_EFFECT_ENGINE_CLOSE', {}); return;
            case 'mode-select': field.gridMode = 'select'; field.updateFrame(); return;
            case 'mode-move': field.gridMode = 'move'; field.updateFrame(); return;
            case 'children': field.showChildren = !field.showChildren; field.updateFrame(); return;
            case 'select-all':
                if (field.splitsChildren()) Programmer.select(PatchManager.getAllUnits().map(u => u.ref));
                else Programmer.selectAll();
                return;
            case 'select-none': Programmer.clearSelection(); return;
            case 'select-effect': if (e) Programmer.select(e.fids); return;
            case 'stop-all': Effects.stopAll(); return;
            case 'arrange': {
                const cols = await this._sub(field, () => FGMModal.choose({
                    title: 'Arrange the grid in patch order',
                    options: [1, 2, 3, 4, 6, 8, 10, 12, 16].map(n => ({ label: `${n} per row`, value: n }))
                }));
                if (cols) { FixtureGrid.arrange(cols); field.gridScrollX = 0; field.gridScrollY = 0; }
                return;
            }
            case 'new': return this._newEffect(field);
        }
        if (!e) return;
        switch (key) {
            case 'run': Effects.toggle(e.id); return;
            case 'attribute': {
                const a = await this._sub(field, () => this.chooseAttribute(e.fids, e.attribute));
                if (a) Effects.update(e.id, { attribute: a });
                return;
            }
            case 'range': {
                const mode = await this._sub(field, () => FGMModal.choose({
                    title: 'Range',
                    options: [
                        { label: 'Absolute — between low and high', value: 'absolute', selected: e.mode !== 'relative' },
                        { label: 'Relative — around the programmed value', value: 'relative', selected: e.mode === 'relative' }
                    ]
                }));
                if (!mode) return;
                if (mode === 'relative') {
                    const v = await this._sub(field, () => FGMModal.input({ label: 'Size ± % around the programmed value', initial: Math.round((e.size ?? 0.2) * 50), verify: this.verifyNumber(0, 50) }));
                    if (v !== null) Effects.update(e.id, { mode, size: this._parse(v) / 50 });
                } else {
                    const lo = await this._sub(field, () => FGMModal.input({ label: 'Low %', initial: Math.round((e.low ?? 0) * 100), verify: this.verifyNumber(0, 100) }));
                    if (lo === null) return;
                    const hi = await this._sub(field, () => FGMModal.input({ label: 'High %', initial: Math.round((e.high ?? 1) * 100), verify: this.verifyNumber(0, 100) }));
                    if (hi === null) return;
                    Effects.update(e.id, { mode, low: this._parse(lo) / 100, high: this._parse(hi) / 100 });
                }
                return;
            }
            case 'bpm': {
                const own = SpeedGroups.clean(e.speedGroup);
                const source = await this._sub(field, () => FGMModal.choose({
                    title: `Speed of ${e.name}`,
                    options: [
                        { label: `Own speed (${this._num(e.bpm)} BPM)`, value: 'own', selected: !own },
                        ...SpeedGroups.KEYS.map(k => ({ label: `Speed ${k} (${Speed.bpm(k)} BPM)`, value: k, selected: own === k, color: MappingCore.SPEED_KEYS.find(s => s.speed === k).color }))
                    ]
                }));
                if (!source) return;
                if (source !== 'own') { Effects.update(e.id, { speedGroup: source }); return; }
                const v = await this._sub(field, () => FGMModal.input({ label: 'Speed in BPM (cycles per minute)', initial: e.bpm, verify: this.verifyNumber(0, 6000) }));
                if (v !== null) Effects.update(e.id, { bpm: this._parse(v), speedGroup: null });
                return;
            }
            case 'spread': {
                const v = await this._sub(field, () => FGMModal.input({ label: 'Spread over the phase steps in % of a cycle (0 = all together, 100 = evenly)', initial: Math.round((e.spread ?? 1) * 100), verify: this.verifyNumber(0, 100) }));
                if (v !== null) Effects.update(e.id, { spread: this._parse(v) / 100 });
                return;
            }
            case 'wings': {
                const v = await this._sub(field, () => FGMModal.input({ label: 'Wings (1 = off, 2 = mirrored from the middle …)', initial: e.wings || 1, verify: FGMModal.verifyInt(1, 64) }));
                if (v !== null) Effects.update(e.id, { wings: Number(v) });
                return;
            }
            case 'blocks': {
                const v = await this._sub(field, () => FGMModal.input({ label: 'Blocks: how many neighbours do the same (1 = every light alone)', initial: e.blocks || 1, verify: FGMModal.verifyInt(1, 512) }));
                if (v !== null) Effects.update(e.id, { blocks: Number(v) });
                return;
            }
            case 'groups': {
                const v = await this._sub(field, () => FGMModal.input({ label: 'Groups: the wave starts again after this many lights (0 = off)', initial: e.groups || 0, verify: FGMModal.verifyInt(0, 512) }));
                if (v !== null) Effects.update(e.id, { groups: Number(v) });
                return;
            }
            case 'direction': {
                const dir = await this._sub(field, () => FGMModal.choose({
                    title: 'Phase order — from the grid (same column / row / ring = same phase)',
                    options: FixtureGridStore.DIRECTIONS.map(d => ({ label: d.label, value: d.key, selected: d.key === (e.direction || 'selection') }))
                }));
                if (!dir) return;
                const picked = dir === 'selection' ? Programmer.selection.filter(ref => e.fids.includes(ref)) : [];
                await Effects.setFixtures(e.id, [...picked, ...e.fids.filter(ref => !picked.includes(ref))], dir);
                if (dir === 'selection' && !picked.length) field.flash('Order kept — select the lights in the order you want, then choose Selection order again', 6000);
                return;
            }
            case 'use-selection': {
                const sel = [...Programmer.selection];
                if (!sel.length) { field.flash('⚠ select fixtures in the grid first'); return; }
                await Effects.setFixtures(e.id, sel);
                field.flash(`✓ ${e.name} now runs on ${this.countLabel(sel)}`);
                return;
            }
            case 'rename': {
                const v = await this._sub(field, () => FGMModal.input({ label: 'Effect name', initial: e.name }));
                if (v !== null && String(v).trim()) Effects.update(e.id, { name: String(v).trim() });
                return;
            }
            case 'delete': {
                const ok = await this._sub(field, () => FGMModal.choose({
                    title: `Delete ${e.name}${Effects.groupOf(e).length > 1 ? ' (and the other parts of this effect)' : ''}?`,
                    options: [{ label: 'Delete', value: 'yes', color: GS.MENU_BUTTONS.DANGER }, { label: 'Keep', value: 'no' }]
                }));
                if (ok === 'yes') { await Effects.remove(e.id); field.selectedEffectId = null; }
                return;
            }
        }
    }

    static async _newEffect(field) {
        const fids = [...Programmer.selection];
        const slot = Effects.nextFreePreset();
        const created = await this._sub(field, () => this.makePreset(slot, fids));
        if (!created) return;
        field.selectedEffectId = created.id;
        field._curveSig = null;
        field.flash(fids.length
            ? `✓ Effect ${created.preset} "${created.name}" running on ${this.countLabel(fids)}`
            : `✓ Effect ${created.preset} "${created.name}" made — select fixtures and tap it in the Effects pool`);
    }

    static async makePreset(slot, fids = []) {
        const scope = fids.length ? fids : PatchManager.getAllFixtures().map(f => f.fid);
        const templates = EffectsStore.TEMPLATES.filter(t => {
            if (!t.build) return true;
            return t.build().every(d => scope.some(ref => { const target = PatchManager.getTarget(ref); return !!target && EffectsStore.supports(target, d.attribute); }));
        });
        const key = await FGMModal.choose({
            title: `Make effect ${slot} — template`,
            options: templates.map(t => ({ label: t.label, value: t.key }))
        });
        if (!key) return null;

        if (key === 'phaser') {
            const steps = await this.chooseSteps();
            if (!steps) return null;
            const made = await Effects.createPhaser(steps, fids, { preset: slot });
            return made && made[0] ? Effects.get(made[0].id) || made[0] : null;
        }

        let drafts;
        if (key === 'custom') {
            const attribute = await this.chooseAttribute(scope);
            if (!attribute) return null;
            drafts = [{ name: `${this.prettyAttribute(attribute)} Wave`, attribute, wave: 'sine', mode: 'absolute', low: 0, high: 1, bpm: 30, spread: 1 }];
        } else {
            drafts = EffectsStore.TEMPLATES.find(t => t.key === key).build();
        }
        const label = EffectsStore.TEMPLATES.find(t => t.key === key)?.label;
        if (drafts.length > 1 && label) drafts = drafts.map(d => ({ ...d, name: label }));
        const created = await Effects.create(drafts, fids, { direction: 'right', preset: slot, running: fids.length > 0 });
        return created && created[0] ? Effects.get(created[0].id) || created[0] : null;
    }

    static async chooseSteps(current = []) {
        const now = EffectsStore.programmerStep();
        const key = (s) => `${s.pool}|${s.slot}`;
        const options = [
            ...(now ? [{ label: 'Programmer values now', value: 'programmer', color: GS.MENU_BUTTONS.CREATE }] : []),
            ...current.map((s, i) => (s.values ? { label: `Step ${i + 1}: ${EffectsStore.stepLabel(s)}`, value: `old|${i}`, color: GS.MENU_BUTTONS.SUBMENU } : null)).filter(Boolean),
            ...FGMPools.TYPES.filter(t => t.featureGroups !== undefined).flatMap(t => Object.keys(FGMShowHandler.getShowFile().memory?.pools?.[t.key] || {}).map(Number).sort((a, b) => a - b)
                .filter(slot => Pools.getSlot(t.key, slot)?.values)
                .map(slot => ({ label: `${t.short} ${slot} · ${Pools.getSlot(t.key, slot).name}`, value: `${t.key}|${slot}`, color: t.color })))
        ];
        if (options.length < 2) { FGMPools._fail('Phaser: store two presets or more first'); return null; }
        const picked = await FGMModal.choose({
            title: 'Steps of the phaser: tap them in their order',
            multi: true,
            ordered: true,
            selected: current.map((s, i) => (s.values ? `old|${i}` : key(s))),
            options
        });
        if (!picked) return null;
        const steps = picked.map(v => {
            if (v === 'programmer') return now;
            const [a, b] = v.split('|');
            return a === 'old' ? current[Number(b)] : { pool: a, slot: Number(b) };
        });
        if (steps.length < 2) { FGMPools._fail('A phaser needs two steps or more'); return null; }
        return steps;
    }

    static async chooseAttribute(fids, current = null) {
        const seen = new Map();
        fids.forEach(fid => {
            const f = PatchManager.getTarget(fid);
            if (!f) return;
            f.attributes.forEach(a => {
                if (a === 'NoFeature' || seen.has(a)) return;
                seen.set(a, f.type.attributes[a]?.featureGroup || 'Other');
            });
            if (EffectsStore.supports(f, EffectsStore.RAINBOW)) seen.set(EffectsStore.RAINBOW, 'Color');
        });
        if (!seen.size) return null;
        const order = FGMFixtureSheet.GROUP_ORDER;
        const rank = (g) => { const i = order.indexOf(g); return i === -1 ? order.length : i; };
        const list = [...seen.entries()].sort((a, b) => rank(a[1]) - rank(b[1]));
        return FGMModal.choose({
            title: 'Attribute',
            options: list.map(([a, g]) => ({
                label: `${this.prettyAttribute(a)}  (${g})`,
                value: a,
                selected: a === current,
                color: FGMMapping._darken(FGMFixtureSheet.GROUP_COLORS[g] || GS.FEATURE_GROUPS.COLOR_FALLBACK, 0.6)
            }))
        });
    }

    static async _curve(field, data) {
        const editor = field.curveEditor;
        const e = this._selected(field);
        if (!e) return;

        if (data.type === GLOBAL_TYPES.ACTIONS.CURVE_EDITOR_UPDATES.CHANGE) {
            if (e.wave === 'steps') {
                if (data.final) { field._curveSig = null; field.flash('The steps make this curve: change the presets or tap Steps'); }
                return;
            }
            field._pendingPoints = data.points;
            const send = () => {
                field._sendTimer = null;
                if (field._pendingPoints) Effects.update(field.selectedEffectId, { wave: 'custom', points: field._pendingPoints });
                field._pendingPoints = null;
            };
            if (data.final) { clearTimeout(field._sendTimer); send(); }
            else if (!field._sendTimer) field._sendTimer = setTimeout(send, 40);
            return;
        }
        if (data.type !== GLOBAL_TYPES.ACTIONS.CURVE_EDITOR_UPDATES.BUTTON) return;

        const key = data.key;
        const pts = editor._points();
        if (key.startsWith('tab:')) {
            this._select(field, key.slice(4));
            return;
        }
        switch (key) {
            case 'tabs': {
                const id = await this._sub(field, () => FGMModal.choose({
                    title: `Attribute of ${e.name}`,
                    options: Effects.groupOf(e).map(g => ({ label: this.prettyAttribute(g.attribute), value: g.id, selected: g.id === e.id }))
                }));
                if (id) this._select(field, id);
                return;
            }
            case 'steps': {
                const steps = await this._sub(field, () => this.chooseSteps(e.steps || []));
                if (steps) field.selectedEffectId = await Effects.setSteps(e.id, steps) || field.selectedEffectId;
                field._curveSig = null;
                return;
            }
            case 'step-programmer':
                field.selectedEffectId = await Effects.addProgrammerStep(e.id) || field.selectedEffectId;
                field._curveSig = null;
                return;
            case 'step-curve': {
                const list = EffectCurve.TRANSITIONS;
                Effects.update(e.id, { stepCurve: list[(list.indexOf(e.stepCurve || 'smooth') + 1) % list.length] });
                field._curveSig = null;
                return;
            }
            case 'copy-curve': {
                const from = await this._sub(field, () => FGMModal.choose({
                    title: `${e.name} gets the curve of…`,
                    options: this._curveSources(e).map(o => ({ label: `${o.preset} ${o.name} · ${this.prettyAttribute(o.attribute)} (${this.waveLabel(o)})`, value: o.id }))
                }));
                if (from) { await Effects.copyCurve(from, e.id); editor.selected = null; field._curveSig = null; }
                return;
            }
            case 'template': {
                const n = EffectCurve.stepCount(e);
                const choice = await this._sub(field, () => FGMModal.choose({
                    title: `Curve template for ${e.name}`,
                    options: [
                        ...EffectCurve.TEMPLATES.filter(t => t.key !== 'chase').map(t => ({ label: t.label, value: t.key })),
                        { label: 'Chase — one phase step at a time (follows the fixture count)', value: 'chase' },
                        { label: 'Random — new value every cycle', value: 'random' }
                    ]
                }));
                if (!choice) return;
                if (choice === 'chase') Effects.update(e.id, { wave: 'square', duty: 0, points: null });
                else if (choice === 'random') Effects.update(e.id, { wave: 'random', points: null });
                else Effects.update(e.id, { wave: 'custom', points: EffectCurve.TEMPLATES.find(t => t.key === choice).build(n) });
                editor.selected = null;
                field._curveSig = null;
                return;
            }
            case 'remove': {
                if (!pts || pts.length <= 1) return;
                const idx = editor.selected !== null ? editor.selected : pts.length - 1;
                const next = pts.filter((_, i) => i !== idx).map(p => ({ ...p }));
                if (idx === 0) next[0].pos = 0;
                editor.selected = null;
                editor._setPoints(next, true);
                return;
            }
            case 'add': {
                if (!pts) return;
                let best = 0, bestLen = -1;
                pts.forEach((p, i) => {
                    const nextPos = i + 1 < pts.length ? pts[i + 1].pos : 1 + pts[0].pos;
                    if (nextPos - p.pos > bestLen) { bestLen = nextPos - p.pos; best = i; }
                });
                let pos = pts[best].pos + bestLen / 2;
                pos = Math.min(1 - EffectCurve.MIN_GAP, HCWCurveEditorField.snap(pos - Math.floor(pos), 1 / 96));
                const value = Math.round(EffectCurve.evalPoints(pts, pos) * 100) / 100;
                const next = [...pts.map(p => ({ ...p })), { pos, value, curve: pts[best].curve }].sort((a, b) => a.pos - b.pos);
                editor.selected = next.findIndex(p => p.pos === pos);
                editor._setPoints(next, true);
                return;
            }
            case 'even':
                if (pts && pts.length >= 2) editor._setPoints(pts.map((p, i) => ({ ...p, pos: i / pts.length })), true);
                return;
            case 'transition': {
                if (!pts) return;
                const list = EffectCurve.TRANSITIONS;
                if (editor.selected !== null) {
                    const next = pts.map(p => ({ ...p }));
                    next[editor.selected].curve = list[(list.indexOf(next[editor.selected].curve) + 1) % list.length];
                    editor._setPoints(next, true);
                } else {
                    const cur = pts.every(p => p.curve === pts[0].curve) ? pts[0].curve : list[list.length - 1];
                    const to = list[(list.indexOf(cur) + 1) % list.length];
                    editor._setPoints(pts.map(p => ({ ...p, curve: to })), true);
                }
                return;
            }
        }
    }

    static async openModal({ effectId = null } = {}) {
        const open = HCWDB.getWindowById(this.MODAL.ID);
        if (open) {
            if (effectId) { open.getContextField().selectedEffectId = effectId; open.getContextField()._curveSig = null; HCWRender.updateFrame(); }
            return;
        }
        const field = new HCWEffectEngineField('Effect Engine').setLocationId(this.MODAL.LOCATION_ID);
        field.modal = true;
        const last = this.fields()[0]?.f;
        field.selectedEffectId = effectId || (last ? last.selectedEffectId : null);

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
        HCWRender.updateFrame();

        while (true) {
            const { GlobalActionType } = await GlobalInterrupter.waitForSome(
                GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED,
                'ACTION_EFFECT_ENGINE_CLOSE'
            );
            if (GlobalActionType === GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED && field._sub) continue;
            break;
        }
        FGMModal.close(win);
    }
}

globalThis.FGMEffectEngine = FGMEffectEngine;
