/*
 * FGMOutputPanel: DMX monitor of one universe (every patched address with
 * fixture, attribute and value) and the entry to the Output & Network window.
 */

class FGMOutputPanel {
    static open() {
        return FGMNetwork.open('artnet');
    }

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
