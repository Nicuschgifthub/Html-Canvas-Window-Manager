class FGMMapping {
    static get TYPES() {
        return MappingCore.TYPES;
    }

    static get PROGRAMMER_KEYS() {
        return MappingCore.PROGRAMMER_KEYS;
    }

    static _redraw() {
        if (typeof HCWRender !== 'undefined') HCWRender.updateFrame();
    }

    static _feedbackQueued = false;
    static _rebuildPresets = false;

    static get(locationId) {
        return Mapping.get(locationId);
    }

    static set(locationId, assignment) {
        return Mapping.set(locationId, assignment);
    }

    static moveLocation(oldId, newId) {
        return Mapping.moveLocation(oldId, newId);
    }

    static remove(locationId) {
        return Mapping.remove(locationId);
    }

    static typesFor(field) {
        const T = this.TYPES;
        const CF = GLOBAL_TYPES.CONTEXT_FIELDS;
        switch (field.getType()) {
            case CF.FADER:
                return [T.ATTRIBUTE, T.EXECUTOR, T.GRAND_MASTER, T.SPEED, T.PROGRAMMER_TIME];
            case CF.ENCODER:
                return [T.ATTRIBUTE];
            case CF.XY_PAD:
                return [T.POSITION];
            case CF.COLOR_MAP_INPUT:
                return [T.COLOR];
            case CF.CUSTOM_WHEEL_ENCODER:
                return [T.WHEEL];
            case CF.PRESETS:
                return [T.POOL, T.FIXTURES, T.PROGRAMMER_KEYS, T.CHANNEL_SETS];
            default:
                return [];
        }
    }

    static isAssignable(field) {
        if (!field || typeof field.getLocationId !== 'function') return false;
        const loc = field.getLocationId();
        if (!loc || String(loc).startsWith('0.')) return false;
        return this.typesFor(field).length > 0;
    }

    static typeLabel(type) {
        return {
            none: 'Nothing',
            attribute: 'Attribute',
            position: 'Pan / Tilt',
            color: 'Color Mix',
            wheel: 'Wheel',
            fixtures: 'Fixture Select',
            programmerKeys: 'Programmer Keys',
            pool: 'Pool (Groups / Presets)',
            channelSets: 'Channel Sets',
            executor: 'Executor (Sequence)',
            grandMaster: 'Grand Master',
            speed: 'Speed (tempo of effects)',
            programmerTime: 'Programmer Time'
        }[type] || type;
    }

    static autoLabel(a) {
        if (!a) return null;
        const T = this.TYPES;
        switch (a.type) {
            case T.NONE: return null;
            case T.ATTRIBUTE: return a.attribute === MappingCore.CHOSEN ? 'Chosen Attribute' : this.attributeLabel(a.attribute);
            case T.POSITION: return 'Pan / Tilt';
            case T.COLOR: return 'Color Mix';
            case T.WHEEL: return `${this.attributeLabel(a.attribute)} Wheel`;
            case T.POOL: return FGMPools.getType(a.pool)?.label || null;
            case T.CHANNEL_SETS: return `${this.attributeLabel(a.attribute)} Sets`;
            case T.EXECUTOR: return Sequences.get(a.slot)?.name || `Sequence ${a.slot}`;
            case T.PROGRAMMER_KEYS: return this.keySetLabel(a);
            case T.SPEED: return `Speed ${a.group}`;
            default: return this.typeLabel(a.type);
        }
    }

    static describe(a) {
        if (!a || a.type === this.TYPES.NONE) return '—';
        const mode = MappingCore.modeOf(a).short;
        const how = mode ? ` · ${mode}` : '';
        switch (a.type) {
            case this.TYPES.ATTRIBUTE:
                return `${this.assignedLabel(a)}${how} · ${a.fids && a.fids.length ? `FID ${this._fidList(a.fids)}` : 'Selection'}`;
            case this.TYPES.POSITION:
                return `Pan / Tilt${how} · Selection`;
            case this.TYPES.COLOR:
                return 'Color Mix · Selection';
            case this.TYPES.WHEEL:
                return `${this.attributeLabel(a.attribute)} Wheel · Selection`;
            case this.TYPES.FIXTURES:
                return 'Fixture Select';
            case this.TYPES.PROGRAMMER_KEYS:
                return this.keySetLabel(a);
            case this.TYPES.POOL:
                return `${FGMPools.getType(a.pool)?.label || a.pool} Pool`;
            case this.TYPES.CHANNEL_SETS:
                return `${this.attributeLabel(a.attribute)} Sets`;
            case this.TYPES.EXECUTOR:
                return `Executor · Seq ${a.slot}`;
            case this.TYPES.GRAND_MASTER:
                return 'Grand Master';
            case this.TYPES.SPEED:
                return `Speed ${a.group}`;
            case this.TYPES.PROGRAMMER_TIME:
                return 'Programmer Time';
            default:
                return a.type;
        }
    }

    static keySetLabel(a) {
        return (MappingCore.KEY_SETS.find(s => s.key === (a.set || 'main')) || MappingCore.KEY_SETS[0]).label;
    }

    static _fidList(fids) {
        if (fids.length <= 3) return fids.join(',');
        return `${fids[0]}…${fids[fids.length - 1]} (${fids.length})`;
    }

    static assignedLabel(a) {
        if (a.attribute !== MappingCore.CHOSEN) return this.attributeLabel(a.attribute);
        return Programmer.attribute ? `▸ ${this.attributeLabel(Programmer.attribute)}` : 'tap a column in the sheet';
    }

    static attributeLabel(attribute) {
        for (const { type } of PatchManager.getTypes()) {
            const def = type.attributes[attribute];
            if (def) return FGMFixtureSheet.columnLabel(attribute, def.pretty);
        }
        return attribute;
    }

    static q(text) {
        const t = String(text);
        return t.includes("'") ? `"${t.replace(/"/g, '')}"` : `'${t}'`;
    }

    static _num(v) {
        return String(Math.round((Number(v) || 0) * 100000) / 100000);
    }

    static applyFromField(field) {
        if (!field || typeof field.getLocationId !== 'function') return false;
        const loc = field.getLocationId();
        if (!loc || String(loc).startsWith('0.')) return false;
        const CF = GLOBAL_TYPES.CONTEXT_FIELDS;
        let line = null;

        switch (field.getType()) {
            case CF.FADER:
                line = `Fader ${loc} At value ${this._num(this._readFieldNorm(field))}`;
                break;
            case CF.ENCODER:
                line = `Encoder ${loc} At value ${this._num(this._readFieldNorm(field))}`;
                break;
            case CF.CUSTOM_WHEEL_ENCODER:
                line = `CustomEncoder ${loc} At value ${this._num(this._readFieldNorm(field))}`;
                break;
            case CF.XY_PAD:
                line = `XYPad ${loc} At pan ${this._num(field.pan)} tilt ${this._num(field.tilt)}`;
                break;
            case CF.COLOR_MAP_INPUT: {
                const key = { white: 'w', amber: 'a', uv: 'u' };
                const b = (v) => Math.round(Math.max(0, Math.min(255, Number(v) || 0)));
                const parts = Object.entries(field.getEditedColors()).map(([k, v]) => `${key[k] || k} ${b(v)}`);
                line = `ColorMap ${loc} At ${parts.join(' ')}`;
                break;
            }
        }
        if (!line) return false;
        ConsoleLink.command(line);
        return true;
    }

    static _readFieldNorm(field) {
        const CF = GLOBAL_TYPES.CONTEXT_FIELDS;
        switch (field.getType()) {
            case CF.FADER:
                return field.getFloat();
            case CF.ENCODER:
            case CF.CUSTOM_WHEEL_ENCODER:
                return Math.max(0, Math.min(1, field.value + field.value2 / 255));
            default:
                return null;
        }
    }

    static _writeFieldNorm(field, norm) {
        const CF = GLOBAL_TYPES.CONTEXT_FIELDS;
        const n = Math.max(0, Math.min(1, norm));
        switch (field.getType()) {
            case CF.FADER:
                field.value = n;
                break;
            case CF.ENCODER:
            case CF.CUSTOM_WHEEL_ENCODER: {
                const coarse = Math.floor(n * 255) / 255;
                field.value = coarse;
                field.value2 = Math.max(0, Math.min(1, (n - coarse) * 255));
                break;
            }
        }
    }

    static presetFunction(name, data) {
        const { thisFunctionData } = data;
        switch (name) {
            case '_fixtureSelect':
                ConsoleLink.command(`Select toggle ${Number(thisFunctionData)}`);
                return;
            case '_programmerKey':
                this.programmerKey(thisFunctionData);
                return;
            case '_channelSet':
                ConsoleLink.command(`ChannelSet ${thisFunctionData.attribute} ${this.q(thisFunctionData.set)}`);
                return;
        }
    }

    static programmerKey(key) {
        const audio = /^audio([A-D])$/.exec(key);
        if (audio) { FGMAudioSync.toggle(audio[1]); return; }
        ConsoleLink.command(`Key ${key}`);
    }

    static _isGenerated(preset) {
        const d = preset && typeof preset.getData === 'function' ? preset.getData() : null;
        return !!d && (d._fixtureSelect !== undefined || d._programmerKey !== undefined || d._poolSlot !== undefined || d._channelSet !== undefined);
    }

    static _isSetupPreset(preset) {
        const d = preset && typeof preset.getData === 'function' ? preset.getData() : null;
        return !!d && d._setupAssign !== undefined;
    }

    static setupOptions() {
        const T = this.TYPES;
        return [
            { label: 'Fixture Select', color: GS.MENU_BUTTONS.FIXTURE, assign: { type: T.FIXTURES } },
            ...MappingCore.KEY_SETS.map(s => ({ label: s.label, color: GS.MENU_BUTTONS.SUBMENU, assign: { type: T.PROGRAMMER_KEYS, set: s.key } })),
            ...FGMPools.TYPES.map(t => ({ label: t.label, color: t.color, assign: { type: T.POOL, pool: t.key } })),
            { label: 'Channel Sets …', color: GS.MENU_BUTTONS.SUBMENU, assign: { type: T.CHANNEL_SETS } }
        ];
    }

    static _buildSetupPresets(field) {
        field.clearAllPresets();
        this._resetScrollFor(field, 'setup');
        field.addPresets(...this.setupOptions().map(o =>
            new HCWPreset(o.label).setDefaultColor(o.color).setData({ _setupAssign: o.assign })
        ));
    }

    static async setupPressed(field, assign) {
        if (!field || !assign) return;
        const T = this.TYPES;
        let assignment = { ...assign };

        if (assign.type === T.CHANNEL_SETS) {
            const attribute = await FGMAssignPanel.chooseAttribute({ title: `${field.getLabel()} → sets of…`, onlyWithSets: true });
            FGMShowHandler.setPageCursor();
            if (!attribute) {
                if (!FGMAssignPanel.collectAttributes(true).length) FGMPools._fail('Channel Sets: no patched fixture has named sets');
                this._redraw();
                return;
            }
            assignment.attribute = attribute;
        }

        field.setAutoLabel(this.autoLabel(assignment));

        await this.set(field.getLocationId(), assignment);
    }

    static _shownIn = new WeakMap();

    static _resetScrollFor(field, content) {
        if (this._shownIn.get(field) === content) return;
        this._shownIn.set(field, content);
        field.scrollY = 0;
    }

    static _buildPresets(field, a) {
        field.clearAllPresets();
        this._resetScrollFor(field, [a.type, a.pool, a.attribute, a.set].join('|'));
        const presets = [];

        switch (a.type) {
            case this.TYPES.FIXTURES:
                PatchManager.getAllFixtures().forEach(f => {
                    presets.push(new HCWPreset(`${f.fid} ${f.name}`)
                        .setDefaultColor(GS.MENU_BUTTONS.FIXTURE)
                        .setData({ _fixtureSelect: f.fid }));
                });
                break;

            case this.TYPES.PROGRAMMER_KEYS:
                MappingCore.keysOf(a.set).forEach(k => {
                    presets.push(new HCWPreset(k.speed ? `${k.label} · ${Speed.bpm(k.speed)}` : k.label)
                        .setDefaultColor(k.color || (k.key === 'clear' ? GS.MENU_BUTTONS.DANGER : GS.MENU_BUTTONS.DEFAULT))
                        .setData({ _programmerKey: k.key }));
                });
                break;

            case this.TYPES.POOL: {
                for (const slot of FGMPools.shownSlots(a.pool)) {
                    const item = FGMPools.getSlot(a.pool, slot);
                    const preset = new HCWPreset(FGMPools.slotLabel(a.pool, item, slot));
                    if (Pools.isSequencePool(a.pool)) preset.setProgress(FGMSequences.tileProgress(slot));
                    presets.push(preset
                        .setId(slot)
                        .setDefaultColor(FGMPools.tileColor(a.pool, item))
                        .setArt(FGMPools.tileArt(a.pool, item))
                        .setData({ _poolSlot: { pool: a.pool, slot } }));
                }
                break;
            }

            case this.TYPES.CHANNEL_SETS:
                this.collectChannelSets(a.attribute).forEach(s => {
                    presets.push(new HCWPreset(s.name)
                        .setDefaultColor(s.color || GS.MENU_BUTTONS.DEFAULT)
                        .setData({ _channelSet: { attribute: a.attribute, set: s.name, fids: s.fids } }));
                });
                break;
        }
        field.addPresets(...presets);
    }

    static collectChannelSets(attribute) {
        const fixtures = (Programmer.selection.length ? Programmer.getSelectedFixtures() : PatchManager.getAllFixtures())
            .filter(f => f.hasAttribute(attribute));
        const out = new Map();

        fixtures.forEach(f => {
            f.getChannelsForAttribute(attribute).forEach(ch => {
                ch.functions.filter(fn => fn.attribute === attribute).forEach(fn => {
                    const wheel = fn.wheel ? f.type.wheels[fn.wheel] : null;
                    fn.sets.forEach(set => {
                        if (!set.name) return;
                        if (!out.has(set.name)) {
                            const slot = wheel && set.wheelSlotIndex ? wheel.slots[set.wheelSlotIndex - 1] : null;
                            out.set(set.name, { name: set.name, color: slot && slot.hex ? this._darken(slot.hex) : null, fids: [] });
                        }
                        const entry = out.get(set.name);
                        if (!entry.fids.includes(f.fid)) entry.fids.push(f.fid);
                    });
                });
            });
        });
        return [...out.values()];
    }

    static _wheelFunction(fixture, attribute) {
        for (const ch of fixture.getChannelsForAttribute(attribute)) {
            const fn = fixture.pickFunction(ch, attribute, (c) => Programmer.resolveRaw(fixture, c));
            if (fn && fn.wheel && fn.sets.some(s => s.wheelSlotIndex)) return fn;
        }
        return null;
    }

    static isWheelAttribute(fixture, attribute) {
        return !!this._wheelFunction(fixture, attribute);
    }

    static buildWheelData(attribute) {
        const pool = Programmer.selection.length ? Programmer.getSelectedFixtures() : PatchManager.getAllFixtures();
        const fixture = pool.find(f => this._wheelFunction(f, attribute))
            || PatchManager.getAllFixtures().find(f => this._wheelFunction(f, attribute));
        if (!fixture) return [];

        const fn = this._wheelFunction(fixture, attribute);
        const wheel = fixture.type.wheels[fn.wheel];
        if (!wheel || !wheel.slots.length) return [];

        const count = wheel.slots.length;
        const wrap = (i) => ((i - 1 + count) % count) + 1;
        const keyFor = (index) => {
            const slot = wheel.slots[index - 1];
            if (!slot) return GS.MAPPING.WHEEL_SLOT_EMPTY;
            if (slot.media && fixture.type.images[slot.media]) return fixture.type.images[slot.media];
            return slot.hex || GS.MAPPING.WHEEL_SLOT_DEFAULT;
        };
        const nameFor = (index) => wheel.slots[index - 1]?.name || `Slot ${index}`;

        const span = Math.max(1, fn.dmxTo - fn.dmxFrom + 1);
        const to255 = (raw) => Math.round(((raw - fn.dmxFrom) / span) * 256);

        const pieces = [];
        fn.sets.forEach(set => {
            if (!set.wheelSlotIndex) return;
            const pf = set.physicalFrom ?? 0;
            const pt = set.physicalTo ?? pf;
            const len = set.dmxTo - set.dmxFrom + 1;

            const cuts = [0, 1];
            [-0.25, 0.25].forEach(edge => {
                if (pf !== pt) {
                    const t = (edge - pf) / (pt - pf);
                    if (t > 0 && t < 1) cuts.push(t);
                }
            });
            cuts.sort((a, b) => a - b);

            for (let i = 0; i < cuts.length - 1; i++) {
                const mid = pf + (pt - pf) * ((cuts[i] + cuts[i + 1]) / 2);
                const slot = set.wheelSlotIndex;
                const slots = mid > 0.25 ? [slot, wrap(slot + 1)] : mid < -0.25 ? [wrap(slot - 1), slot] : [slot];
                pieces.push({
                    from: set.dmxFrom + Math.round(cuts[i] * len),
                    to: set.dmxFrom + Math.round(cuts[i + 1] * len) - 1,
                    slots,
                    label: set.name || slots.map(nameFor).join(' / ')
                });
            }
        });

        const out = [];
        let lastEnd = -1;
        pieces.sort((a, b) => a.from - b.from).forEach(p => {
            const a = Math.max(to255(p.from), lastEnd + 1);
            const b = Math.min(255, to255(p.to + 1) - 1);
            if (a > b) return;
            lastEnd = b;
            const keys = p.slots.map(keyFor);
            out.push({ range: [a, b], data: keys.length === 1 ? keys[0] : keys, label: p.label });
        });
        return out;
    }

    static _darken(hex, factor = 0.55) {
        const c = [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * factor));
        return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
    }

    static init() {
        Programmer.on((event) => {
            if (event === 'selection') this._rebuildPresets = true;
            this.queueFeedback();
        });
        PatchManager.on(() => {
            this._rebuildPresets = true;
            this.queueFeedback();
        });
        Mapping.on((event) => {
            if (event === 'mapping') this._rebuildPresets = true;
            this.queueFeedback();
        });
        Pools.on((event) => {
            if (event === 'changed') this._rebuildPresets = true;
            this.queueFeedback();
        });
        Sequences.on((event) => {
            if (event === 'values') this.queueFeedback();
            else this.refreshMasters();
        });
        Masters.on(() => {
            this.refreshMasters();
            this.queueFeedback();
        });
        Speed.on(() => this.refreshSpeed());
        Park.on(() => this.queueFeedback());
    }

    static refreshSpeed() {
        HCWDB.getWindows().forEach(win => {
            const field = win.getContextField && win.getContextField();
            const a = field && this.isAssignable(field) ? this.get(field.getLocationId()) : null;
            if (a && (a.type === this.TYPES.SPEED || (a.type === this.TYPES.PROGRAMMER_KEYS && a.set === 'speed'))) this.refreshField(field, true);
        });
        this._redraw();
    }

    static refreshMasters() {
        const T = this.TYPES;
        HCWDB.getWindows().forEach(win => {
            const field = win.getContextField && win.getContextField();
            if (!field || field.getType() !== GLOBAL_TYPES.CONTEXT_FIELDS.FADER) return;
            const a = this.get(field.getLocationId());
            if (a && (a.type === T.EXECUTOR || a.type === T.GRAND_MASTER || a.type === T.PROGRAMMER_TIME)) this.refreshField(field);
        });
        const pages = HCWDB.getContextFieldByLocationId(GLOBAL_CORE.CONTEXT_FIELDS.PAGE_MENU.LOCATION_ID);
        const dark = Masters.blackout ? 'BLACKOUT' : Masters.grandMaster < 1 ? `GM ${Math.round(Masters.grandMaster * 100)} %` : null;
        if (pages) pages.setTag(dark, Masters.blackout ? GS.MAPPING.TAG_ARMED : GS.MAPPING.TAG_NOTE);
        this._redraw();
    }

    static _executorControls(slot) {
        const S = GS.FIELDS.SEQUENCE_EDITOR;
        const seq = Sequences.get(slot);
        const run = Sequences.playbackOf(slot);
        const info = FGMSequences.phaseInfo(run);
        const cue = run && seq ? seq.cues[run.index] : null;
        const state = !info || info.phase === 'on' || info.phase === 'release' ? '' : ` ${info.text}`;
        const off = !seq || !seq.cues.length;
        return {
            title: `${slot} ${seq ? seq.name : 'empty'}`,
            status: !seq ? 'no sequence' : !run ? 'off' : run.releasing ? info.text : `${run.cueNo} ${cue && !run.held ? cue.name : ''}${state}`,
            statusColor: info ? info.color : null,
            progress: info ? info.value : 0,
            buttons: [
                { key: 'back', label: '◀ Back', short: '◀', color: S.BUTTON_BACK, disabled: !run || run.releasing },
                { key: 'go', label: 'Go ▶', short: 'Go', color: S.BUTTON_GO, disabled: off, main: true },
                { key: 'pause', label: '⏸ Pause', short: '⏸', color: S.BUTTON_PAUSE, disabled: !run, active: !!(run && run.paused) },
                { key: 'off', label: 'Off', color: S.BUTTON_OFF, disabled: !run || run.releasing },
                { key: 'flash', label: 'Flash', color: S.BUTTON_FLASH, disabled: off, active: !!(run && run.flash), main: true, wide: true }
            ]
        };
    }

    static _grandMasterControls() {
        const dark = Masters.blackout;
        return {
            title: 'Grand Master',
            status: dark ? 'BLACKOUT' : 'all lights',
            statusColor: dark ? GS.STATUS.ERROR : null,
            progress: dark ? 1 : 0,
            buttons: [{ key: 'blackout', label: 'Blackout', color: GS.FIELDS.SEQUENCE_EDITOR.BUTTON_OFF, active: dark, activeColor: GS.STATUS.ERROR, main: true, wide: true }]
        };
    }

    static _speedControls(group) {
        const S = GS.FIELDS.SEQUENCE_EDITOR;
        return {
            title: `Speed ${group}`,
            status: `${Speed.bpm(group)} BPM`,
            statusColor: FGMAudioSync.isOn(group) ? GS.STATUS.GOOD : null,
            progress: 0,
            buttons: [
                { key: 'half', label: '÷ 2', color: S.BUTTON_BACK },
                { key: 'double', label: '× 2', color: S.BUTTON_BACK },
                { key: 'audio', label: 'Audio', color: S.BUTTON_PAUSE, active: FGMAudioSync.isOn(group) },
                { key: 'tap', label: 'Tap', color: S.BUTTON_GO, main: true, wide: true }
            ]
        };
    }

    static _programmerTimeControls() {
        const t = Masters.programmerTime;
        return {
            title: 'Programmer Time',
            status: t ? `${t} s` : 'off',
            statusColor: t ? GS.STATUS.WARN : null,
            progress: 0,
            buttons: [{ key: 'off', label: 'Off', color: GS.FIELDS.SEQUENCE_EDITOR.BUTTON_OFF, disabled: !t, main: true, wide: true }]
        };
    }

    static _flashing = new WeakMap();

    static _flash(field, slot) {
        const held = this._flashing.get(field);
        if (held !== undefined) ConsoleLink.command(`Seq ${held} Flash off`);
        this._flashing.delete(field);
        if (slot === null) return;
        this._flashing.set(field, slot);
        ConsoleLink.command(`Seq ${slot} Flash on`);
    }

    static faderButton(field, key, down) {
        if (key === 'flash' && !down) { this._flash(field, null); return; }
        const a = this.get(field.getLocationId());
        if (!a) return;
        if (a.type === this.TYPES.GRAND_MASTER) {
            if (down && key === 'blackout') ConsoleLink.command('Blackout toggle');
            return;
        }
        if (a.type === this.TYPES.SPEED) {
            if (down && key !== 'title') this.programmerKey(`${key}${a.group}`);
            return;
        }
        if (a.type === this.TYPES.PROGRAMMER_TIME) {
            if (down && key === 'off') ConsoleLink.command('Programmer Time 0');
            return;
        }
        if (a.type !== this.TYPES.EXECUTOR) return;
        if (key === 'flash') this._flash(field, a.slot);
        else if (key === 'title') { if (!down) FGMSequences.openModal({ slot: a.slot }); }
        else if (down) ConsoleLink.command(`Seq ${a.slot} ${key[0].toUpperCase()}${key.slice(1)}`);
    }

    static queueFeedback() {
        if (this._feedbackQueued) return;
        this._feedbackQueued = true;
        Promise.resolve().then(() => {
            this._feedbackQueued = false;
            const rebuild = this._rebuildPresets;
            this._rebuildPresets = false;
            this.refreshAll(rebuild);
        });
    }

    static _outputRaw(fixture, channel) {
        return typeof Sequences !== 'undefined' ? Sequences.resolveRaw(fixture, channel) : Programmer.resolveRaw(fixture, channel);
    }

    static isBeingDragged(field) {
        return HCWTouch.isHeld(field);
    }

    static refreshAll(rebuildPresets = true) {
        if (typeof HCWDB === 'undefined') return;
        HCWDB.getWindows().forEach(win => {
            const field = win.getContextField && win.getContextField();
            if (!field || !this.isAssignable(field)) return;
            try {
                this.refreshField(field, rebuildPresets);
            } catch (e) {
                console.error(`Mapping feedback for ${field.getLocationId()} failed:`, e);
            }
        });
        HCWRender.updateFrame();
    }

    static _refreshPools(which) {
        HCWDB.getWindows().forEach(win => {
            const field = win.getContextField && win.getContextField();
            if (!field || !this.isAssignable(field)) return;
            const a = this.get(field.getLocationId());
            if (a && a.type === this.TYPES.POOL && which(a.pool)) this.refreshField(field, true);
        });
        HCWRender.updateFrame();
    }

    static refreshEffectPools() {
        this._refreshPools(pool => FGMPools.isEffectPool(pool));
    }

    static refreshSequencePools() {
        this._refreshPools(pool => Pools.isSequencePool(pool));
    }

    static _colorOnStage(field) {
        const light = Programmer.getSelectedFixtures().find(f => ColorMix.systemOf(f) === 'add');
        if (!light) return null;
        const byte = (norm) => Math.round(Math.max(0, Math.min(1, norm)) * 255);
        const level = (...attributes) => {
            const attribute = attributes.find(a => light.hasAttribute(a));
            return attribute ? Programmer.getAttributeState(attribute, [light.ref], this._outputRaw)?.norm || 0 : 0;
        };
        const extra = { white: byte(level('ColorAdd_W')), amber: byte(level('ColorAdd_A', 'ColorAdd_RY')), uv: byte(level('ColorAdd_UV')) };

        const mode = EffectsStore.colorMode();
        const { r, g, b } = field.getColors();
        const shown = ColorMix.levels(light, { r: r / 255, g: g / 255, b: b / 255 }, mode);
        if (Object.entries(shown).every(([attribute, norm]) => Math.abs(level(attribute) - norm) < 0.006)) return extra;

        const { ADDITIVE } = ColorMix;
        const color = mode === 'direct'
            ? { r: level(...ADDITIVE.r), g: level(...ADDITIVE.g), b: level(...ADDITIVE.b) }
            : ColorMix.colorOf(light, (ch) => this._outputRaw(light, ch));
        return { r: byte(color.r), g: byte(color.g), b: byte(color.b), ...extra };
    }

    static refreshField(field, rebuildPresets = false) {
        const a = this.get(field.getLocationId());
        if (typeof field.setTag === 'function') field.setTag(a ? this.describe(a) : null);
        if (typeof field.setControls === 'function') field.setControls(null);
        if (!a) {
            if (field.getType() === GLOBAL_TYPES.CONTEXT_FIELDS.PRESETS && Array.isArray(field.presets)
                && !(field.presets.length && field.presets.every(p => this._isSetupPreset(p)))) {
                this._buildSetupPresets(field);
            }
            this._showControlValue(field);
            return;
        }
        const dragging = this.isBeingDragged(field);

        switch (a.type) {
            case this.TYPES.ATTRIBUTE: {
                if (dragging) break;
                const norm = MappingCore.controlNorm(a, MappingCore.attributeOf(a), this._outputRaw);
                if (norm !== null) this._writeFieldNorm(field, norm);
                else this._showControlValue(field);
                break;
            }
            case this.TYPES.POSITION: {
                if (dragging) break;
                const pan = MappingCore.controlNorm(a, 'Pan', this._outputRaw);
                const tilt = MappingCore.controlNorm(a, 'Tilt', this._outputRaw);
                if (pan !== null) field.pan = pan;
                if (tilt !== null) field.tilt = tilt;
                if (pan === null && tilt === null) this._showControlValue(field);
                break;
            }
            case this.TYPES.COLOR: {
                if (dragging) break;
                const color = typeof field.setColor === 'function' ? this._colorOnStage(field) : null;
                if (color) field.setColor(color); else this._showControlValue(field);
                break;
            }
            case this.TYPES.WHEEL: {
                if (rebuildPresets || !field.wheelData || !field.wheelData.length) {
                    field.setWheelData(this.buildWheelData(a.attribute), true);
                }
                if (dragging) break;
                const state = Programmer.getAttributeState(a.attribute, null, this._outputRaw);
                if (state) this._writeFieldNorm(field, state.norm);
                else this._showControlValue(field);
                break;
            }
            case this.TYPES.EXECUTOR:
                field.setControls(this._executorControls(a.slot));
                if (!dragging) field.value = Masters.sequence(a.slot);
                break;
            case this.TYPES.GRAND_MASTER:
                field.setControls(this._grandMasterControls());
                if (!dragging) field.value = Masters.grandMaster;
                break;
            case this.TYPES.SPEED:
                field.setControls(this._speedControls(a.group));
                if (!dragging) field.value = Math.min(1, Speed.bpm(a.group) / SpeedGroups.FADER_BPM);
                break;
            case this.TYPES.PROGRAMMER_TIME:
                field.setControls(this._programmerTimeControls());
                if (!dragging) field.value = Math.min(1, Masters.programmerTime / MastersCore.MAX_PROGRAMMER_TIME);
                break;
            case this.TYPES.FIXTURES:
            case this.TYPES.PROGRAMMER_KEYS:
            case this.TYPES.CHANNEL_SETS:
            case this.TYPES.POOL:
                if (a.type === this.TYPES.PROGRAMMER_KEYS || a.type === this.TYPES.POOL || a.type === this.TYPES.CHANNEL_SETS) {
                    const note = FGMPools.armedText() || FGMPools.currentMessage();
                    if (note) field.setTag(note, FGMPools.armed ? GS.MAPPING.TAG_ARMED : GS.MAPPING.TAG_NOTE);
                }
                if (rebuildPresets || field.presets.length === 0) this._buildPresets(field, a);
                this._updatePresetStates(field, a);
                break;
        }
    }

    static _showControlValue(field) {
        if (this.isBeingDragged(field)) return;
        const entry = Mapping.controlValues()[String(field.getLocationId())];
        if (!entry || !entry.v) return;
        const v = entry.v;
        const CF = GLOBAL_TYPES.CONTEXT_FIELDS;
        switch (field.getType()) {
            case CF.FADER:
            case CF.ENCODER:
            case CF.CUSTOM_WHEEL_ENCODER:
                if (v.value !== undefined) this._writeFieldNorm(field, v.value);
                break;
            case CF.XY_PAD:
                if (v.pan !== undefined) field.pan = v.pan;
                if (v.tilt !== undefined) field.tilt = v.tilt;
                break;
            case CF.COLOR_MAP_INPUT:
                if (typeof field.setColor === 'function' && v.r !== undefined) {
                    field.setColor({ r: v.r, g: v.g, b: v.b, white: v.w, amber: v.a, uv: v.u });
                }
                break;
        }
    }

    static _updatePresetStates(field, a) {
        field.presets.forEach(p => {
            const d = p.getData() || {};
            let on = false;
            p.setFlashing(false);
            if (d._fixtureSelect !== undefined) on = Programmer.isSelected(d._fixtureSelect) || Programmer.hasSelectedCells(d._fixtureSelect);
            else if (d._poolSlot) on = FGMPools.isActive(d._poolSlot.pool, d._poolSlot.slot);
            else if (/^audio[A-D]$/.test(d._programmerKey)) on = FGMAudioSync.isOn(d._programmerKey.slice(-1));
            else if (d._programmerKey !== undefined) {
                on = Mapping.keyIsOn(d._programmerKey);
                p.setFlashing(on && (['blind', 'blackout'].includes(d._programmerKey) || !!Pools.armed && Pools.armed.action === d._programmerKey));
            }
            else if (d._channelSet) {
                const state = Programmer.getAttributeState(a.attribute, Programmer.selection.length ? null : d._channelSet.fids);
                on = !!state && state.programmed && state.setName === d._channelSet.set;
            }
            p.setSelected(on);
        });
    }
}

globalThis.FGMMapping = FGMMapping;
