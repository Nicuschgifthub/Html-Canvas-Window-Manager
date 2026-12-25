/*
 * FGMFixtureSheet: fills every HCWFixtureSheetField with one row per patched
 * fixture and one column per channel attribute, using parked, programmer, sequence
 * and default values. A tap on a value asks for a new one, a tap on a column header
 * chooses that attribute.
 */

class FGMFixtureSheet {
    static get GROUP_ORDER() {
        return ['Dimmer', 'Position', 'Color', 'Gobo', 'Beam', 'Focus', 'Shapers', 'Video', 'Control'];
    }

    static get GROUP_COLORS() {
        return GS.FEATURE_GROUPS.COLORS;
    }

    static get DEFAULT_HIDDEN_GROUPS() {
        return ['Control'];
    }

    static get DISPLAY_MODES() {
        return [
            { value: 'auto', label: 'As set in the show' },
            { value: 'units', label: '°, Hz, %' },
            { value: 'percent', label: 'Percent' },
            { value: 'dmx8', label: '0 – 255' },
            { value: 'float', label: '0 – 1' },
            { value: 'dmx', label: 'DMX (all bits)' }
        ];
    }

    static get FILTERS() {
        return [
            { value: 'all', label: 'All lights' },
            { value: 'programmed', label: 'Programmed' },
            { value: 'selected', label: 'Selected' },
            { value: 'parked', label: 'Parked' }
        ];
    }

    static filterOf(field) {
        return this.FILTERS.find(f => f.value === field.getSheetOptions().only) || this.FILTERS[0];
    }

    static nextFilter(field) {
        const filters = this.FILTERS.filter(f => f.value !== 'parked' || Park.fids.length);
        const at = filters.findIndex(f => f.value === this.filterOf(field).value);
        field.setSheetOptions({ only: filters[(at + 1) % filters.length].value });
        field.scrollX = 0;
        field.scrollY = 0;
        this.refreshField(field);
    }

    /* "auto" follows the setting of the show, where percent means real units if there are any. */
    static displayMode(display) {
        if (display && display !== 'auto') return display;
        const V = GLOBAL_TYPES.DMX_VALUE_TYPE;
        return { [V.DMX_BIT_8]: 'dmx8', [V.FLOAT]: 'float' }[FGMShowHandler.getValueTypeSettings()] || 'units';
    }

    static _queued = false;

    static init() {
        const queue = () => this.queueRefresh();
        Programmer.on(queue);
        PatchManager.on(queue);
        Sequences.on((event) => { if (event === 'values' || event === 'changed') queue(); });
        Effects.on(queue);
        Park.on(queue);
        /* The playback state changes all the time while a cue fades, the sheet only cares which cues are on. */
        let running = null;
        Sequences.on((event) => {
            if (event !== 'runtime') return;
            const now = JSON.stringify(Object.entries(Sequences.runtime).map(([slot, r]) => [slot, r.index, r.releasing]));
            if (now !== running) { running = now; queue(); }
        });
    }

    static queueRefresh() {
        if (this._queued) return;
        this._queued = true;
        Promise.resolve().then(() => {
            this._queued = false;
            this.refreshAll();
        });
    }

    static refreshAll() {
        if (typeof HCWDB === 'undefined') return;
        HCWRender.together(() => HCWDB.getWindows().forEach(win => {
            const field = win.getContextField && win.getContextField();
            if (field instanceof HCWFixtureSheetField) this.refreshField(field);
        }));
    }

    static collectColumns() {
        const seen = new Map();
        PatchManager.getAllFixtures().forEach(f => {
            f.channels.forEach(ch => {
                if (ch.attribute === 'NoFeature' || seen.has(ch.attribute)) return;
                const def = f.type.attributes[ch.attribute] || {};
                seen.set(ch.attribute, { attribute: ch.attribute, pretty: this.columnLabel(ch.attribute, def.pretty), group: def.featureGroup || 'Other' });
            });
        });
        const order = this.GROUP_ORDER;
        const rank = (g) => { const i = order.indexOf(g); return i === -1 ? order.length - 1 : i; };
        return [...seen.values()]
            .map((c, i) => ({ ...c, i }))
            .sort((a, b) => (rank(a.group) - rank(b.group)) || (a.i - b.i));
    }

    static columnLabel(attribute, pretty) {
        if (!pretty) return attribute;
        if (/^Color(Add|Sub)_/.test(attribute)) return pretty;
        return pretty.length >= 4 ? pretty : attribute;
    }

    static availableGroups() {
        return [...new Set(this.collectColumns().map(c => c.group))];
    }

    static visibleGroups(field) {
        const opts = field.getSheetOptions();
        const all = this.availableGroups();
        if (Array.isArray(opts.groups)) return all.filter(g => opts.groups.includes(g));
        return all.filter(g => !this.DEFAULT_HIDDEN_GROUPS.includes(g));
    }

    static refreshField(field) {
        const display = this.displayMode(field.getSheetOptions().display);
        const groups = this.visibleGroups(field);
        const fixtures = PatchManager.getAllFixtures();
        const showCells = !!field.getSheetOptions().children;
        const filter = this.filterOf(field);
        const isSelected = (f) => Programmer.isSelected(f.ref) || (!f.parent && Programmer.hasSelectedCells(f.fid));
        const units = (showCells ? fixtures.flatMap(f => [f, ...f.cells]) : fixtures).filter(f => filter.value === 'all'
            || (filter.value === 'programmed' ? Programmer.hasValues(f.ref) : filter.value === 'parked' ? Park.isParked(f.ref) : isSelected(f)));
        const listed = { programmed: (f, ch) => Programmer.isChannelProgrammed(f.fid, ch.key), parked: (f, ch) => Park.rawOf(f.fid, ch.key) !== undefined }[filter.value];
        const used = listed && new Set(units.flatMap(f => f.channels.filter(ch => listed(f, ch)).map(ch => ch.attribute)));
        const attrColumns = this.collectColumns().filter(c => (used ? used.has(c.attribute) : groups.includes(c.group)));

        const columns = [
            { label: 'FID', width: field.getSheetOptions().children ? 58 : 46 },
            { label: 'Name', width: 120 },
            ...attrColumns.map(c => ({
                label: c.pretty,
                attribute: c.attribute,
                chosen: Programmer.attribute === c.attribute,
                width: c.group === 'Color' || c.group === 'Gobo' || c.group === 'Beam' ? 86 : 66,
                group: c.group,
                groupColor: this.GROUP_COLORS[c.group] || GS.FEATURE_GROUPS.COLOR_FALLBACK
            }))
        ];

        const moving = Sequences.effectChannels();
        const parked = Park.fids.length;
        const programmedFixtures = fixtures.filter(f => Programmer.hasValues(f.ref)).length;
        const rows = units.map(f => {
            const hasValues = Programmer.hasValues(f.ref);
            const played = f.parent ? f.channels.some(ch => Sequences.outputOf(f.fid, ch.key)) : Sequences.hasOutput(f.fid);
            return {
                id: f.ref,
                selected: Programmer.isSelected(f.ref) || (!f.parent && !showCells && Programmer.hasSelectedCells(f.fid)),
                cells: [
                    { text: String(f.ref), color: Park.isParked(f.ref) ? GS.FIELDS.FIXTURE_SHEET.VALUE_PARKED : hasValues ? GS.FIELDS.FIXTURE_SHEET.FID_PROGRAMMED : played ? GS.FIELDS.FIXTURE_SHEET.VALUE_PLAYBACK : GS.FIELDS.FIXTURE_SHEET.FID },
                    { text: f.parent ? `   └ ${f.cellIndex}` : f.name, color: GS.FIELDS.FIXTURE_SHEET.NAME },
                    ...attrColumns.map(c => this._cell(f, c.attribute, display, moving))
                ]
            };
        });

        const sel = Programmer.selection.length;
        field.setSheet({
            filter: { label: filter.label, on: filter.value !== 'all' },
            empty: !fixtures.length ? null : { selected: 'No light is selected', parked: 'No light is parked' }[filter.value] || 'Nothing in the programmer',
            subtitle: [FGMFixtureViewer.blindLabel(), Programmer.highlight && 'HIGHLIGHT', `${fixtures.length} fixtures`, `${sel} selected`, `${programmedFixtures} in programmer`, parked && `${parked} parked`].filter(Boolean).join(' · '),
            fixed: 2,
            columns,
            rows
        });
    }

    static _cell(fixture, attribute, display, moving = new Set()) {
        const used = fixture.getChannelsForAttribute(attribute);
        const channels = fixture.channels.filter(ch => ch.attribute === attribute && (!ch.virtual || used.includes(ch)));
        if (!channels.length) return { text: '', bg: GS.FIELDS.FIXTURE_SHEET.NO_CHANNEL_BG };

        const read = (ch) => Park.rawOf(fixture.fid, ch.key) ?? Sequences.resolveRaw(fixture, ch);
        const first = channels[0];
        const raw = read(first);
        const mixed = channels.some(ch => read(ch) !== raw);
        const parked = channels.some(ch => Park.rawOf(fixture.fid, ch.key) !== undefined);
        const programmed = channels.some(ch => Programmer.isChannelProgrammed(fixture.fid, ch.key));
        const played = !programmed && channels.some(ch => Sequences.outputOf(fixture.fid, ch.key));
        const { fn, set } = fixture.decodeValue(first, raw, read);
        const C = GS.FIELDS.FIXTURE_SHEET;
        const programmedColor = parked ? C.VALUE_PARKED : programmed ? C.VALUE_PROGRAMMED : played ? C.VALUE_PLAYBACK : C.VALUE;

        if (fn && fn.attribute === 'NoFeature' && display !== 'dmx') return { text: '—', sub: parked ? 'Parked' : null, color: programmedColor };

        let text = this._format(fixture, fn, raw, display);
        if (mixed) text += '*';

        const names = [];
        if (fn && fn.attribute !== attribute && fn.attribute !== 'NoFeature') names.push(fn.name);
        if (set && set.name) names.push(set.name);
        const fx = channels.some(ch => moving.has(`${fixture.fid}\t${ch.key}`));
        const sub = [...(parked ? ['Parked'] : fx ? ['~ FX'] : []), ...names].join(' · ') || null;

        let bg = null;
        if (fn && fn.wheel && set && set.wheelSlotIndex) {
            const slot = fixture.type.wheels[fn.wheel]?.slots[set.wheelSlotIndex - 1];
            if (slot && slot.hex) bg = FGMMapping._darken(slot.hex, 0.45);
        }

        return { text, sub, color: programmedColor, bg };
    }

    /* Units that are shown instead of percent, `digits` after the point. */
    static get UNITS() {
        return {
            Angle: { sign: '°', digits: 0 },
            AngularSpeed: { sign: '°/s', digits: 1 },
            Frequency: { sign: 'Hz', digits: 1 },
            Temperature: { sign: 'K', digits: 0 },
            Time: { sign: 's', digits: 1 }
        };
    }

    static _unitOf(fixture, fn) {
        if (fn.physicalFrom === fn.physicalTo) return null;
        return this.UNITS[fixture.type.attributes[fn.attribute]?.physicalUnit] || null;
    }

    static _format(fixture, fn, raw, display) {
        const mode = this.displayMode(display);
        if (mode === 'dmx' || !fn) return String(raw);
        const norm = FixturePatch.rawToNorm(fn, raw);
        if (mode === 'dmx8') return String(Math.round(norm * 255));
        if (mode === 'float') return norm.toFixed(2);
        const unit = mode === 'units' ? this._unitOf(fixture, fn) : null;
        if (!unit) return `${Math.round(norm * 100)}%`;
        return `${Number(FixturePatch.rawToPhysical(fn, raw).toFixed(unit.digits))}${unit.sign}`;
    }

    static pressed(field, type, data) {
        const A = GLOBAL_TYPES.ACTIONS.FIXTURE_SHEET_UPDATES;
        if (type === A.FILTER_PRESS) this.nextFilter(field);
        else if (type === A.HEADER_PRESS) Programmer.chooseAttribute(Programmer.attribute === data.attribute ? null : data.attribute);
        else if (type === A.CELL_PRESS) this.editCell(field, data.rowId, data.attribute).catch(e => console.error('Fixture sheet:', e));
    }

    /* Asks for the value of a cell. A selected light stands for the whole selection. */
    static async editCell(field, ref, attribute) {
        const light = PatchManager.getTarget(ref);
        const channel = light && light.getChannelsForAttribute(attribute)[0];
        if (!channel) return;
        const all = Programmer.isSelected(ref);
        const targets = all ? Programmer.getSelectedFixtures().filter(f => f.hasAttribute(attribute)) : [light];
        const job = {
            light, channel, attribute,
            fids: targets.map(f => f.ref),
            title: `${FGMMapping.attributeLabel(attribute)} of ${targets.length > 1 ? `${targets.length} lights` : light.ref}`,
            programmed: targets.some(f => f.getChannelsForAttribute(attribute).some(ch => Programmer.isChannelProgrammed(f.fid, ch.key))),
            mode: this.displayMode(field.getSheetOptions().display)
        };
        try {
            if (job.fids.some(r => this._isParked(r, attribute)) && !await this._askParked(job)) return;
            const wanted = this._hasChoices(channel) ? await this._chooseSet(job) : 'type';
            if (wanted === 'type') await this._typeValue(job);
            else if (wanted === 'clear') await Programmer.clearAttribute(attribute, job.fids);
            else if (wanted) await Programmer.setChannelSet(wanted.attribute, wanted.set, job.fids);
        } finally {
            FGMShowHandler.setPageCursor();
        }
    }

    static _isParked(ref, attribute) {
        const light = PatchManager.getTarget(ref);
        return light.getChannelsForAttribute(attribute).some(ch => Park.rawOf(light.fid, ch.key) !== undefined);
    }

    /* A new value in the programmer changes nothing on the stage while the channel is parked. True = type one all the same. */
    static async _askParked({ attribute, fids, title }) {
        const answer = await FGMModal.choose({
            title: `${title} is parked`,
            options: [
                { label: 'Unpark it', value: 'unpark', color: GS.MENU_BUTTONS.CREATE },
                { label: 'Set a value for later …', value: 'value', color: GS.MENU_BUTTONS.SUBMENU }
            ]
        });
        if (answer === 'unpark') await Park.release(fids, { attribute });
        return answer === 'value';
    }

    static _functions(channel) {
        return channel.functions.filter(fn => fn.attribute && fn.attribute !== 'NoFeature');
    }

    /* Wheels, shutters and the like are chosen from a list, plain faders are typed. */
    static _hasChoices(channel) {
        const fns = this._functions(channel);
        return fns.some(fn => fn.wheel) || (new Set(fns.map(fn => fn.attribute)).size > 1 && fns.some(fn => fn.sets.some(s => s.name)));
    }

    static _chooseSet({ light, channel, programmed, title }) {
        const { set: now } = light.decodeValue(channel, Sequences.resolveRaw(light, channel), (ch) => Sequences.resolveRaw(light, ch));
        const seen = new Set();
        const sets = this._functions(channel).flatMap(fn => {
            const slots = (fn.wheel && light.type.wheels[fn.wheel]?.slots) || [];
            return fn.sets.filter(s => s.name && !seen.has(`${fn.attribute}|${s.name}`) && seen.add(`${fn.attribute}|${s.name}`)).map(s => {
                const slot = slots[s.wheelSlotIndex - 1];
                const image = slot && slot.media ? light.type.images[slot.media] : null;
                return {
                    label: s.name,
                    value: { attribute: fn.attribute, set: s.name },
                    color: slot && slot.hex && !image ? FGMMapping._darken(slot.hex) : null,
                    art: image ? { image } : null,
                    selected: s === now
                };
            });
        });
        return FGMModal.choose({
            title,
            options: [
                { label: 'Type a value …', value: 'type', color: GS.MENU_BUTTONS.SUBMENU },
                ...(programmed ? [{ label: 'Take it out of the programmer', value: 'clear', color: GS.MENU_BUTTONS.SUBMENU }] : []),
                ...sets
            ]
        });
    }

    static async _typeValue({ light, channel, attribute, fids, title, programmed, mode }) {
        const read = (ch) => Sequences.resolveRaw(light, ch);
        const raw = read(channel);
        const fn = light.pickFunction(channel, attribute, read);
        if (!fn) return;
        const max = GDTFParser.maxValue(channel.bytes);
        const unit = mode === 'units' ? this._unitOf(light, fn) : null;
        const inside = raw >= fn.dmxFrom && raw <= fn.dmxTo ? raw : fn.dmxFrom;
        const norm = FixturePatch.rawToNorm(fn, inside);
        const part = (to, digits) => ({
            sign: to === 100 ? '%' : '', from: 0, to, now: Number((norm * to).toFixed(digits)),
            write: (v) => Programmer.setAttribute(attribute, v / to, fids)
        });
        const how = mode === 'dmx' ? { sign: '', from: 0, to: max, now: raw, write: (v) => Programmer.setAttributeRaw(attribute, v / max, fids) }
            : unit ? {
                sign: unit.sign,
                from: Math.min(fn.physicalFrom, fn.physicalTo),
                to: Math.max(fn.physicalFrom, fn.physicalTo),
                now: Number(FixturePatch.rawToPhysical(fn, inside).toFixed(unit.digits)),
                write: (v) => Programmer.setAttributePhysical(attribute, v, fids)
            }
                : mode === 'dmx8' ? part(255, 0) : mode === 'float' ? part(1, 2) : part(100, 0);
        const round = (v) => Number(v.toFixed(2));
        const range = `${round(how.from)} – ${round(how.to)}${how.sign}`;
        const text = await FGMModal.input({
            label: `${title}: ${range}${programmed ? ', empty = take out' : ''}`,
            initial: how.now,
            numeric: true,
            verify: (v) => {
                const s = String(v).trim();
                if (!s) return programmed ? { valid: true, infoText: 'takes the value out' } : { valid: false, infoText: range };
                const n = Number(s);
                return !Number.isNaN(n) && n >= how.from - 0.01 && n <= how.to + 0.01 ? { valid: true, infoText: '' } : { valid: false, infoText: range };
            }
        });
        if (text === null) return;
        if (!String(text).trim()) await Programmer.clearAttribute(attribute, fids);
        else await how.write(Number(text));
    }

    static describeGroups(field) {
        const vis = this.visibleGroups(field);
        const all = this.availableGroups();
        if (!all.length) return '-';
        return vis.length === all.length ? 'All' : (vis.join(', ') || 'None');
    }

    static async chooseGroups(field) {
        const all = this.availableGroups();
        if (!all.length) return;
        const picked = await FGMModal.choose({
            title: 'Columns — feature groups to show',
            multi: true,
            selected: this.visibleGroups(field),
            options: all.map(g => ({ label: g, value: g, color: FGMMapping._darken(this.GROUP_COLORS[g] || GS.FEATURE_GROUPS.COLOR_FALLBACK, 0.6) }))
        });
        if (picked) {
            field.setSheetOptions({ groups: picked });
            this.refreshField(field);
        }
    }

    static hasChildren() {
        return PatchManager.getAllFixtures().some(f => f.cells.length > 0);
    }

    static toggleChildren(field) {
        field.setSheetOptions({ children: !field.getSheetOptions().children });
        this.refreshField(field);
    }

    static async chooseDisplay(field) {
        const current = field.getSheetOptions().display || 'auto';
        const mode = await FGMModal.choose({
            title: 'Show the values as…',
            options: this.DISPLAY_MODES.map(m => ({ label: m.label, value: m.value, selected: m.value === current }))
        });
        if (mode) {
            field.setSheetOptions({ display: mode });
            this.refreshField(field);
        }
    }
}

globalThis.FGMFixtureSheet = FGMFixtureSheet;
