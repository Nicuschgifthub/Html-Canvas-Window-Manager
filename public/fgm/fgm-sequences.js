class FGMSequences {

    static get MODAL() { return { ID: 1014, LOCATION_ID: '0.014' }; }

    static init() {
        const queue = () => this.queueRedraw();
        Sequences.on(queue);
        Pools.on(queue);
        PatchManager.on(queue);
        ConsoleLink.on(queue);

        let poolSig = null;
        Sequences.on(() => {
            const sig = JSON.stringify([
                Sequences.list().map(({ slot, sequence }) => [slot, sequence.name, sequence.cues.length]),
                Object.entries(Sequences.runtime).map(([slot, r]) => [slot, r.cueNo, r.paused, r.releasing])
            ]);
            if (sig === poolSig) return;
            poolSig = sig;
            Promise.resolve().then(() => FGMMapping.refreshSequencePools());
        });
        Sequences.on((event) => { if (event === 'runtime') this.updatePoolProgress(); });
    }

    static get PHASE_LABELS() {
        return { time: 'time', fade: 'fade', delay: 'delay', on: 'on', paused: 'paused', release: 'off' };
    }

    static phaseInfo(run) {
        if (!run) return null;
        const phase = run.phase || (run.releasing ? 'release' : run.waiting ? 'time' : run.fading ? 'fade' : 'on');
        const pct = `${Math.round((run.progress || 0) * 100)} %`;
        const label = this.PHASE_LABELS[phase] || phase;
        let text;
        if (phase === 'on') text = `cue ${run.cueNo}`;
        else if (phase === 'delay') text = `delay → ${run.nextNo} ${pct}`;
        else text = `${label} ${pct}`;
        return { value: phase === 'on' ? 1 : run.progress || 0, color: GS.FIELDS.SEQUENCE_EDITOR.PHASE[phase] || GS.PALETTE.ACCENT_GREEN, text, phase };
    }

    static cellProgress(cue, col, run, isCurrent) {
        if (!run || !isCurrent || !['time', 'fade', 'delay'].includes(col)) return null;
        const P = GS.FIELDS.SEQUENCE_EDITOR.PHASE;
        const base = run.basePhase || run.phase;
        const progress = run.progress || 0;
        const running = (phase) => ({ value: progress, color: run.paused ? P.paused : P[phase] });
        const done = { value: 1, color: P.on };

        if (base === 'release') return col === 'fade' ? running('release') : null;
        const order = ['time', 'fade', 'delay', 'on'];
        const at = order.indexOf(base);
        const me = order.indexOf(col);
        if (col === 'time' && !(Number(cue.time) > 0)) return null;
        if (col === 'delay' && base !== 'delay') return null;
        if (me < at) return done;
        if (me === at) return running(col);
        return null;
    }

    static tileProgress(slot) {
        const run = Sequences.playbackOf(slot);
        const info = this.phaseInfo(run);
        if (!info) return null;
        const pct = `${Math.round((run.progress || 0) * 100)}%`;
        const pos = `${run.cueNo}/${run.count}`;
        const text = {
            on: pos, time: `${pos} time ${pct}`, fade: `${pos} fade ${pct}`, delay: `${pos} → ${run.nextNo}`,
            paused: `${pos} ⏸`, release: `off ${pct}`
        }[info.phase] || pos;
        return { ...info, text };
    }

    static updatePoolProgress() {
        if (typeof HCWDB === 'undefined') return;
        let any = false;
        HCWDB.getWindows().forEach(win => {
            const field = win.getContextField && win.getContextField();
            if (!field || !Array.isArray(field.presets)) return;
            field.presets.forEach(p => {
                const d = p.getData && p.getData();
                if (!d || !d._poolSlot || !Pools.isSequencePool(d._poolSlot.pool)) return;
                p.setProgress(this.tileProgress(d._poolSlot.slot));
                any = true;
            });
        });
        if (any && typeof HCWRender !== 'undefined') HCWRender.updateFrame();
    }

    static queueRedraw() {
        if (typeof HCWRender !== 'undefined' && this.fields().some(({ w }) => !w.getHiddenStatus())) HCWRender.updateFrame();
    }

    static fields() {
        if (typeof HCWDB === 'undefined') return [];
        return HCWDB.getWindows()
            .map(w => ({ w, f: w.getContextField && w.getContextField() }))
            .filter(({ f }) => f instanceof HCWSequenceEditorField);
    }

    static command(line) {
        ConsoleLink.command(line);
    }

    static _sec(v) {
        const n = Number(v) || 0;
        return n ? `${Math.round(n * 100) / 100} s` : '';
    }

    static _times(cue, key) {
        const to = cue[`${key}To`];
        return to === undefined ? this._sec(cue[key]) : `${this._sec(cue[key]).replace(' s', '') || 0} … ${this._sec(to) || '0 s'}`;
    }

    static titleButtons(field, seq, run, width) {
        const S = GS.FIELDS.SEQUENCE_EDITOR;
        const narrow = width < 640;
        const off = !seq;
        const list = [
            { key: 'pick', label: 'Seq', w: 44 },
            { key: 'settings', label: '⚙', w: 30, disabled: off },
            { key: 'store', label: narrow ? '+' : 'Store', w: narrow ? 30 : 54, bg: S.BUTTON_STORE, disabled: off },
            { key: 'back', label: narrow ? '◀' : '◀ Back', w: narrow ? 30 : 60, bg: S.BUTTON_BACK, disabled: off || !run },
            { key: 'pause', label: '⏸', w: 30, bg: S.BUTTON_PAUSE, disabled: off || !run, active: !!(run && run.paused) },
            { key: 'off', label: 'Off', w: 38, bg: S.BUTTON_OFF, disabled: off || !run || run.releasing },
            { key: 'go', label: narrow ? '▶' : 'Go ▶', w: narrow ? 36 : 60, bg: S.BUTTON_GO, disabled: off || !seq.cues.length }
        ];
        if (field.modal) list.push({ key: 'close', label: '✕', w: 30, bg: GS.UI.BUTTON.CLOSE_BG });
        return list;
    }

    static statusText(seq, run) {
        if (!seq) return '';
        if (!run) return `Off · ${seq.cues.length} cue${seq.cues.length === 1 ? '' : 's'} · Go starts cue ${seq.cues[0] ? seq.cues[0].no : '–'}`;
        const cue = seq.cues[run.index];
        const name = cue ? cue.name : '';
        const info = this.phaseInfo(run);
        const pct = `${Math.round((run.progress || 0) * 100)} %`;
        if (info.phase === 'release') return `Off · fading out ${pct}`;
        const state = {
            time: `time ${pct}`, fade: `fading ${pct}`, delay: `delay ${pct} → cue ${run.nextNo} follows`,
            on: 'on', paused: `paused (${run.basePhase || ''}) at ${pct}`
        }[info.phase] || info.phase;
        const next = run.nextNo !== null && info.phase !== 'delay' ? ` · next ${run.nextNo}` : '';
        if (run.held) return `Cue ${run.cueNo} was deleted — its look is held until the next Go${next}`;
        return `Cue ${run.cueNo} (${run.index + 1}/${run.count}) · ${name} · ${state}${next}`;
    }

    static fadesLabel(cue) {
        return Object.entries(cue.fades || {}).map(([key, v]) => `${key} ${v} s`).join(' · ') || 'all the same';
    }

    static orderLabel(cue) {
        const { direction = 'selection', pixels = false } = cue.spread || {};
        return `${FixtureGridStore.DIRECTIONS.find(d => d.key === direction).label}${pixels ? ' · every pixel' : ''}`;
    }

    static trigLabel(cue) {
        return (SequencesCore.TRIGGERS.find(t => t.key === cue.trig) || SequencesCore.TRIGGERS[0]).label;
    }

    static cellText(slot, cue, col) {
        const S = GS.FIELDS.SEQUENCE_EDITOR;
        switch (col) {
            case 'no': return { text: String(cue.no) };
            case 'name': {
                const blind = Programmer.blindCue;
                return blind && blind.slot === slot && blind.no === cue.no ? { text: `BLIND · ${cue.name}`, color: S.LINK_TEXT } : { text: cue.name };
            }
            case 'trig': return { text: this.trigLabel(cue), color: cue.trig && cue.trig !== 'go' ? S.TRIG_AUTO : null };
            case 'time': return { text: this._times(cue, 'time'), color: cue.timeTo !== undefined ? S.LINK_TEXT : null };
            case 'fade': return { text: `${this._times(cue, 'fade')}${cue.fades ? ' +' : ''}`.trim(), color: cue.fades || cue.fadeTo !== undefined ? S.LINK_TEXT : null };
            case 'delay': {
                const seq = Sequences.get(slot);
                const i = seq ? seq.cues.indexOf(cue) : -1;
                const wraps = Sequences.settingsOf(slot).wrap && seq && seq.cues.length > 1;
                const next = seq && (seq.cues[i + 1] || (wraps ? seq.cues[0] : null));
                return { text: this._sec(cue.delay), color: next && next.trig === 'follow' ? null : S.UNUSED };
            }
            case 'content': return { text: this.contentLabel(cue), color: (cue.links || []).length ? S.LINK_TEXT : null };
            default: return { text: '' };
        }
    }

    static contentLabel(cue) {
        const presets = [...this.linkGroups(cue).map(g => g.name), ...(cue.effects || []).map(e => `~ ${this.effectName(e)}`)];
        const fixtures = new Set((cue.values || []).map(v => v.fid));
        const parts = [];
        if (presets.length) parts.push(presets.join(', '));
        if (fixtures.size) parts.push(`${presets.length ? '+' : ''}${fixtures.size} fixture${fixtures.size === 1 ? '' : 's'}`);
        return parts.join(' · ') || '—';
    }

    static effectName(cueEffect) {
        const effect = SequencesCore.effectOf(cueEffect);
        return effect.name || effect.attribute || 'Effect';
    }

    static linkGroups(cue) {
        const groups = new Map();
        (cue.links || []).forEach(l => {
            const key = `${l.pool}|${l.slot}`;
            if (!groups.has(key)) {
                const item = Pools.getSlot(l.pool, l.slot);
                const def = Pools.getType(l.pool);
                groups.set(key, {
                    pool: l.pool, slot: l.slot, fids: [],
                    name: item ? item.name : `${def ? def.short : 'Preset'} ${l.slot}`,
                    poolLabel: def ? def.label : l.pool,
                    live: !!(item && item.values)
                });
            }
            groups.get(key).fids.push(l.fid);
        });
        return [...groups.values()];
    }

    static valueText(fid, channelKey, attribute, raw) {
        const f = PatchManager.getFixture(fid);
        const ch = f && f.getChannel(channelKey);
        const pretty = f && f.type.attributes[attribute] ? f.type.attributes[attribute].pretty || attribute : attribute;
        if (!ch) return `${pretty} ${raw}`;
        const { fn, set } = f.decodeValue(ch, raw);
        if (set && set.name) return `${pretty} ${set.name}`;
        if (fn) return `${pretty} ${Math.round(FixturePatch.rawToNorm(fn, raw) * 100)} %`;
        return `${pretty} ${raw}`;
    }

    static fixtureName(fid) {
        const f = PatchManager.getFixture(fid);
        return f ? `${fid} ${f.name}` : `${fid} (not patched)`;
    }

    static _fidList(fids) {
        const sorted = [...new Set(fids)].sort((a, b) => a - b);
        return sorted.length > 6 ? `${sorted.slice(0, 6).join(', ')} +${sorted.length - 6}` : sorted.join(', ');
    }

    static handle(field, intent, data) {
        if (intent === 'button') this._button(field, data.key).catch(e => FGMMessages.failed(e));
        else if (intent === 'cell') this._cell(field, data.no, data.col).catch(e => FGMMessages.failed(e));
    }

    static async _sub(field, fn) {
        field._sub = true;
        try {
            return await fn();
        } finally {
            setTimeout(() => { field._sub = false; }, 0);
            this._restore(field);
        }
    }

    static _restore(field) {
        const win = field && this.fields().find(({ f }) => f === field)?.w;
        if (field && field.modal && win) FGMModal.showOnly(win);
        else { FGMShowHandler.setPageCursor(); HCWRender.updateFrame(); }
    }

    static async _button(field, key) {
        const slot = field.sequenceSlot;
        switch (key) {
            case 'close': GlobalInterrupter.resolveEvent('ACTION_SEQUENCE_EDITOR_CLOSE', {}); return;
            case 'go': this.command(`Seq ${slot} Go`); return;
            case 'back': this.command(`Seq ${slot} Back`); return;
            case 'pause': this.command(`Seq ${slot} Pause`); return;
            case 'off': this.command(`Seq ${slot} Off`); return;
            case 'store': this.command(`Store Seq ${slot}`); return;
            case 'pick': {
                const picked = await this._sub(field, () => this.pickSequence(slot));
                if (picked) field.setSequenceSlot(picked);
                return;
            }
            case 'settings': await this._sub(field, () => this.openSettings(slot)); return;
        }
    }

    static async pickSequence(current = null, { title = 'Sequence', create = true } = {}) {
        const list = Sequences.list();
        const nextFree = Sequences.highestSlot() + 1;
        const options = list.map(({ slot, sequence }) => ({
            label: `${slot} ${sequence.name} (${sequence.cues.length})`, value: slot,
            selected: slot === current, color: GS.MENU_BUTTONS.DEFAULT
        }));
        options.push({ label: `+ New sequence ${nextFree}`, value: nextFree, color: GS.MENU_BUTTONS.CREATE });
        const choice = await FGMModal.choose({ title, options });
        if (create && choice === nextFree) await Sequences.create(nextFree);
        return choice;
    }

    static async placeCue(slot, cue, way) {
        const verb = way === 'copy' ? 'Copy' : 'Move';
        const target = await this.pickSequence(slot, { title: `${verb} cue ${cue.no} "${cue.name}" to which sequence?`, create: false });
        if (!target) return null;
        const free = target === slot ? way === 'move' : !Sequences.getCue(target, cue.no);
        const v = await FGMModal.input({
            label: `${verb} cue ${cue.no} to sequence ${target}: new cue number`,
            initial: String(free ? cue.no : Sequences.nextCueNo(target)),
            verify: (val) => {
                const no = SequencesCore.cleanNo(String(val).replace(',', '.'));
                if (!no) return { valid: false, infoText: 'Number > 0' };
                const used = Sequences.getCue(target, no);
                return used && !(used === cue && way === 'move') ? { valid: false, infoText: `Cue ${no} is used by "${used.name}"` } : { valid: true, infoText: '' };
            }
        });
        if (v === null) return null;
        const no = SequencesCore.cleanNo(String(v).replace(',', '.'));
        try {
            await Sequences[`${way}Cues`](slot, cue.no, cue.no, no, target);
            return { slot: target, no };
        } catch (e) { FGMPools._fail(e.message); return null; }
    }

    static async _cell(field, no, col) {
        const slot = field.sequenceSlot;
        const cue = Sequences.getCue(slot, no);
        if (!cue) return;
        if (col === 'no' || col === 'content') {
            await this._sub(field, () => this.openCueView(slot, no));
            return;
        }
        await this._sub(field, () => this.editCueField(slot, cue, col));
    }

    static async editCueField(slot, cue, col) {
        const num = (label, initial) => FGMModal.input({ label, initial: String(initial ?? 0), verify: FGMEffectEngine.verifyNumber(0, 3600) });
        const times = async (label, key) => {
            const v = await FGMModal.input({
                label, initial: SequencesCore.timeText(cue, key), keys: 'times',
                verify: (val) => (SequencesCore.parseTime(val) ? { valid: true, infoText: '' } : { valid: false, infoText: '2 or 0 Thru 2' })
            });
            return v === null ? null : { [key]: SequencesCore.parseTime(v) };
        };
        let changes = null;
        switch (col) {
            case 'no': {
                const v = await FGMModal.input({
                    label: `New number for cue ${cue.no}`, initial: String(cue.no),
                    verify: (val) => SequencesCore.cleanNo(String(val).replace(',', '.')) ? { valid: true, infoText: '' } : { valid: false, infoText: 'Number > 0' }
                });
                if (v !== null) changes = { no: Number(String(v).replace(',', '.')) };
                break;
            }
            case 'name': {
                const v = await FGMModal.input({ label: `Name of cue ${cue.no}`, initial: cue.name, verify: (val) => String(val).trim() ? { valid: true, infoText: '' } : { valid: false, infoText: 'Empty' } });
                if (v !== null) changes = { name: String(v).trim() };
                break;
            }
            case 'trig': {
                const v = await FGMModal.choose({
                    title: `Cue ${cue.no} starts with`,
                    options: SequencesCore.TRIGGERS.map(t => ({ label: t.label, value: t.key, selected: (cue.trig || 'go') === t.key }))
                });
                if (v) changes = { trig: v };
                break;
            }
            case 'time': {
                changes = await times(`Cue ${cue.no}: Time before the fade (0 Thru 2 = one light after the other)`, 'time');
                break;
            }
            case 'fade': {
                changes = await times(`Cue ${cue.no}: Fade in seconds (1 Thru 4 = first light 1 s, last 4 s)`, 'fade');
                break;
            }
            case 'spread': {
                const { direction = 'selection', refs, pixels = false } = cue.spread || {};
                const picked = Sequences.pickedFor(cue);
                const inPixels = SequencesCore.fidsOfCue(cue).some(fid => PatchManager.getFixture(fid)?.cells.length);
                const v = await FGMModal.choose({
                    title: `Cue ${cue.no}: which light first?`,
                    options: [
                        ...FixtureGridStore.DIRECTIONS.map(d => ({ label: d.key === 'selection' && picked.length > 1 ? `${d.label} (as selected now)` : d.label, value: d.key, selected: d.key === direction })),
                        ...(inPixels ? [{ label: `Every pixel by itself: ${pixels ? 'on' : 'off'}`, value: 'pixels', selected: pixels, color: GS.MENU_BUTTONS.CREATE }] : [])
                    ]
                });
                if (!v) break;
                changes = { spread: v === 'pixels' ? { direction, refs, pixels: !pixels } : { direction: v, refs: v === 'selection' && picked.length > 1 ? picked : refs, pixels } };
                break;
            }
            case 'fades': {
                const group = await FGMModal.choose({
                    title: `Cue ${cue.no}: own fade for…`,
                    options: SequencesCore.FADE_GROUPS.map(g => ({ label: `${g.label} (${cue.fades?.[g.key] === undefined ? `like the cue, ${cue.fade || 0} s` : `${cue.fades[g.key]} s`})`, value: g.key, color: g.color, selected: cue.fades?.[g.key] !== undefined }))
                });
                if (!group) break;
                const own = cue.fades?.[group];
                const v = await FGMModal.input({
                    label: `${group} fade in seconds (empty = like the cue)`, initial: own === undefined ? '' : String(own),
                    verify: (val) => (String(val).trim() === '' ? { valid: true, infoText: '' } : FGMEffectEngine.verifyNumber(0, 3600)(val))
                });
                if (v !== null) changes = { fades: { ...(cue.fades || {}), [group]: String(v).trim() === '' ? null : FGMEffectEngine._parse(v) } };
                break;
            }
            case 'delay': {
                const v = await num(`Cue ${cue.no}: Delay — seconds after the fade before the next cue (if it is Follow)`, cue.delay);
                if (v !== null) changes = { delay: FGMEffectEngine._parse(v) };
                break;
            }
        }
        if (changes) {
            try {
                await Sequences.updateCue(slot, cue.no, changes);
            } catch (e) {
                FGMPools._fail(e.message);
                return null;
            }
        }
        return changes;
    }

    static async askStoreMode({ slot, no, cueName, seqName, options }) {
        const mode = await FGMModal.choose({
            title: `Cue ${no} "${cueName}" of ${seqName} already exists`,
            options: [
                { label: 'Merge', value: 'merge', color: GS.MENU_BUTTONS.CREATE },
                { label: 'Overwrite', value: 'overwrite', color: GS.MENU_BUTTONS.DANGER },
                { label: 'Cancel', value: null, color: GS.MENU_BUTTONS.NONE }
            ]
        });
        this._restore(this._modalField());
        if (mode) await Sequences.storeCue(slot, no, mode, options);
    }

    static _modalField() {
        const win = HCWDB.getWindowById(this.MODAL.ID);
        return win ? win.getContextField() : null;
    }

    static async openModal({ slot = null } = {}) {
        const open = HCWDB.getWindowById(this.MODAL.ID);
        if (open) {
            if (slot) open.getContextField().setSequenceSlot(slot);
            FGMModal.showOnly(open);
            return;
        }
        const field = new HCWSequenceEditorField('Sequence').setLocationId(this.MODAL.LOCATION_ID);
        field.modal = true;
        field.setSequenceSlot(slot || (Sequences.list()[0] ? Sequences.list()[0].slot : null));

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
                'ACTION_SEQUENCE_EDITOR_CLOSE'
            );
            if (GlobalActionType === GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED && field._sub) continue;
            break;
        }
        FGMModal.close(win);
    }

    static async openSettings(slot) {
        const schemaFor = () => {
            const seq = Sequences.get(slot);
            const s = Sequences.settingsOf(slot);
            return {
                items: [
                    {
                        type: 'folder', id: 'seq', title: `Sequence ${slot}`, items: [
                            { type: 'value', id: 'name', label: 'Name', value: seq ? seq.name : '' },
                            { type: 'toggle', id: 'tracking', label: 'Tracking (values stay until a later cue changes them)', value: s.tracking },
                            { type: 'toggle', id: 'wrap', label: 'Wrap (Go after the last cue → first cue)', value: s.wrap },
                            { type: 'value', id: 'offFade', label: 'Off fade', value: `${s.offFade} s` },
                            { type: 'toggle', id: 'faderStart', label: 'Executor fader starts it when raised from 0', value: s.faderStart },
                            { type: 'toggle', id: 'faderStop', label: 'Executor fader at 0 switches it off', value: s.faderStop },
                            { type: 'toggle', id: 'realFade', label: 'Follow waits until the lights are there (GDTF RealFade)', value: s.realFade },
                            { type: 'toggle', id: 'moveInBlack', label: 'Move in Black (dark lights go ahead)', value: s.moveInBlack }
                        ]
                    },
                    {
                        type: 'folder', id: 'danger', title: 'Delete', collapsed: true, items: [
                            { type: 'button', id: 'delete', label: `Delete sequence ${slot}`, color: GS.STATUS.ERROR }
                        ]
                    }
                ]
            };
        };
        const { window, field } = FGMModal.openSettings({ title: `Sequence ${slot} — Settings`, schema: schemaFor() });
        const refresh = () => { if (Sequences.get(slot)) this._keepFolders(field, schemaFor()); };
        const offSeq = Sequences.on(refresh);
        try {
            while (true) {
                const a = await FGMModal.nextSettingsAction();
                if (a.type === 'close' || !FGMModal.isOpen(window) || !Sequences.get(slot)) return;
                if (a.type === 'change') await Sequences.update(slot, { settings: { [a.id]: !!a.value } });
                if (a.type === 'press' && a.id === 'name') {
                    const v = await FGMModal.input({ label: `Name of sequence ${slot}`, initial: Sequences.get(slot).name });
                    if (v !== null && String(v).trim()) await Sequences.update(slot, { name: String(v).trim() });
                }
                if (a.type === 'press' && a.id === 'offFade') {
                    const v = await FGMModal.input({ label: 'Off fade (seconds)', initial: String(Sequences.settingsOf(slot).offFade), verify: FGMEffectEngine.verifyNumber(0, 600) });
                    if (v !== null) await Sequences.update(slot, { settings: { offFade: FGMEffectEngine._parse(v) } });
                }
                if (a.type === 'press' && a.id === 'delete') {
                    const ok = await FGMModal.choose({
                        title: `Delete sequence ${slot} "${Sequences.get(slot).name}" with all its cues?`,
                        options: [{ label: 'Delete', value: true, color: GS.MENU_BUTTONS.DANGER }, { label: 'Keep', value: false }]
                    });
                    if (ok) { await Sequences.remove(slot); return; }
                }
                if (!FGMModal.isOpen(window) || !Sequences.get(slot)) return;
                refresh();
                FGMModal.showOnly(window);
            }
        } finally {
            offSeq();
            FGMModal.drop(window);
        }
    }

    static _keepFolders(field, schema) {
        const collapsed = {};
        const walk = (items, fn) => (items || []).forEach(i => { if (i.type === 'folder') { fn(i); walk(i.items, fn); } });
        walk(field.schema.items, i => { collapsed[i.id] = !!i.collapsed; });
        walk(schema.items, i => { if (collapsed[i.id] !== undefined) i.collapsed = collapsed[i.id]; });
        field.schema = schema;
        field.updateFrame();
    }

    static cueViewSchema(slot, no) {
        const seq = Sequences.get(slot);
        const index = Sequences.cueIndex(slot, no);
        const cue = seq && seq.cues[index];
        if (!cue) return null;
        const run = Sequences.playbackOf(slot);
        const groups = this.linkGroups(cue);

        const byFid = new Map();
        (cue.values || []).forEach(v => {
            if (!byFid.has(v.fid)) byFid.set(v.fid, []);
            byFid.get(v.fid).push(v);
        });

        const tracked = new Map();
        Sequences.trackedState(slot, index).forEach(v => {
            if (v.cueNo === cue.no) return;
            if (!tracked.has(v.fid)) tracked.set(v.fid, new Map());
            const m = tracked.get(v.fid);
            if (!m.has(v.cueNo)) m.set(v.cueNo, new Set());
            m.get(v.cueNo).add(v.fx ? `~ ${this.effectName(v.fx.cueEffect)}` : v.attribute);
        });

        const resolved = new Map();
        Sequences.resolveCue(cue).forEach((v, key) => resolved.set(key, { ...v, sources: [
            !v.link ? 'hard value' : `${Pools.getSlot(v.link.pool, v.link.slot)?.name || 'preset ' + v.link.slot}${v.link.live ? '' : ' (stored)'}`
        ] }));
        SequencesCore.cueEffectChannels(cue).forEach(({ key, fx, ...v }) => {
            if (!resolved.has(key)) resolved.set(key, { ...v, sources: [] });
            resolved.get(key).sources.push(`~ ${this.effectName(fx.cueEffect)}`);
        });
        const S = GS.FIELDS.SEQUENCE_EDITOR;
        const blind = Programmer.blindCue && Programmer.blindCue.slot === slot && Programmer.blindCue.no === cue.no;
        const state = run && run.cueNo === cue.no ? (run.fading ? `running · fading ${Math.round(run.progress * 100)} %` : 'running') : 'not running';

        return {
            items: [
                {
                    type: 'folder', id: 'cue', title: `Cue ${cue.no} · ${cue.name}`, items: [
                        { type: 'info', id: 'state', label: `Sequence ${slot} · ${seq.name}`, value: state, color: run && run.cueNo === cue.no ? GS.STATUS.GOOD : null },
                        { type: 'value', id: 'no', label: 'Number', value: String(cue.no) },
                        { type: 'value', id: 'name', label: 'Name', value: cue.name },
                        { type: 'radio', id: 'trig', label: 'Starts with', options: SequencesCore.TRIGGERS.map(t => ({ label: t.label, value: t.key })), value: cue.trig || 'go' },
                        { type: 'value', id: 'time', label: '1. Time (before the fade)', value: this._times(cue, 'time') || '0 s' },
                        { type: 'value', id: 'fade', label: '2. Fade in', value: this._times(cue, 'fade') || '0 s' },
                        ...(SequencesCore.runsOver(cue) ? [{ type: 'value', id: 'spread', label: 'Which light first', value: this.orderLabel(cue) }] : []),
                        { type: 'value', id: 'fades', label: 'Own fade per attribute group', value: this.fadesLabel(cue) },
                        { type: 'value', id: 'delay', label: '3. Delay (before a Follow cue)', value: `${cue.delay || 0} s` }
                    ]
                },
                {
                    type: 'folder', id: 'links', title: `Linked presets (${groups.length})`, items: groups.length
                        ? groups.map(g => ({
                            type: 'button', id: `link|${g.pool}|${g.slot}`,
                            label: `${g.poolLabel} ${g.slot} · ${g.name}`,
                            hint: `${g.live ? '' : '⚠ preset gone — stored values · '}${this._fidList(g.fids)}`,
                            color: g.live ? null : GS.STATUS.WARN
                        }))
                        : [{ type: 'info', id: 'nolinks', label: 'No preset links — recall presets before Store to link them', value: '' }]
                },
                {
                    type: 'folder', id: 'effects', title: `Effects (${(cue.effects || []).length})`, items: (cue.effects || []).length
                        ? cue.effects.map(e => ({
                            type: 'button', id: `fx|${e.id}`,
                            label: `${this.effectName(e)} · ${FGMMapping.attributeLabel(SequencesCore.effectOf(e).attribute)}`,
                            hint: `${Effects.get(e.id) ? '' : '⚠ effect gone, stored copy · '}${FGMEffectEngine.countLabel(e.fids)}`,
                            color: Effects.get(e.id) ? null : GS.STATUS.WARN
                        }))
                        : [{ type: 'info', id: 'noeffects', label: 'No effects: run one on the selection before Store', value: '' }]
                },
                {
                    type: 'folder', id: 'values', title: `Hard values (${byFid.size} fixture${byFid.size === 1 ? '' : 's'})`, items: byFid.size
                        ? [...byFid.entries()].sort((a, b) => a[0] - b[0]).map(([fid, vals]) => ({
                            type: 'button', id: `val|${fid}`,
                            label: this.fixtureName(fid),
                            hint: vals.map(v => this.valueText(fid, v.channelKey, v.attribute, v.raw)).join(' · ')
                        }))
                        : [{ type: 'info', id: 'novalues', label: 'No hard values', value: '' }]
                },
                {
                    type: 'folder', id: 'output', title: 'Output of this cue', collapsed: true, items: [...resolved.values()]
                        .sort((a, b) => a.fid - b.fid)
                        .map((v, i) => ({
                            type: 'info', id: `out|${i}`,
                            label: `${v.fid} ${v.raw === undefined ? FGMMapping.attributeLabel(v.attribute) : this.valueText(v.fid, v.channelKey, v.attribute, v.raw)}`,
                            value: v.sources.join('  '),
                            color: v.link ? (v.link.live ? S.LINK_TEXT : GS.STATUS.WARN) : null
                        }))
                },
                {
                    type: 'folder', id: 'tracked', title: Sequences.settingsOf(slot).tracking ? `Tracked from earlier cues (${tracked.size} fixture${tracked.size === 1 ? '' : 's'})` : 'Tracking is off', collapsed: true,
                    items: [...tracked.entries()].sort((a, b) => a[0] - b[0]).map(([fid, m]) => ({
                        type: 'info', id: `tr|${fid}`, label: this.fixtureName(fid),
                        value: [...m.entries()].map(([n, attrs]) => `${[...attrs].join(', ')} ← cue ${n}`).join(' · '),
                        color: GS.TEXT.MUTED
                    }))
                },
                {
                    type: 'folder', id: 'actions', title: 'Actions', items: [
                        { type: 'button', id: 'goto', label: `Goto cue ${cue.no}`, color: GS.STATUS.GOOD },
                        { type: 'button', id: 'blind', label: blind ? 'Leave Blind' : 'Change it in Blind (not on stage), then press Update' },
                        { type: 'button', id: 'merge', label: 'Store programmer → merge into this cue' },
                        { type: 'button', id: 'overwrite', label: 'Store programmer → overwrite this cue', color: GS.STATUS.WARN },
                        { type: 'button', id: 'copy', label: 'Copy this cue to…', hint: tracked.size ? 'only what is stored in this cue, not what it tracks' : '' },
                        { type: 'button', id: 'move', label: 'Move this cue to…' },
                        { type: 'button', id: 'delete', label: `Delete cue ${cue.no}`, color: GS.STATUS.ERROR }
                    ]
                }
            ]
        };
    }

    static async openCueView(slot, no) {
        let cueNo = no;
        const schema = this.cueViewSchema(slot, cueNo);
        if (!schema) return;
        const { window, field } = FGMModal.openSettings({ title: `Cue ${cueNo} — Sequence ${slot}`, schema });

        const refresh = () => {
            const s = this.cueViewSchema(slot, cueNo);
            if (s) this._keepFolders(field, s);
        };
        const offSeq = Sequences.on(refresh);
        const offPools = Pools.on((e) => { if (e === 'changed') refresh(); });

        try {
            while (true) {
                const a = await FGMModal.nextSettingsAction();
                if (a.type === 'close' || !FGMModal.isOpen(window)) break;
                const cue = Sequences.getCue(slot, cueNo);
                if (!cue) break;

                if (a.type === 'change' && a.id === 'trig') await Sequences.updateCue(slot, cueNo, { trig: a.value });
                if (a.type === 'press') {
                    const [kind, p1, p2] = String(a.id).split('|');
                    if (['no', 'name', 'time', 'fade', 'fades', 'spread', 'delay'].includes(kind)) {
                        const changes = await this.editCueField(slot, cue, kind);
                        if (changes && changes.no !== undefined) cueNo = SequencesCore.cleanNo(changes.no);
                    } else if (kind === 'link') {
                        const ok = await FGMModal.choose({
                            title: `Take "${Pools.getSlot(p1, Number(p2))?.name || 'preset ' + p2}" out of cue ${cueNo}?`,
                            options: [{ label: 'Remove link', value: true, color: GS.MENU_BUTTONS.DANGER }, { label: 'Keep', value: false }]
                        });
                        if (ok) await Sequences.removeLink(slot, cueNo, p1, Number(p2));
                    } else if (kind === 'fx') {
                        const effect = (cue.effects || []).find(e => e.id === p1);
                        const ok = effect && await FGMModal.choose({
                            title: `Take the effect "${this.effectName(effect)}" out of cue ${cueNo}?`,
                            options: [{ label: 'Remove effect', value: true, color: GS.MENU_BUTTONS.DANGER }, { label: 'Keep', value: false }]
                        });
                        if (ok) await Sequences.removeEffect(slot, cueNo, p1);
                    } else if (kind === 'val') {
                        const ok = await FGMModal.choose({
                            title: `Remove the values of ${this.fixtureName(Number(p1))} from cue ${cueNo}?`,
                            options: [{ label: 'Remove values', value: true, color: GS.MENU_BUTTONS.DANGER }, { label: 'Keep', value: false }]
                        });
                        if (ok) await Sequences.removeValues(slot, cueNo, Number(p1));
                    } else if (kind === 'goto') {
                        this.command(`Seq ${slot} Goto ${cueNo}`);
                    } else if (kind === 'blind') {
                        const cueShown = Programmer.blindCue;
                        this.command(cueShown && cueShown.slot === slot && cueShown.no === cueNo ? 'Blind Off' : `Blind Seq ${slot} Cue ${cueNo}`);
                        break;
                    } else if (kind === 'merge' || kind === 'overwrite') {
                        this.command(`Store Seq ${slot} Cue ${cueNo} ${kind}`);
                    } else if (kind === 'copy' || kind === 'move') {
                        const placed = await this.placeCue(slot, cue, kind);
                        if (placed && kind === 'move' && placed.slot !== slot) break;
                        if (placed && kind === 'move') cueNo = placed.no;
                    } else if (kind === 'delete') {
                        const ok = await FGMModal.choose({
                            title: `Delete cue ${cueNo} "${cue.name}"?`,
                            options: [{ label: 'Delete', value: true, color: GS.MENU_BUTTONS.DANGER }, { label: 'Keep', value: false }]
                        });
                        if (ok) { await Sequences.removeCue(slot, cueNo); break; }
                    }
                }
                if (!FGMModal.isOpen(window)) break;
                refresh();
                field.setLabel(`Cue ${cueNo} — Sequence ${slot}`);
                FGMModal.showOnly(window);
            }
        } finally {
            offSeq();
            offPools();
            FGMModal.drop(window);
        }
    }
}

globalThis.FGMSequences = FGMSequences;
