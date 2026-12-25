/*
 * FGMShowSettingsPanel: name and description of the show, how values are shown,
 * how colours are mixed, the window grid and the layout this screen uses.
 */

class FGMShowSettingsPanel {
    static schema() {
        const show = FGMShowHandler.getShowFile();
        const V = GLOBAL_TYPES.DMX_VALUE_TYPE;
        const file = ConsoleLink.file || {};
        const layout = FGMShowHandler.getLayoutName();
        const names = Object.keys(show.layouts || {});
        const info = (id, label, value) => ({ type: 'info', id, label, value: String(value) });
        const count = Object.values(FGMShowHandler.getPages()).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0);
        return {
            items: [
                {
                    type: 'folder', id: 'general', title: 'General',
                    items: [
                        { type: 'text', id: 'name', label: 'Name', value: show.name },
                        { type: 'text', id: 'description', label: 'Description', value: show.description || '–' },
                        {
                            type: 'radio', id: 'valueType', label: 'Show values as', value: show.settings.valueType,
                            options: [{ label: 'Percent', value: V.PERCENT }, { label: '0 – 255', value: V.DMX_BIT_8 }, { label: '0 – 1', value: V.FLOAT }]
                        },
                        {
                            type: 'radio', id: 'colorMix', label: 'Colour mixing', value: show.settings.colorMix || 'direct',
                            options: [{ label: 'Only RGB', value: 'direct' }, { label: '+ White, Amber …', value: 'white' }, { label: 'Same on all lights', value: 'calibrated' }]
                        },
                        {
                            type: 'radio', id: 'grid', label: 'Window grid', value: show.hcwSettings.everyPixelX,
                            options: [{ label: 'Large', value: 100 }, { label: 'Medium', value: 50 }, { label: 'Fine', value: 25 }]
                        }
                    ]
                },
                {
                    type: 'folder', id: 'layout', title: `Windows on this screen: ${layout || 'shared'}`,
                    items: [
                        { type: 'button', id: 'layout:', label: 'Shared by all screens', hint: layout ? 'tap to use it' : '✓ in use' },
                        ...names.map(name => ({ type: 'button', id: `layout:${name}`, label: name, hint: name === layout ? '✓ in use' : 'tap to use it' })),
                        { type: 'button', id: 'addLayout', label: '+ Own layout, starts with these windows' },
                        ...(layout ? [{ type: 'button', id: 'removeLayout', label: `Delete the layout "${layout}"`, color: GLOBAL_STYLES.INFO.DANGER }] : [])
                    ]
                },
                {
                    type: 'folder', id: 'about', title: 'About this show',
                    items: [
                        info('file', 'File', file.fileName ? `shows/${file.fileName}` : '–'),
                        info('saved', 'Saved', file.dirty ? 'has changes' : 'yes'),
                        info('lights', 'Lights', PatchManager.getAllFixtures().length),
                        info('types', 'Fixture types', Object.keys(PatchManager._types).length),
                        info('windows', 'Windows', count),
                        info('format', 'File format', show.version.format || 1)
                    ]
                },
                {
                    type: 'folder', id: 'more', title: 'More',
                    items: [
                        { type: 'button', id: 'show', label: 'Save, open or make a show …' },
                        { type: 'button', id: 'output', label: 'Output & network …' }
                    ]
                }
            ]
        };
    }

    static async change(id, value) {
        if (id === 'grid') { await ConsoleLink.Show.setGrid(value); return; }
        if (id === 'valueType' || id === 'colorMix') await ConsoleLink.Show.setSettings({ [id]: value });
    }

    static async press(id) {
        const Show = ConsoleLink.Show;
        const show = FGMShowHandler.getShowFile();
        const text = (label, initial, max, empty = false) => FGMModal.input({
            label, initial,
            verify: (v) => (empty || String(v).trim()) && String(v).trim().length <= max
                ? { valid: true, infoText: '' } : { valid: false, infoText: empty ? `up to ${max} characters` : `1 – ${max} characters` }
        });
        if (id === 'name') {
            const name = await text('Name of the show', show.name, 80);
            if (name !== null) await Show.setName(name);
        } else if (id === 'description') {
            const value = await text('Description', show.description || '', 300, true);
            if (value !== null) await Show.setDescription(value);
        } else if (id === 'show') {
            await FGMShowLoader.open();
        } else if (id === 'output') {
            await FGMNetwork.open('artnet');
        } else if (id === 'addLayout') {
            const name = await text('Name of the layout, e.g. Tablet', '', 40);
            if (name === null) return;
            const made = await Show.addLayout(name, FGMShowHandler.getLayoutName());
            FGMShowHandler.setLayoutName(made);
            return `this screen uses "${made}" now`;
        } else if (id === 'removeLayout') {
            const name = FGMShowHandler.getLayoutName();
            if (!name) return;
            const sure = await FGMModal.choose({
                title: `Delete the layout "${name}" with all its windows?`,
                options: [{ label: 'Keep it', value: false }, { label: 'Delete', value: true, color: GLOBAL_STYLES.INFO.DANGER }]
            });
            if (!sure) return;
            FGMShowHandler.setLayoutName(null);
            await Show.removeLayout(name);
            return `"${name}" is deleted`;
        } else if (id.startsWith('layout:')) {
            FGMShowHandler.setLayoutName(id.slice('layout:'.length) || null);
        }
    }
}

globalThis.FGMShowSettingsPanel = FGMShowSettingsPanel;
