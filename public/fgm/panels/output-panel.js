/**
 * Output panel — the DMX monitor of one universe (every patched address with
 * its fixture, attribute and value, as the server outputs it).
 *
 * The output settings themselves (Art-Net, sACN, universes, nodes) live in the
 * Output & Network window: FGMNetwork / HCWNetworkField.
 */
class FGMOutputPanel {

    /** Opens the Output & Network window (kept for older callers). */
    static open() {
        return FGMNetwork.open('artnet');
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
