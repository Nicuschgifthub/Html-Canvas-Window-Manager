/*
 * FGMFixtureSheet: fills every HCWFixtureSheetField with one row per patched
 * fixture and one column per channel attribute, using programmer, sequence and
 * default values.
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
            { value: 'auto', label: 'Auto (°, Hz, %)' },
            { value: 'percent', label: 'Percent' },
            { value: 'dmx', label: 'DMX' }
        ];
    }

    static _queued = false;

    static init() {
        const queue = () => this.queueRefresh();
        Programmer.on(queue);
        PatchManager.on(queue);
        Sequences.on((event) => { if (event === 'values') queue(); });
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
        HCWDB.getWindows().forEach(win => {
            const field = win.getContextField && win.getContextField();
            if (field instanceof HCWFixtureSheetField) this.refreshField(field);
        });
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
        const display = field.getSheetOptions().display || 'auto';
        const groups = this.visibleGroups(field);
        const attrColumns = this.collectColumns().filter(c => groups.includes(c.group));
        const fixtures = PatchManager.getAllFixtures();

        const columns = [
            { label: 'FID', width: field.getSheetOptions().children ? 58 : 46 },
            { label: 'Name', width: 120 },
            ...attrColumns.map(c => ({
                label: c.pretty,
                width: c.group === 'Color' || c.group === 'Gobo' || c.group === 'Beam' ? 86 : 66,
                group: c.group,
                groupColor: this.GROUP_COLORS[c.group] || GS.FEATURE_GROUPS.COLOR_FALLBACK
            }))
        ];

        let programmedFixtures = 0;
        const showCells = !!field.getSheetOptions().children;
        const units = showCells ? fixtures.flatMap(f => [f, ...f.cells]) : fixtures;
        const rows = units.map(f => {
            const hasValues = Programmer.hasValues(f.ref);
            if (hasValues && !f.parent) programmedFixtures++;
            const played = f.parent ? f.channels.some(ch => Sequences.outputOf(f.fid, ch.key)) : Sequences.hasOutput(f.fid);
            return {
                id: f.ref,
                selected: Programmer.isSelected(f.ref) || (!f.parent && !showCells && Programmer.hasSelectedCells(f.fid)),
                cells: [
                    { text: String(f.ref), color: hasValues ? GS.FIELDS.FIXTURE_SHEET.FID_PROGRAMMED : played ? GS.FIELDS.FIXTURE_SHEET.VALUE_PLAYBACK : GS.FIELDS.FIXTURE_SHEET.FID },
                    { text: f.parent ? `   └ ${f.cellIndex}` : f.name, color: GS.FIELDS.FIXTURE_SHEET.NAME },
                    ...attrColumns.map(c => this._cell(f, c.attribute, display))
                ]
            };
        });

        const sel = Programmer.selection.length;
        field.setSheet({
            subtitle: `${fixtures.length} fixtures · ${sel} selected · ${programmedFixtures} in programmer${Programmer.highlight ? ' · HIGHLIGHT' : ''}`,
            fixed: 2,
            columns,
            rows
        });
    }

    static _cell(fixture, attribute, display) {
        const used = fixture.getChannelsForAttribute(attribute);
        const channels = fixture.channels.filter(ch => ch.attribute === attribute && (!ch.virtual || used.includes(ch)));
        if (!channels.length) return { text: '', bg: GS.FIELDS.FIXTURE_SHEET.NO_CHANNEL_BG };

        const read = (ch) => Sequences.resolveRaw(fixture, ch);
        const first = channels[0];
        const raw = read(first);
        const mixed = channels.some(ch => read(ch) !== raw);
        const programmed = channels.some(ch => Programmer.isChannelProgrammed(fixture.fid, ch.key));
        const played = !programmed && channels.some(ch => Sequences.outputOf(fixture.fid, ch.key));
        const { fn, set } = fixture.decodeValue(first, raw, read);
        const C = GS.FIELDS.FIXTURE_SHEET;
        const programmedColor = programmed ? C.VALUE_PROGRAMMED : played ? C.VALUE_PLAYBACK : C.VALUE;

        if (fn && fn.attribute === 'NoFeature' && display !== 'dmx') return { text: '—', color: programmedColor };

        let text = this._format(fixture, fn, raw, display);
        if (mixed) text += '*';

        const names = [];
        if (fn && fn.attribute !== attribute && fn.attribute !== 'NoFeature') names.push(fn.name);
        if (set && set.name) names.push(set.name);
        const sub = names.join(' · ') || null;

        let bg = null;
        if (fn && fn.wheel && set && set.wheelSlotIndex) {
            const slot = fixture.type.wheels[fn.wheel]?.slots[set.wheelSlotIndex - 1];
            if (slot && slot.hex) bg = FGMMapping._darken(slot.hex, 0.45);
        }

        return { text, sub, color: programmedColor, bg };
    }

    static _format(fixture, fn, raw, display) {
        if (display === 'dmx') return String(raw);
        if (!fn) return String(raw);
        const pct = `${Math.round(FixturePatch.rawToNorm(fn, raw) * 100)}%`;
        if (display === 'percent') return pct;

        const unit = fixture.type.attributes[fn.attribute]?.physicalUnit || 'None';
        const phys = FixturePatch.rawToPhysical(fn, raw);
        const round = (v, d = 0) => (Math.round(v * 10 ** d) / 10 ** d).toString();
        switch (unit) {
            case 'Angle': return `${round(phys)}°`;
            case 'AngularSpeed': return `${round(phys, 1)}°/s`;
            case 'Frequency': return `${round(phys, 1)}Hz`;
            case 'Temperature': return `${round(phys)}K`;
            case 'Time': return `${round(phys, 1)}s`;
            default: return pct;
        }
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
            title: 'Fixture sheet values',
            options: this.DISPLAY_MODES.map(m => ({ label: m.label, value: m.value, selected: m.value === current }))
        });
        if (mode) {
            field.setSheetOptions({ display: mode });
            this.refreshField(field);
        }
    }
}

globalThis.FGMFixtureSheet = FGMFixtureSheet;
