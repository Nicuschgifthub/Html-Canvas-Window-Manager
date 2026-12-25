/*
 * VirtualDimmer: gives lights that mix their colour but have no dimmer channel
 * (RGB pixels, simple RGB pars) a "Dimmer" channel without a DMX address. The
 * rest of the console uses it like any other dimmer, the output loop scales the
 * colour channels with it.
 */

class VirtualDimmer {
    static get BYTES() { return 2; }
    static get FULL() { return 65535; }

    static isColor(attribute) {
        return /^Color(Add|RGB)_/.test(attribute || '');
    }

    static _isRealDimmer(ch) {
        return ch.offsets.length > 0 && ch.functions.some(fn => fn.attribute === 'Dimmer');
    }

    static _isFileDimmer(ch) {
        return !ch.offsets.length && ch.attribute === 'Dimmer';
    }

    static _place(ch) {
        return ch.instance || ch.geometry;
    }

    static _parents = new WeakMap();

    /* Geometry name → name of the geometry it is mounted on. */
    static parentsOf(type) {
        let parents = VirtualDimmer._parents.get(type);
        if (!parents) {
            parents = new Map();
            const visit = (node) => (node.children || []).forEach(c => {
                if (!parents.has(c.name)) parents.set(c.name, node.name);
                visit(c);
            });
            (type.geometry || []).forEach(visit);
            VirtualDimmer._parents.set(type, parents);
        }
        return parents;
    }

    /*
     * Returns the channels of a mode including the virtual dimmers:
     *   channels  all channels
     *   cells     the cells with their virtual dimmer added
     *   dimmers   [{ channel, colors, covered }], covered = a real dimmer above it
     *             already dims these colours, so it is full until somebody uses it
     *   masters   the channels a grand master has to scale, one per light
     */
    static build(type, mode, cells) {
        const real = mode.channels.filter(ch => !VirtualDimmer._isFileDimmer(ch));
        const fromFile = [...mode.channels, ...(mode.virtualChannels || [])].filter(VirtualDimmer._isFileDimmer);
        const realDimmers = real.filter(VirtualDimmer._isRealDimmer);
        const parents = VirtualDimmer.parentsOf(type);
        const mountedOn = (ch, dimmer) => {
            const wanted = VirtualDimmer._place(dimmer);
            for (let g = VirtualDimmer._place(ch), steps = 0; g && steps < 64; g = parents.get(g), steps++) {
                if (g === wanted) return true;
            }
            return false;
        };

        const keys = new Set(real.map(ch => ch.key));
        const dimmers = [];
        const add = (channels, geometry) => {
            const colors = channels.filter(ch => ch.offsets.length && ch.functions.some(fn => VirtualDimmer.isColor(fn.attribute)));
            if (!colors.length || channels.some(VirtualDimmer._isRealDimmer)) return null;
            const covered = colors.every(ch => realDimmers.some(d => mountedOn(ch, d)));
            const file = fromFile.find(v => colors.some(ch => mountedOn(ch, v)));
            /* Colours that start lit would shine right after patching. */
            const lit = colors.some(ch => ch.default > 0);
            const level = covered ? 1 : file ? file.default / GDTFParser.maxValue(file.bytes) : lit ? 0 : 1;
            let key = geometry ? `${geometry}|Dimmer` : (file ? file.key : 'Virtual|Dimmer');
            while (keys.has(key)) key += '#';
            keys.add(key);
            const channel = VirtualDimmer._channel(key, geometry || VirtualDimmer._place(colors[0]), Math.round(level * VirtualDimmer.FULL));
            dimmers.push({ channel, colors, covered });
            return channel;
        };

        const inCell = new Set(cells.flatMap(c => c.channels));
        const outCells = cells.map(c => {
            const channel = add(c.channels, c.geometry);
            return { ...c, channels: channel ? [channel, ...c.channels] : c.channels };
        });
        const rest = real.filter(ch => !inCell.has(ch));
        if (!rest.some(VirtualDimmer._isRealDimmer)) add(rest, null);

        if (dimmers.length && type.attributes && !type.attributes.Dimmer) {
            type.attributes.Dimmer = {
                name: 'Dimmer', pretty: 'Dim', featureGroup: 'Dimmer', feature: 'Dimmer',
                activationGroup: null, mainAttribute: null, physicalUnit: 'None', color: null
            };
        }

        return {
            channels: [
                ...dimmers.filter(d => !d.covered).map(d => d.channel),
                ...real,
                ...dimmers.filter(d => d.covered).map(d => d.channel)
            ],
            cells: outCells,
            dimmers,
            masters: [
                ...realDimmers.filter(ch => !realDimmers.some(d => VirtualDimmer._place(d) !== VirtualDimmer._place(ch) && mountedOn(ch, d))),
                ...dimmers.filter(d => !d.covered).map(d => d.channel)
            ]
        };
    }

    static _channel(key, geometry, level) {
        return {
            key,
            name: key.replace('|', '_'),
            dmxBreak: 1,
            offsets: [],
            bytes: VirtualDimmer.BYTES,
            virtual: true,
            geometry,
            instance: null,
            attribute: 'Dimmer',
            default: level,
            highlight: VirtualDimmer.FULL,
            initialFunction: 0,
            logicalChannels: [{ attribute: 'Dimmer', snap: 'No', master: 'None', mibFade: 0, dmxChangeTimeLimit: 0 }],
            functions: [{
                index: 0, logicalIndex: 0, name: 'Dimmer', attribute: 'Dimmer', originalAttribute: '', customName: '',
                dmxFrom: 0, dmxTo: VirtualDimmer.FULL, default: level, physicalFrom: 0, physicalTo: 1, realFade: 0,
                wheel: null, emitter: null, filter: null, modeMaster: null, modeFrom: null, modeTo: null, sets: []
            }]
        };
    }

    /*
     * The grand master scales every light once, but no dimmer in `held` (parked).
     * `master` is one level for all dimmers or a function that gives the one of a channel.
     */
    static dim(fixture, values, master, held = null) {
        const read = (ch) => values.get(ch.key) ?? ch.default;
        fixture.masterDimmers.forEach(ch => {
            const level = typeof master === 'function' ? master(ch) : master;
            if (level >= 1 || (held && held[ch.key])) return;
            const raw = read(ch);
            const { fn } = fixture.decodeValue(ch, raw, read);
            if (fn && fn.attribute === 'Dimmer') values.set(ch.key, FixturePatch.normToRaw(fn, FixturePatch.rawToNorm(fn, raw) * level));
            else if (level <= 0) values.set(ch.key, ch.functions.find(f => f.attribute === 'Dimmer').dmxFrom);
        });
    }

    /*
     * Last step before the output: the grand master, then the virtual dimmers scale
     * their colours. `values` is a Map channelKey → raw.
     */
    static apply(fixture, values, master = 1, held = null) {
        const read = (ch) => values.get(ch.key) ?? ch.default;
        VirtualDimmer.dim(fixture, values, master, held);

        fixture.virtualDimmers.forEach(({ channel, colors }) => {
            const level = read(channel) / VirtualDimmer.FULL;
            if (level >= 1) return;
            colors.forEach(ch => {
                const raw = read(ch);
                const { fn } = fixture.decodeValue(ch, raw, read);
                if (fn && VirtualDimmer.isColor(fn.attribute)) values.set(ch.key, FixturePatch.normToRaw(fn, FixturePatch.rawToNorm(fn, raw) * level));
            });
        });
    }
}

globalThis.VirtualDimmer = VirtualDimmer;
if (typeof module !== 'undefined') module.exports = VirtualDimmer;
