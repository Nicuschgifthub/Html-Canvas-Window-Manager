/**
 * FGMMapping — the webpage side of the control mapping: tags on the windows,
 * the generated preset buttons, and feedback from the programmer onto faders,
 * encoders and buttons. What a control *does* is decided on the console
 * server (MappingCore, global `Mapping`): this class only turns user input
 * into command lines and draws the state the server sends.
 *
 * Assignments are stored per location id in the show file
 * (memory.mapping.controls["1.003"] = { type, ... }):
 *
 *   attribute       Fader / Encoder → one attribute (e.g. Dimmer, Pan, Zoom)
 *                   on the selection, or on fixed fixtures when `fids` is set
 *   position        Pan/Tilt pad → Pan + Tilt of the selection
 *   color           Color picker → RGB(W/A/UV) mixing, CMY or nearest wheel slot
 *   wheel           Gobo / Color wheel → a wheel attribute (Gobo1, Color1 …) of the
 *                   selection; shows the GDTF slots (gobo images, colours, split colours)
 *   fixtures        Preset group → one button per patched fixture (selects it)
 *   programmerKeys  Preset group → Select all / Clear / Highlight / Next …
 *   pool            Preset group → a pool (Groups, Dimmer, Position, Color, Gobo,
 *                   Beam, Focus, All) — tap recalls, Store/Delete/Label + tap edits
 *   channelSets     Preset group → the named channel sets of an attribute
 *                   (gobos, colours, strobe modes …) for the selection
 *
 * Input:    keyword executors call FGMMapping.applyFromField(field) on user actions
 *           → a command line for the server ("Fader 1.003 At value 0.75").
 * Feedback: programmer / patch / mapping changes (from the server) update faders,
 *           encoders and preset groups. A control the user is dragging right now is
 *           left alone, so the server's echo never pulls it back mid-drag.
 *           Controls without an assignment show the last value any remote sent
 *           (memory.controlValues), so every browser shows the same positions.
 */
class FGMMapping {

    static get TYPES() {
        return MappingCore.TYPES;
    }

    static get PROGRAMMER_KEYS() {
        return MappingCore.PROGRAMMER_KEYS;
    }

    /** HCW render scripts load asynchronously — they may not exist yet at startup. */
    static _redraw() {
        if (typeof HCWRender !== 'undefined') HCWRender.updateFrame();
    }
    static _feedbackQueued = false;
    static _rebuildPresets = false;

    // ─────────────────────────────────────────────────────────────────────
    //  Store
    // ─────────────────────────────────────────────────────────────────────

    /** The assignment of a location id (from the server's copy). */
    static get(locationId) {
        return Mapping.get(locationId);
    }

    /** Assign a control — the server stores it, every remote redraws. */
    static set(locationId, assignment) {
        return Mapping.set(locationId, assignment);
    }

    /** Move an assignment when a control's location id changes. */
    static moveLocation(oldId, newId) {
        return Mapping.moveLocation(oldId, newId);
    }

    static remove(locationId) {
        return Mapping.remove(locationId);
    }

    /** Assignment types a field can take. */
    static typesFor(field) {
        const T = this.TYPES;
        const CF = GLOBAL_TYPES.CONTEXT_FIELDS;
        switch (field.getType()) {
            case CF.FADER:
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
        if (!loc || String(loc).startsWith('0.')) return false; // system windows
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
            channelSets: 'Channel Sets'
        }[type] || type;
    }

    /** Label a field gets from its assignment (e.g. "Dimmer"), null when there is none. */
    static autoLabel(a) {
        if (!a) return null;
        const T = this.TYPES;
        switch (a.type) {
            case T.NONE: return null;
            case T.ATTRIBUTE: return this.attributeLabel(a.attribute);
            case T.POSITION: return 'Pan / Tilt';
            case T.COLOR: return 'Color Mix';
            case T.WHEEL: return `${this.attributeLabel(a.attribute)} Wheel`;
            case T.POOL: return FGMPools.getType(a.pool)?.label || null;
            case T.CHANNEL_SETS: return `${this.attributeLabel(a.attribute)} Sets`;
            default: return this.typeLabel(a.type);
        }
    }

    /** Human readable description, e.g. "Dimmer · Selection". */
    static describe(a) {
        if (!a || a.type === this.TYPES.NONE) return '—';
        switch (a.type) {
            case this.TYPES.ATTRIBUTE:
                return `${this.attributeLabel(a.attribute)} · ${a.fids && a.fids.length ? `FID ${this._fidList(a.fids)}` : 'Selection'}`;
            case this.TYPES.POSITION:
                return 'Pan / Tilt · Selection';
            case this.TYPES.COLOR:
                return 'Color Mix · Selection';
            case this.TYPES.WHEEL:
                return `${this.attributeLabel(a.attribute)} Wheel · Selection`;
            case this.TYPES.FIXTURES:
                return 'Fixture Select';
            case this.TYPES.PROGRAMMER_KEYS:
                return 'Programmer Keys';
            case this.TYPES.POOL:
                return `${FGMPools.getType(a.pool)?.label || a.pool} Pool`;
            case this.TYPES.CHANNEL_SETS:
                return `${this.attributeLabel(a.attribute)} Sets`;
            default:
                return a.type;
        }
    }

    static _fidList(fids) {
        if (fids.length <= 3) return fids.join(',');
        return `${fids[0]}…${fids[fids.length - 1]} (${fids.length})`;
    }

    /** Pretty name of an attribute from the first fixture type that defines it. */
    static attributeLabel(attribute) {
        for (const { type } of PatchManager.getTypes()) {
            const def = type.attributes[attribute];
            // GDTF pretty names are often terse ("C1", "P") — same rule as the fixture sheet
            if (def) return FGMFixtureSheet.columnLabel(attribute, def.pretty);
        }
        return attribute;
    }

    // ─────────────────────────────────────────────────────────────────────
    //  Input (control → programmer)
    // ─────────────────────────────────────────────────────────────────────

    /** Quote a command line token (set names may contain spaces). */
    static q(text) {
        const t = String(text);
        return t.includes("'") ? `"${t.replace(/"/g, '')}"` : `'${t}'`;
    }

    static _num(v) {
        return String(Math.round((Number(v) || 0) * 100000) / 100000);
    }

    /**
     * Called by the keyword executors for user actions: the control's value as a
     * command line for the server. Returns true when something was sent.
     */
    static applyFromField(field) {
        if (!field || typeof field.getLocationId !== 'function') return false;
        const loc = field.getLocationId();
        if (!loc || String(loc).startsWith('0.')) return false; // system windows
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
                const c = field.getColors();
                const b = (v) => Math.round(Math.max(0, Math.min(255, Number(v) || 0)));
                line = `ColorMap ${loc} At r ${b(c.r)} g ${b(c.g)} b ${b(c.b)} w ${b(c.white)} a ${b(c.amber)} u ${b(c.uv)}`;
                break;
            }
        }
        if (!line) return false;
        ConsoleLink.command(line);
        return true;
    }

    /** Fader → 0..1, Encoder → coarse (outer) + fine (inner) for ~16 bit resolution. */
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

    // ─────────────────────────────────────────────────────────────────────
    //  Preset groups (generated content)
    // ─────────────────────────────────────────────────────────────────────

    /** A generated preset button was pressed → command line for the server. */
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
                // the server only applies it to the selection
                ConsoleLink.command(`ChannelSet ${thisFunctionData.attribute} ${this.q(thisFunctionData.set)}`);
                return;
        }
    }

    static programmerKey(key) {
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

    /** What an unassigned preset group offers to become (tap one = assign it). */
    static setupOptions() {
        const T = this.TYPES;
        return [
            { label: 'Fixture Select', color: GS.MENU_BUTTONS.FIXTURE, assign: { type: T.FIXTURES } },
            { label: 'Programmer Keys', color: GS.MENU_BUTTONS.SUBMENU, assign: { type: T.PROGRAMMER_KEYS } },
            ...FGMPools.TYPES.map(t => ({ label: t.label, color: t.color, assign: { type: T.POOL, pool: t.key } })),
            { label: 'Channel Sets …', color: GS.MENU_BUTTONS.SUBMENU, assign: { type: T.CHANNEL_SETS } }
        ];
    }

    /** Unassigned preset group → one button per thing it can become. */
    static _buildSetupPresets(field) {
        field.clearAllPresets();
        field.scrollY = 0;
        field.addPresets(...this.setupOptions().map(o =>
            new HCWPreset(o.label).setDefaultColor(o.color).setData({ _setupAssign: o.assign })
        ));
    }

    /** A setup button of an unassigned preset group was pressed → assign the group. */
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

        await this.set(field.getLocationId(), assignment);   // the server's echo rebuilds the buttons
    }

    static _buildPresets(field, a) {
        field.clearAllPresets();
        field.scrollY = 0;

        switch (a.type) {
            case this.TYPES.FIXTURES:
                PatchManager.getAllFixtures().forEach(f => {
                    field.addPresets(new HCWPreset(`${f.fid} ${f.name}`)
                        .setDefaultColor(GS.MENU_BUTTONS.FIXTURE)
                        .setData({ _fixtureSelect: f.fid }));
                });
                break;

            case this.TYPES.PROGRAMMER_KEYS:
                this.PROGRAMMER_KEYS.forEach(k => {
                    field.addPresets(new HCWPreset(k.label)
                        .setDefaultColor(k.color || (k.key === 'clear' ? GS.MENU_BUTTONS.DANGER : GS.MENU_BUTTONS.DEFAULT))
                        .setData({ _programmerKey: k.key }));
                });
                break;

            case this.TYPES.POOL: {
                // 1-based slots; always some empty ones after the last used slot
                const count = Math.max(30, Math.ceil((FGMPools.highestSlot(a.pool) + 10) / 10) * 10);
                for (let slot = 1; slot <= count; slot++) {
                    const item = FGMPools.getSlot(a.pool, slot);
                    const preset = new HCWPreset(FGMPools.slotLabel(a.pool, item, slot));
                    if (Pools.isSequencePool(a.pool)) preset.setProgress(FGMSequences.tileProgress(slot));
                    field.addPresets(preset
                        .setId(slot)
                        .setDefaultColor(FGMPools.tileColor(a.pool, item))
                        .setData({ _poolSlot: { pool: a.pool, slot } }));
                }
                break;
            }

            case this.TYPES.CHANNEL_SETS:
                this.collectChannelSets(a.attribute).forEach(s => {
                    field.addPresets(new HCWPreset(s.name)
                        .setDefaultColor(s.color || GS.MENU_BUTTONS.DEFAULT)
                        .setData({ _channelSet: { attribute: a.attribute, set: s.name, fids: s.fids } }));
                });
                break;
        }
    }

    /**
     * Named channel sets for an attribute over the selection (or every fixture
     * that has it when nothing is selected). Unnamed GDTF ranges are skipped.
     */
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

    // ─────────────────────────────────────────────────────────────────────
    //  Wheels (gobo / colour wheel window)
    // ─────────────────────────────────────────────────────────────────────

    /** The wheel function for an attribute on a fixture: same choice the programmer makes. */
    static _wheelFunction(fixture, attribute) {
        for (const ch of fixture.getChannelsForAttribute(attribute)) {
            const fn = fixture.pickFunction(ch, attribute, (c) => Programmer.resolveRaw(fixture, c));
            if (fn && fn.wheel && fn.sets.some(s => s.wheelSlotIndex)) return fn;
        }
        return null;
    }

    /** Does any patched fixture have a wheel behind this attribute? */
    static isWheelAttribute(fixture, attribute) {
        return !!this._wheelFunction(fixture, attribute);
    }

    /**
     * Wheel data for HCWCustomEncoderField from the GDTF of the first selected
     * fixture with that wheel (or the first patched one).
     * The function's DMX range is spread over the wheel's 0-255 outer ring.
     *
     * Split colours: a set's physical value is the position relative to its
     * slot (0 = centred, ±0.5 = half way to the neighbour). Beyond ±0.25 both
     * slots show — covers Robe style (-0.5…0.5 per slot) and explicit
     * "Red / Green" sets at 0.5.
     */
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

            // split the set where the physical position crosses ±0.25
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

        // to the ring's 0-255 space without overlaps (an overlap would look like a split)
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

    /** Wheel colours make bright tiles — darken so white text stays readable. */
    static _darken(hex, factor = 0.55) {
        const c = [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * factor));
        return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
    }

    // ─────────────────────────────────────────────────────────────────────
    //  Feedback (programmer / patch → controls)
    // ─────────────────────────────────────────────────────────────────────

    static init() {
        Programmer.on((event) => {
            if (event === 'selection') this._rebuildPresets = true;
            this.queueFeedback();
        });
        PatchManager.on(() => {
            this._rebuildPresets = true;
            this.queueFeedback();
        });
        // from the server: new assignments / pool content rebuild the buttons,
        // control values and the armed key only change what is shown
        Mapping.on((event) => {
            if (event === 'mapping') this._rebuildPresets = true;
            this.queueFeedback();
        });
        Pools.on((event) => {
            if (event === 'changed') this._rebuildPresets = true;
            this.queueFeedback();
        });
        // running sequences move what the controls show
        if (typeof Sequences !== 'undefined') Sequences.on((event) => { if (event === 'values') this.queueFeedback(); });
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

    /** What a channel outputs before effects: programmer → running sequences → default. */
    static _outputRaw(fixture, channel) {
        return typeof Sequences !== 'undefined' ? Sequences.resolveRaw(fixture, channel) : Programmer.resolveRaw(fixture, channel);
    }

    /** The control the user has the finger / mouse on right now. */
    static isBeingDragged(field) {
        return typeof HCW !== 'undefined' && !!HCW.pointer.contextdrag && HCW.pointer.contextwindow === field;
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
        FGMMapping._redraw();
    }

    /** Only the windows showing an Effects pool (effect names / running state changed). */
    static refreshEffectPools() {
        HCWDB.getWindows().forEach(win => {
            const field = win.getContextField && win.getContextField();
            if (!field || !this.isAssignable(field)) return;
            const a = this.get(field.getLocationId());
            if (a && a.type === this.TYPES.POOL && FGMPools.isEffectPool(a.pool)) this.refreshField(field, true);
        });
        FGMMapping._redraw();
    }

    /** Only the windows showing a Sequences pool (names / running cue changed). */
    static refreshSequencePools() {
        HCWDB.getWindows().forEach(win => {
            const field = win.getContextField && win.getContextField();
            if (!field || !this.isAssignable(field)) return;
            const a = this.get(field.getLocationId());
            if (a && a.type === this.TYPES.POOL && Pools.isSequencePool(a.pool)) this.refreshField(field, true);
        });
        FGMMapping._redraw();
    }

    static refreshField(field, rebuildPresets = false) {
        const a = this.get(field.getLocationId());
        if (typeof field.setTag === 'function') field.setTag(a ? this.describe(a) : null);
        if (!a) {
            // an unassigned preset group shows what it can become (Fixture Select, Programmer Keys, pools …)
            if (field.getType() === GLOBAL_TYPES.CONTEXT_FIELDS.PRESETS && Array.isArray(field.presets)
                && !(field.presets.length && field.presets.every(p => this._isSetupPreset(p)))) {
                this._buildSetupPresets(field);
            }
            this._showControlValue(field);
            return;
        }
        // values the user is changing right now stay as they are (buttons still update)
        const dragging = this.isBeingDragged(field);

        switch (a.type) {
            // Assigned controls show the programmer value of their fixtures. When no target
            // fixture has the attribute (e.g. nothing selected) the control moved nothing on
            // the server — show its last value instead, like an unassigned control, so every
            // remote shows the same position.
            case this.TYPES.ATTRIBUTE: {
                if (dragging) break;
                const state = Programmer.getAttributeState(a.attribute, a.fids && a.fids.length ? a.fids : null, this._outputRaw);
                if (state) this._writeFieldNorm(field, state.norm);
                else this._showControlValue(field);
                break;
            }
            case this.TYPES.POSITION: {
                if (dragging) break;
                const pan = Programmer.getAttributeState('Pan', null, this._outputRaw);
                const tilt = Programmer.getAttributeState('Tilt', null, this._outputRaw);
                if (pan) field.pan = pan.norm;
                if (tilt) field.tilt = tilt.norm;
                if (!pan && !tilt) this._showControlValue(field);
                break;
            }
            case this.TYPES.COLOR: {
                if (dragging) break;
                const r = Programmer.getAttributeState('ColorAdd_R', null, this._outputRaw);
                const g = Programmer.getAttributeState('ColorAdd_G', null, this._outputRaw);
                const b = Programmer.getAttributeState('ColorAdd_B', null, this._outputRaw);
                if (r && g && b && typeof field.setColor === 'function') {
                    field.setColor({ r: Math.round(r.norm * 255), g: Math.round(g.norm * 255), b: Math.round(b.norm * 255) });
                } else if (!r && !g && !b) {
                    this._showControlValue(field);
                }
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

    /** Unassigned control: the last value any remote sent for it. */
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
            if (d._fixtureSelect !== undefined) on = Programmer.isSelected(d._fixtureSelect);
            else if (d._poolSlot) on = FGMPools.isActive(d._poolSlot.pool, d._poolSlot.slot);
            else if (d._programmerKey === 'highlight') on = Programmer.highlight;
            else if (['store', 'make', 'delete', 'label', 'move'].includes(d._programmerKey)) {
                on = !!FGMPools.armed && FGMPools.armed.action === d._programmerKey;
                p.setFlashing(on);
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
