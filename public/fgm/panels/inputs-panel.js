/*
 * FGMInputsPanel: the controls of MIDI controllers, OSC and Art-Net that move,
 * and what they do. Moving a fader is enough to find it in the list.
 * FGMInputSettingsPanel switches the inputs on.
 */

class FGMInputsPanel {
    static data = { controls: [], midi: [], osc: {}, dmx: [] };
    static _busy = false;

    static open() {
        return FGMPanels.open('inputs');
    }

    static settings() {
        return FGMShowHandler.getShowFile().settings.input || ShowDefaults.INPUT;
    }

    static async prepare() {
        if (this._busy || !ConsoleLink.connected) return;
        this._busy = true;
        try { this.data = await ConsoleLink.Inputs.list(); } catch (e) { /* the next time */ } finally { this._busy = false; }
    }

    static controlName(control) {
        const [kind, ...rest] = control.split('/');
        if (kind === 'osc') return `OSC /${rest.join('/')}`;
        if (kind === 'dmx') return `Art-Net ${rest[0]} · channel ${rest[1]}`;
        const what = rest.pop(), channel = (rest.pop() || '').replace('ch', '');
        const name = what.replace(/^cc/, 'CC ').replace(/^note/, 'Note ').replace(/^bend$/, 'Pitch bend');
        return `${rest.join('/')} · ${name}${channel === '1' && what !== 'bend' ? '' : ` (ch ${channel})`}`;
    }

    static describe(a) {
        if (!a) return '—';
        if (a.type === 'command') return `types "${a.line}"`;
        if (a.type === 'executorKey') return `Seq ${a.slot} · ${this.EXECUTOR_KEYS.find(k => k.key === a.key)?.label || a.key}`;
        if (a.type === 'programmerKey') return `Key ${this._keys().find(k => k.key === a.key)?.label || a.key}`;
        return FGMMapping.describe(a);
    }

    static how(a) {
        if (!a || this.isButton(a)) return a ? 'press' : '';
        const way = a.relative ? `endless ${this.ENDLESS.find(e => e.key === a.relative)?.short || ''}` : a.pickup ? 'pick up' : 'direct';
        return way + (a.invert ? ', inverted' : '');
    }

    static isButton(a) {
        return ['command', 'executorKey', 'programmerKey'].includes(a.type);
    }

    static get EXECUTOR_KEYS() {
        return [{ key: 'go', label: 'Go' }, { key: 'back', label: 'Back' }, { key: 'pause', label: 'Pause' }, { key: 'off', label: 'Off' }, { key: 'flash', label: 'Flash (as long as pressed)' }];
    }

    static get ENDLESS() {
        return [
            { key: 'twos', short: 'A', label: 'Endless encoder A (1 = right, 127 = left)' },
            { key: 'offset', short: 'B', label: 'Endless encoder B (65 = right, 63 = left)' },
            { key: 'sign', short: 'C', label: 'Endless encoder C (1 = right, 65 = left)' }
        ];
    }

    static _keys() {
        const all = [...MappingCore.PROGRAMMER_KEYS, ...MappingCore.SELECTION_KEYS, ...MappingCore.SPEED_KEYS.filter(k => !k.key.startsWith('audio')), ...MappingCore.OFF_KEYS];
        return all.filter((k, i) => all.findIndex(o => o.key === k.key) === i);
    }

    static view() {
        const s = this.settings();
        const on = s.midi || s.osc || s.artnet.enabled;
        const list = [...this.data.controls].sort((a, b) => !!a.assignment - !!b.assignment || a.control.localeCompare(b.control, undefined, { numeric: true }));
        return {
            title: on ? 'Inputs — move a fader or press a button, then it is in this list' : 'Inputs — all switched off, tap the button below',
            headers: ['Control', 'Value', 'Does', 'How'],
            rows: list.map(c => [
                this.controlName(c.control),
                c.value === null ? '—' : `${Math.round(c.value * 100)} %${c.ago < 1200 ? ' ◀' : ''}`,
                this.describe(c.assignment),
                this.how(c.assignment) + (c.waits ? ' (waits for the value)' : '')
            ]),
            keys: list.map(c => c.control),
            addLabel: 'MIDI, OSC and Art-Net in: settings',
            removable: true
        };
    }

    static async act({ type, key, col }) {
        if (type === 'add') { await FGMPanels.open('inputSettings', {}, { nested: true }); await this.prepare(); return null; }
        const entry = this.data.controls.find(c => c.control === key);
        if (!entry) return null;
        let next;
        if (type === 'delete') next = null;
        else if (col === 3 && entry.assignment && !this.isButton(entry.assignment)) next = await this.chooseHow(entry);
        else next = await this.chooseFunction(entry);
        if (next === undefined) return null;
        await ConsoleLink.Inputs.assign(key, next);
        if (type === 'delete' && !entry.assignment) await ConsoleLink.Inputs.clearRecent();
        await this.prepare();
        return null;
    }

    static async chooseFunction({ control, assignment: current }) {
        const T = FGMMapping.TYPES;
        const name = this.controlName(control);
        const made = await FGMAssignPanel.chooseAssignment({
            label: name, current,
            types: [T.EXECUTOR, T.GRAND_MASTER, T.ATTRIBUTE, T.SPEED, T.PROGRAMMER_TIME],
            more: [
                { label: 'Button of an executor (Go, Flash …)', value: 'executorKey' },
                { label: 'Key (Store, Clear, Blackout, Tap …)', value: 'programmerKey' },
                { label: 'Any typed command', value: 'command' }
            ],
            choose: (type) => this._chooseButton(type, name, current)
        });
        if (!made || this.isButton(made)) return made;
        const old = current && !this.isButton(current) ? current : { pickup: control.startsWith('midi/') && !control.endsWith('/bend') };
        return { ...made, ...(old.pickup ? { pickup: true } : {}), ...(old.relative ? { relative: old.relative, step: old.step } : {}), ...(old.invert ? { invert: true } : {}) };
    }

    static async _chooseButton(type, name, current) {
        if (type === 'executorKey') {
            const slot = await FGMSequences.pickSequence(current?.slot);
            if (!slot) return undefined;
            const key = await FGMModal.choose({ title: `${name} → sequence ${slot}`, options: this.EXECUTOR_KEYS.map(k => ({ label: k.label, value: k.key, selected: current?.key === k.key })) });
            return key ? { type, slot, key } : undefined;
        }
        if (type === 'programmerKey') {
            const key = await FGMModal.choose({ title: `${name} → key`, options: this._keys().map(k => ({ label: k.label, value: k.key, color: k.color, selected: current?.key === k.key })) });
            return key ? { type, key } : undefined;
        }
        const line = await FGMModal.input({
            label: `${name} → command, e.g. Go Seq 2 or Group 1 At Full`, initial: current?.line || '',
            verify: (v) => (String(v).trim() ? { valid: true, infoText: '' } : { valid: false, infoText: 'type a command' })
        });
        return line ? { type, line: line.trim() } : undefined;
    }

    static async chooseHow({ control, assignment: a }) {
        const { pickup, relative, invert, step, ...rest } = a;
        const pick = await FGMModal.choose({
            title: `How does ${this.controlName(control)} work?`,
            options: [
                { label: 'Pick up: waits until it passes the value, nothing jumps', value: { pickup: true }, selected: !!pickup },
                { label: 'Direct: the value jumps to the fader (right for motor faders)', value: {}, selected: !pickup && !relative },
                ...(/\/cc\d+$/.test(control) ? this.ENDLESS.map(e => ({ label: e.label, value: { relative: e.key }, selected: relative === e.key })) : []),
                ...(relative ? [['Slow', 0.0025], ['Normal', 0.005], ['Fast', 0.01], ['Very fast', 0.02]]
                    .map(([label, by]) => ({ label: `${label} encoder`, value: { relative, step: by }, color: GS.MENU_BUTTONS.FIXTURE, selected: (step || 0.005) === by })) : []),
                { label: invert ? 'Not inverted' : 'Inverted', value: 'invert', color: GS.MENU_BUTTONS.CREATE }
            ]
        });
        if (!pick) return undefined;
        if (pick === 'invert') { const { invert: gone, ...others } = a; return invert ? others : { ...others, invert: true }; }
        return { ...rest, ...pick, ...(invert ? { invert: true } : {}) };
    }
}

class FGMInputSettingsPanel {
    static get MODES() {
        return [
            { key: 'highest', label: 'the highest value wins', long: 'Mix in: the highest value wins' },
            { key: 'replace', label: 'replaces ours', long: 'Replace our output as long as it comes in' },
            { key: 'controls', label: 'as controls', long: 'Use the channels as faders and buttons' }
        ];
    }

    static prepare() {
        return FGMInputsPanel.prepare();
    }

    static _route(r) {
        const range = (a) => (r.count > 1 ? `${a} – ${a + r.count - 1}` : `${a}`);
        return `Art-Net ${range(r.from)}${r.mode === 'controls' ? '' : ` → patch ${range(r.to)}`}`;
    }

    static schema() {
        const s = FGMInputsPanel.settings();
        const { midi, osc, dmx } = FGMInputsPanel.data;
        const info = (id, label, value, color) => ({ type: 'info', id, label, value: String(value), color });
        const own = FGMMidi.devices();
        return {
            items: [
                {
                    type: 'folder', id: 'midi', title: 'MIDI',
                    items: [
                        { type: 'toggle', id: 'midi', label: 'MIDI controllers', value: s.midi },
                        ...(s.midi ? [
                            ...(midi.length ? midi.map((d, i) => info(`midi${i}`, d.name, d.error || 'plugged into the console', d.error ? GS.STATUS.ERROR : GS.STATUS.GOOD)) : [info('none', 'At the console', 'no controller found')]),
                            { type: 'toggle', id: 'feedback', label: 'Motor faders and button lights follow the console', value: s.feedback },
                            { type: 'toggle', id: 'screenMidi', label: 'Also the ones plugged into this screen', value: FGMMidi.isOn() },
                            ...(FGMMidi.isOn() ? (FGMMidi.error ? [info('error', 'This screen', FGMMidi.error, GS.STATUS.ERROR)]
                                : own.length ? own.map((d, i) => info(`own${i}`, d.name, 'plugged into this screen', GS.STATUS.GOOD)) : [info('ownNone', 'This screen', 'no controller found')]) : [])
                        ] : [])
                    ]
                },
                {
                    type: 'folder', id: 'osc', title: 'OSC',
                    items: [
                        { type: 'toggle', id: 'osc', label: 'Receive OSC', value: s.osc },
                        { type: 'value', id: 'oscPort', label: 'UDP port', value: String(s.oscPort) },
                        ...(s.osc ? [info('oscState', 'State', osc.error || (osc.port ? `listening on port ${osc.port}` : '…'), osc.error ? GS.STATUS.ERROR : GS.STATUS.GOOD), info('oscCmd', 'Typed commands', '/cmd "Go Seq 1"')] : [])
                    ]
                },
                {
                    type: 'folder', id: 'artnet', title: 'Art-Net in',
                    items: [
                        { type: 'toggle', id: 'artnet', label: 'Receive Art-Net', value: s.artnet.enabled },
                        ...s.artnet.routes.map((r, i) => ({ type: 'button', id: `route:${i}`, label: this._route(r), hint: r.enabled ? this.MODES.find(m => m.key === r.mode).label : 'off' })),
                        { type: 'button', id: 'addRoute', label: '+ Use another universe' },
                        ...dmx.map((u, i) => info(`dmx${i}`, `Universe ${u.universe} comes in`, `from ${u.ip}${u.other ? `, ${u.other} is ignored` : ''}`, u.other ? GS.STATUS.WARN : GS.STATUS.GOOD))
                    ]
                }
            ]
        };
    }

    static async change(id, value) {
        if (id === 'screenMidi') { await FGMMidi.set(value); return FGMMidi.error ? `⚠ ${FGMMidi.error}` : null; }
        const s = FGMInputsPanel.settings();
        await ConsoleLink.Show.setInput(id === 'artnet' ? { artnet: { ...s.artnet, enabled: value } } : { [id]: value });
        await FGMInputsPanel.prepare();
        return null;
    }

    static async press(id) {
        const s = FGMInputsPanel.settings();
        const save = (routes) => ConsoleLink.Show.setInput({ artnet: { ...s.artnet, routes } });
        if (id === 'oscPort') {
            const v = await FGMModal.input({ label: 'UDP port for OSC', initial: s.oscPort, verify: FGMModal.verifyInt(1024, 65535) });
            if (v !== null) await ConsoleLink.Show.setInput({ oscPort: Number(v) });
        } else if (id === 'addRoute') {
            const last = s.artnet.routes[s.artnet.routes.length - 1];
            const route = await this.editRoute({ from: last ? last.from + last.count : 0, to: last ? last.to + last.count : 1, count: 1, mode: 'highest', enabled: true }, true);
            if (route) await save([...s.artnet.routes, route]);
        } else if (id.startsWith('route:')) {
            const i = Number(id.slice('route:'.length));
            const route = await this.editRoute(s.artnet.routes[i]);
            if (route !== undefined) await save(s.artnet.routes.flatMap((r, n) => (n !== i ? [r] : route ? [route] : [])));
        }
        await FGMInputsPanel.prepare();
        return null;
    }

    /* The changed route, null = delete it, undefined = nothing changed. */
    static async editRoute(route, isNew = false) {
        const r = { ...route };
        const number = async (key, label, low, high) => {
            const v = await FGMModal.input({ label, initial: r[key], verify: FGMModal.verifyInt(low, high) });
            if (v !== null) r[key] = Number(v);
        };
        while (true) {
            const pick = await FGMModal.choose({
                title: this._route(r),
                options: [
                    { label: `Art-Net universe that comes in: ${r.from}`, value: 'from' },
                    ...(r.mode === 'controls' ? [] : [{ label: `Goes to patch universe: ${r.to}`, value: 'to' }]),
                    { label: `Number of universes: ${r.count}`, value: 'count' },
                    ...this.MODES.map(m => ({ label: m.long, value: m.key, selected: r.mode === m.key, color: GS.MENU_BUTTONS.FIXTURE })),
                    ...(isNew ? [] : [{ label: r.enabled ? 'Switch off' : 'Switch on', value: 'enabled' }, { label: 'Delete', value: 'delete', color: GS.MENU_BUTTONS.DANGER }]),
                    { label: isNew ? 'Add' : 'Done', value: 'done', color: GS.MENU_BUTTONS.CONFIRM }
                ]
            });
            if (!pick) return undefined;
            if (pick === 'done') return r;
            if (pick === 'delete') return null;
            if (pick === 'enabled') r.enabled = !r.enabled;
            else if (pick === 'from') await number('from', 'Art-Net universe that comes in (0 – 32767)', 0, 32767);
            else if (pick === 'to') await number('to', 'Patch universe', 1, 63999);
            else if (pick === 'count') await number('count', 'Number of universes', 1, 512);
            else r.mode = pick;
        }
    }
}

globalThis.FGMInputsPanel = FGMInputsPanel;
globalThis.FGMInputSettingsPanel = FGMInputSettingsPanel;
