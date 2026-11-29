/**
 * Output panel — console server status, Art-Net settings and a DMX monitor per
 * universe. The monitor shows what the server really outputs (incl. effects).
 */
class FGMOutputPanel {

    static async open() {
        const schema = this._buildSchema();
        let { window, field } = FGMModal.openSettings({ title: 'Output', schema });

        // live values while the menu is open (status + frames, max ~4 updates/s)
        let last = 0;
        const unsubscribe = DMXOutput.on(() => {
            const now = performance.now();
            if (now - last < 250) return;
            last = now;
            this._refresh(field);
        });
        this._refresh(field);

        try {
            while (true) {
                const action = await FGMModal.nextSettingsAction();
                if (action.type === 'close') { FGMModal.close(window); return; }

                if (action.type === 'change' && action.id === 'enabled') {
                    await DMXOutput.updateSettings({ enabled: !!action.value });
                } else if (action.type === 'press') {
                    const edit = this._editors()[action.id];
                    if (edit) {
                        await edit();
                    } else if (action.item && action.item.universe != null) {
                        HCWDB.removeWindowByWindowId(window.getId());
                        await this.monitor(action.item.universe);
                        // reopen with the same schema so folder states are kept
                        ({ window, field } = FGMModal.openSettings({ title: 'Output', schema }));
                    }
                    FGMModal.showOnly(window);
                }
                this._refresh(field);
            }
        } finally {
            unsubscribe();
        }
    }

    static _buildSchema() {
        return {
            title: 'Output',
            items: [
                {
                    type: 'folder', id: 'server_folder', title: 'Console Server', collapsed: false, items: [
                        { type: 'info', id: 'server_state', label: 'Status', value: '…' },
                        { type: 'info', id: 'server_remotes', label: 'Remotes', value: '–' },
                        { type: 'info', id: 'server_fx', label: 'Effects running', value: '–' },
                        { type: 'info', id: 'server_frame', label: 'Frame time', value: '–' }
                    ]
                },
                {
                    type: 'folder', id: 'artnet_folder', title: 'Art-Net', collapsed: false, items: [
                        { type: 'toggle', id: 'enabled', label: 'Output enabled', value: false },
                        { type: 'value', id: 'ip', label: 'Target IP', value: '' },
                        { type: 'value', id: 'port', label: 'Port', value: '' },
                        { type: 'value', id: 'universeStart', label: 'Universe 1 = Art-Net', value: '' },
                        { type: 'value', id: 'rate', label: 'Rate', value: '' }
                    ]
                },
                {
                    type: 'folder', id: 'stats_folder', title: 'Statistics', collapsed: false, items: [
                        { type: 'info', id: 'stat_packets', label: 'Packets sent', value: '0' },
                        { type: 'info', id: 'stat_errors', label: 'Errors', value: '0' },
                        { type: 'info', id: 'stat_last_error', label: 'Last error', value: '–' },
                        { type: 'info', id: 'stat_source_port', label: 'Source port', value: '–' }
                    ]
                },
                { type: 'folder', id: 'monitor_folder', title: 'DMX Monitor', collapsed: false, items: [] }
            ]
        };
    }

    /** Copy the current engine state into the settings field. */
    static _refresh(field) {
        const s = DMXOutput.getSettings();
        const st = DMXOutput.status;
        const ok = GLOBAL_STYLES.INFO.GOOD;
        const bad = GLOBAL_STYLES.INFO.ERROR;
        const dim = GS.PALETTE.TEXT_SECONDARY;

        const connected = DMXOutput.connected;
        field.updateItem('server_state', connected
            ? { value: 'connected', color: ok }
            : { value: 'not connected — is node index.js running?', color: bad });
        field.updateItem('server_remotes', { value: connected && st ? String(st.remotes) : '–' });
        field.updateItem('server_fx', { value: connected && st ? String(st.effectsRunning) : '–' });
        field.updateItem('server_frame', { value: connected && st ? `${st.frameMs} ms` : '–' });

        field.updateItem('enabled', { value: !!s.enabled });
        field.updateItem('ip', { value: s.ip });
        field.updateItem('port', { value: String(s.port) });
        field.updateItem('universeStart', { value: String(s.universeStart) });
        field.updateItem('rate', { value: `${s.rate} Hz` });

        const stats = DMXOutput.stats;
        const srcPort = st && st.artnet && st.artnet.sourcePort;
        field.updateItem('stat_packets', { value: String(stats.packets) });
        field.updateItem('stat_errors', { value: String(stats.errors), color: stats.errors ? bad : null });
        field.updateItem('stat_last_error', { value: stats.lastError || '–', color: stats.lastError ? bad : dim });
        field.updateItem('stat_source_port', srcPort
            ? { value: srcPort === 6454 ? '6454' : `⚠ ${srcPort} (expected 6454)`, color: srcPort === 6454 ? null : bad }
            : { value: '–', color: dim });

        const monitor = field.findItem('monitor_folder');
        if (monitor) {
            const universes = [...DMXOutput.universes.keys()].sort((a, b) => a - b);
            monitor.items = universes.length
                ? universes.map(u => ({
                    type: 'button', id: `monitor_${u}`, universe: u,
                    label: `Universe ${u}`,
                    hint: `${DMXOutput.getUniverse(u).filter(v => v > 0).length} channels > 0`
                }))
                : [{ type: 'info', id: 'monitor_none', label: 'No universe output yet', value: '', color: dim }];
        }
        field.updateFrame();
    }

    /** Keyboard editors for the value rows, keyed by item id. */
    static _editors() {
        const s = DMXOutput.getSettings();
        return {
            ip: async () => {
                const v = await FGMModal.input({
                    label: 'Art-Net target IP (255.255.255.255 = broadcast)', initial: s.ip,
                    verify: (val) => /^(\d{1,3}\.){3}\d{1,3}$/.test(String(val).trim()) && String(val).trim().split('.').every(n => Number(n) <= 255)
                        ? { valid: true, infoText: '' } : { valid: false, infoText: 'IPv4 address' }
                });
                if (v !== null) await DMXOutput.updateSettings({ ip: String(v).trim() });
            },
            port: async () => {
                const v = await FGMModal.input({ label: 'UDP port', initial: s.port, verify: FGMModal.verifyInt(1, 65535) });
                if (v !== null) await DMXOutput.updateSettings({ port: Number(v) });
            },
            universeStart: async () => {
                const v = await FGMModal.input({ label: 'Art-Net port-address of universe 1', initial: s.universeStart, verify: FGMModal.verifyInt(0, 32767) });
                if (v !== null) await DMXOutput.updateSettings({ universeStart: Number(v) });
            },
            rate: async () => {
                const v = await FGMModal.input({ label: 'Frames per second', initial: s.rate, verify: FGMModal.verifyInt(1, 44) });
                if (v !== null) await DMXOutput.updateSettings({ rate: Number(v) });
            }
        };
    }

    /** Every patched address of a universe with its fixture, attribute and value. */
    static async monitor(universe) {
        while (true) {
            const data = DMXOutput.getUniverse(universe);
            const rows = [];

            PatchManager.getAllFixtures().forEach(f => {
                f.channels.forEach(ch => {
                    const addrs = f.getChannelAddresses(ch);
                    if (!addrs.length || addrs[0].universe !== universe) return;
                    const { raw } = DMXOutput.readChannel(f, ch);
                    const { fn, set } = f.decodeValue(ch, raw, (c) => Programmer.resolveRaw(f, c));
                    rows.push({
                        address: addrs[0].address,
                        cells: [
                            addrs.map(a => a.address).join(','),
                            `${f.fid} ${f.name}`,
                            f.type.attributes[ch.attribute]?.pretty || ch.attribute,
                            addrs.map(a => data[a.address - 1]).join(' / '),
                            fn ? `${fn.name}${set ? ' · ' + set.name : ''}` : ''
                        ]
                    });
                });
            });
            rows.sort((a, b) => a.address - b.address);

            const { window } = FGMModal.openTable({
                title: `Universe ${universe} — tap a row to refresh`,
                headers: ['Addr', 'Fixture', 'Attribute', 'Value', 'Function'],
                rows: rows.map(r => r.cells)
            });

            const action = await FGMModal.nextTableAction();
            if (action.type === 'close') { HCWDB.removeWindowByWindowId(window.getId()); return; }
        }
    }
}

globalThis.FGMOutputPanel = FGMOutputPanel;
