/*
 * FGMOutputPanel: DMX monitor of one universe (every patched address with
 * fixture, attribute and value), as a panel or a window that stays open.
 */

class FGMOutputPanel {
    static open() {
        return FGMNetwork.open('artnet');
    }

    static monitor(universe) {
        return FGMPanels.open('universe', { universe }, { nested: true });
    }

    static view({ universe = 1 } = {}) {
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
        return {
            title: `Universe ${universe}${rows.length ? '' : ' — nothing patched here'}`,
            headers: ['Addr', 'Fixture', 'Attribute', 'Value', 'Function'],
            rows: rows.map(r => r.cells),
            keys: rows.map(r => r.address),
            addLabel: 'Show another universe'
        };
    }

    static async act({ type, options }) {
        if (type !== 'add') return null;
        const v = await FGMModal.input({ label: 'Which universe?', initial: options.universe || 1, verify: FGMModal.verifyInt(1, 63999) });
        if (v !== null) options.universe = Number(v);
        return null;
    }
}

globalThis.FGMOutputPanel = FGMOutputPanel;
