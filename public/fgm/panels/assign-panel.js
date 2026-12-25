/*
 * FGMAssignPanel: overview of every assignable control on every page and the
 * flow to assign one (choose function, attribute by feature group, …).
 */

class FGMAssignPanel {
    static open() {
        return FGMPanels.open('assign');
    }

    static view() {
        const controls = this.listControls();
        return {
            title: `Assignments — ${controls.filter(c => c.assignment).length} of ${controls.length} controls assigned`,
            headers: ['Location', 'Control', 'Page', 'Does'],
            rows: controls.map(c => [
                c.locationId,
                c.field.getLabel(),
                c.page === null || c.page === undefined ? '-' : FGMShowHandler.pageName(c.page),
                FGMMapping.describe(c.assignment)
            ]),
            keys: controls.map(c => c.locationId)
        };
    }

    static async act({ type, key }) {
        const field = type === 'cell' ? HCWDB.getContextFieldByLocationId(key) : null;
        if (field) await this.chooseFor(field);
        return null;
    }

    static listControls() {
        return HCWDB.getWindows()
            .map(win => ({ win, field: win.getContextField && win.getContextField() }))
            .filter(({ field }) => FGMMapping.isAssignable(field))
            .map(({ win, field }) => ({
                field,
                locationId: field.getLocationId(),
                page: win.getPageId(),
                assignment: FGMMapping.get(field.getLocationId())
            }))
            .sort((a, b) => String(a.locationId).localeCompare(String(b.locationId), undefined, { numeric: true }));
    }

    static async chooseFor(field) {
        const loc = field.getLocationId();
        const assignment = await this.chooseAssignment({
            label: field.getLabel(), title: `${field.getLabel()} (${loc}) does…`,
            types: FGMMapping.typesFor(field), current: FGMMapping.get(loc)
        });
        if (assignment === undefined) return undefined;
        field.setAutoLabel(FGMMapping.autoLabel(assignment));
        await FGMMapping.set(loc, assignment);
        return assignment;
    }

    /*
     * Asks what a control does: the assignment, { type: 'none' } or undefined when
     * nothing was chosen. `more` are further options, `choose(type)` asks for them.
     */
    static async chooseAssignment({ label, title = `${label} does…`, types, current = null, more = [], choose = null }) {
        const type = await FGMModal.choose({
            title,
            options: [
                { label: 'Nothing', value: FGMMapping.TYPES.NONE, color: GS.MENU_BUTTONS.NONE, selected: !current },
                ...types.map(t => ({ label: FGMMapping.typeLabel(t), value: t, selected: !!current && current.type === t })),
                ...more.map(o => ({ ...o, selected: !!current && current.type === o.value }))
            ]
        });
        if (!type) return undefined;
        if (more.some(o => o.value === type)) return choose(type);

        let assignment = null;
        const T = FGMMapping.TYPES;

        if (type === T.ATTRIBUTE) {
            const attribute = await this.chooseAttribute({ title: `${label} → attribute`, current: current?.attribute, withChosen: true });
            if (!attribute) return undefined;
            const name = attribute === MappingCore.CHOSEN ? 'The chosen attribute' : FGMMapping.attributeLabel(attribute);

            const target = attribute === MappingCore.CHOSEN ? 'selection' : await FGMModal.choose({
                title: `${name} on…`,
                options: [
                    { label: 'Selected fixtures', value: 'selection', selected: !current?.fids },
                    { label: 'Fixed fixtures', value: 'fixed', selected: !!current?.fids }
                ]
            });
            if (!target) return undefined;

            const mode = await this.chooseMode(name, current);
            if (!mode) return undefined;

            assignment = { type, attribute, ...(mode === 'absolute' ? {} : { mode }) };
            if (target === 'fixed') {
                const fixtures = PatchManager.getAllFixtures().filter(f => f.hasAttribute(attribute));
                if (!fixtures.length) return undefined;
                const fids = await FGMModal.choose({
                    title: `Fixtures for ${FGMMapping.attributeLabel(attribute)}`,
                    multi: true,
                    selected: current?.fids || [],
                    options: fixtures.map(f => ({ label: `${f.fid} ${f.name}`, value: f.fid, color: GS.MENU_BUTTONS.FIXTURE }))
                });
                if (!fids || !fids.length) return undefined;
                assignment.fids = fids.sort((a, b) => a - b);
            }
        } else if (type === T.POSITION) {
            const mode = await this.chooseMode('Pan / Tilt', current);
            if (!mode) return undefined;
            assignment = { type, ...(mode === 'absolute' ? {} : { mode }) };
        } else if (type === T.PROGRAMMER_KEYS) {
            const set = await FGMModal.choose({
                title: `${label} → keys`,
                options: MappingCore.KEY_SETS.map(s => ({ label: s.label, value: s.key, selected: current?.type === type && (current.set || 'main') === s.key }))
            });
            if (!set) return undefined;
            assignment = { type, set };
        } else if (type === T.POOL) {
            const pool = await FGMModal.choose({
                title: `${label} → pool`,
                options: FGMPools.TYPES.map(t => ({ label: t.label, value: t.key, color: t.color, selected: current?.pool === t.key }))
            });
            if (!pool) return undefined;
            assignment = { type, pool };
        } else if (type === T.WHEEL) {
            const attribute = await this.chooseAttribute({ title: `${label} → wheel`, onlyWheels: true, current: current?.attribute });
            if (!attribute) return undefined;
            assignment = { type, attribute };
        } else if (type === T.CHANNEL_SETS) {
            const attribute = await this.chooseAttribute({ title: `${label} → sets of…`, onlyWithSets: true, current: current?.attribute });
            if (!attribute) return undefined;
            assignment = { type, attribute };
        } else if (type === T.EXECUTOR) {
            const slot = await FGMSequences.pickSequence(current?.slot);
            if (!slot) return undefined;
            assignment = { type, slot };
        } else if (type === T.SPEED) {
            const group = await FGMModal.choose({
                title: `${label} → speed group`,
                options: SpeedGroups.KEYS.map(k => ({ label: `Speed ${k} (${Speed.bpm(k)} BPM)`, value: k, selected: current?.group === k }))
            });
            if (!group) return undefined;
            assignment = { type, group };
        } else if (type !== T.NONE) {
            assignment = { type };
        }

        return assignment;
    }

    static chooseMode(name, current) {
        return FGMModal.choose({
            title: `${name}: how?`,
            options: MappingCore.MODES.map(m => ({ label: m.label, value: m.key, selected: MappingCore.modeOf(current).key === m.key }))
        });
    }

    static get FEATURE_COLORS() {
        return GS.FEATURE_GROUPS.DARK;
    }

    static collectAttributes(onlyWithSets = false, onlyWheels = false) {
        const out = new Map();
        PatchManager.getAllFixtures().forEach(f => {
            f.attributes.forEach(attr => {
                if (attr === 'NoFeature') return;
                if (onlyWheels && !FGMMapping.isWheelAttribute(f, attr)) return;
                if (onlyWithSets && !f.getChannelsForAttribute(attr).some(ch =>
                    ch.functions.some(fn => fn.attribute === attr && fn.sets.some(s => s.name)))) return;
                if (!out.has(attr)) {
                    const def = f.type.attributes[attr] || {};
                    out.set(attr, { attribute: attr, pretty: def.pretty || attr, group: def.featureGroup || 'Other', count: 0 });
                }
                out.get(attr).count++;
            });
        });

        if (out.size === 0 && !onlyWithSets && !onlyWheels) {
            ['Dimmer', 'Pan', 'Tilt', 'Zoom', 'Focus1', 'Shutter1', 'ColorAdd_R', 'ColorAdd_G', 'ColorAdd_B', 'ColorAdd_W', 'Iris', 'Frost1']
                .forEach(a => out.set(a, { attribute: a, pretty: a, group: 'Common', count: 0 }));
        }
        return [...out.values()];
    }

    static async chooseAttribute({ title, onlyWithSets = false, onlyWheels = false, current = null, withChosen = false }) {
        const attrs = this.collectAttributes(onlyWithSets, onlyWheels);
        if (!attrs.length) return null;
        const chosen = withChosen
            ? [{ label: 'Chosen in the fixture sheet', value: MappingCore.CHOSEN, color: GS.MENU_BUTTONS.SUBMENU, selected: current === MappingCore.CHOSEN }]
            : [];

        const toOption = (a) => ({
            label: a.count ? `${a.pretty} (${a.count})` : a.pretty,
            value: a.attribute,
            color: this.FEATURE_COLORS[a.group] || GS.FEATURE_GROUPS.DARK_FALLBACK,
            selected: a.attribute === current
        });

        if (attrs.length <= 24) return FGMModal.choose({ title, options: [...chosen, ...attrs.map(toOption)] });

        const groups = [...new Set(attrs.map(a => a.group))];
        while (true) {
            const group = await FGMModal.choose({
                title: `${title} — feature group`,
                options: [...chosen, ...groups.map(g => ({
                    label: `${g} (${attrs.filter(a => a.group === g).length})`,
                    value: g,
                    color: this.FEATURE_COLORS[g] || GS.FEATURE_GROUPS.DARK_FALLBACK,
                    selected: attrs.some(a => a.group === g && a.attribute === current)
                }))]
            });
            if (!group || group === MappingCore.CHOSEN) return group;
            const attribute = await FGMModal.choose({
                title: `${title} — ${group}  (tap background to go back)`,
                options: attrs.filter(a => a.group === group).map(toOption)
            });
            if (attribute) return attribute;
        }
    }
}

globalThis.FGMAssignPanel = FGMAssignPanel;
