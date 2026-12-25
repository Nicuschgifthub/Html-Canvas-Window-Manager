/*
 * FGMFixtureViewer: provides the live state of each fixture (colour, dimmer,
 * gobo, strobe, position …) from the DMX output for HCWFixtureViewerField and
 * animates it.
 */

class FGMFixtureViewer {
    static _timer = null;
    static _images = new Map();

    static init() {
        const queue = () => this.queueRedraw();
        Programmer.on(queue);
        PatchManager.on(queue);
        if (typeof Sequences !== 'undefined') Sequences.on(queue);
        DMXOutput.on((event) => { if (event === 'frame') queue(); });
        this._timer = setInterval(() => {
            if (this.visibleFields().some(f => f._animating)) HCWRender.updateFrame();
        }, 50);
    }

    static queueRedraw() {
        if (typeof HCWRender !== 'undefined' && this.visibleFields().length) HCWRender.queueFrame();
    }

    static fields() {
        if (typeof HCWDB === 'undefined') return [];
        return HCWDB.getWindows()
            .map(w => ({ w, f: w.getContextField && w.getContextField() }))
            .filter(({ f }) => f instanceof HCWFixtureViewerField);
    }

    static visibleFields() {
        return this.fields().filter(({ w }) => !w.getHiddenStatus()).map(({ f }) => f);
    }

    static fixturesFor(field) {
        const all = PatchManager.getAllFixtures().slice().sort((a, b) => a.fid - b.fid);
        if (field.getViewerOptions().show === 'all') return all;
        const sel = [...new Set(Programmer.getSelectedFixtures().map(f => f.root))];
        return sel.length ? sel : all;
    }

    static image(url) {
        if (!url) return null;
        let img = this._images.get(url);
        if (!img) {
            img = new Image();
            img.onload = () => HCWRender.queueFrame();
            img.src = url;
            this._images.set(url, img);
        }
        return img.complete && img.naturalWidth ? img : null;
    }

    static reader(fixture) {
        const universe = (ch) => fixture.getBreakStart(ch.dmxBreak).universe;
        return (ch) => {
            if (ch.offsets.length && DMXOutput.connected && DMXOutput.shown.has(universe(ch))) {
                return fixture.outputRaw(ch, DMXOutput.readChannel(fixture, ch, DMXOutput.shown).raw);
            }
            return typeof Sequences !== 'undefined' ? Sequences.resolveRaw(fixture, ch) : Programmer.resolveRaw(fixture, ch);
        };
    }

    static isLive(fixture) {
        return DMXOutput.connected && DMXOutput.shown.has(fixture.universe);
    }

    /* For the titles of the views, empty without Blind. */
    static blindLabel() {
        const cue = Programmer.blindCue;
        return !Programmer.blind ? '' : cue ? `BLIND · seq ${cue.slot} cue ${cue.no}` : 'BLIND';
    }

    /* Level of the dimmer channels. The live colour already contains a virtual dimmer. */
    static _level(fixture, read, channels) {
        const live = this.isLive(fixture);
        const used = channels.filter(ch => !(live && ch.virtual));
        if (!used.length) return 1;
        const a = this._attr(fixture, read, 'Dimmer', used);
        return a ? a.norm : 0;
    }

    static _attr(fixture, read, attribute, channels = fixture.getChannelsForAttribute(attribute)) {
        for (const ch of channels) {
            const raw = read(ch);
            const { fn, set } = fixture.decodeValue(ch, raw, read);
            if (fn && fn.attribute === attribute) {
                return { ch, fn, set, raw, norm: FixturePatch.rawToNorm(fn, raw), phys: FixturePatch.rawToPhysical(fn, raw) };
            }
        }
        return null;
    }

    static _channelOf(fixture, read, attribute) {
        const ch = fixture.channels.find(c => c.functions.some(f => f.attribute === attribute))
            || fixture.channels.find(c => c.functions.some(f => f.attribute && f.attribute.startsWith(attribute)));
        if (!ch) return null;
        const raw = read(ch);
        const { fn, set } = fixture.decodeValue(ch, raw, read);
        return fn ? { ch, fn, set, raw, norm: FixturePatch.rawToNorm(fn, raw), phys: FixturePatch.rawToPhysical(fn, raw) } : null;
    }

    static _hexToRgb(hex) {
        const h = String(hex || '').replace('#', '');
        if (h.length < 6) return [1, 1, 1];
        return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
    }

    static _rgbToHex(rgb) {
        return '#' + rgb.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
    }

    static _wheelSlot(fixture, a) {
        if (!a || !a.fn.wheel || !a.set || !a.set.wheelSlotIndex) return null;
        return fixture.type.wheels[a.fn.wheel]?.slots[a.set.wheelSlotIndex - 1] || null;
    }

    static _rgbOf(fixture, read) {
        const has = (attr) => fixture.hasAttribute(attr);
        const A = (attr) => this._attr(fixture, read, attr);

        let rgb = [1, 1, 1];
        if (has('ColorAdd_R') || has('ColorAdd_G') || has('ColorAdd_B')) {
            const n = (attr) => (A(attr)?.norm ?? 0);
            const w = n('ColorAdd_W');
            const amber = n('ColorAdd_A');
            rgb = [n('ColorAdd_R') + w + amber, n('ColorAdd_G') + w + amber * 0.6, n('ColorAdd_B') + w];
            const max = Math.max(...rgb);
            rgb = max > 0 ? rgb.map(v => v / Math.max(1, max)) : [0, 0, 0];
        }
        if (has('ColorSub_C') || has('ColorSub_M') || has('ColorSub_Y')) {
            const n = (attr) => (A(attr)?.norm ?? 0);
            rgb = [rgb[0] * (1 - n('ColorSub_C')), rgb[1] * (1 - n('ColorSub_M')), rgb[2] * (1 - n('ColorSub_Y'))];
        }
        ['Color1', 'Color2', 'Color3'].forEach(attr => {
            const slot = this._wheelSlot(fixture, A(attr));
            if (slot && slot.hex) {
                const f = this._hexToRgb(slot.hex);
                rgb = rgb.map((v, i) => v * f[i]);
            }
        });
        return rgb;
    }

    /* Colour and level of every child, null for fixtures without children. */
    static _childStates(fixture, read) {
        if (!fixture.cells.length) return null;
        const shared = new Set(fixture.sharedChannels);
        const master = this._level(fixture, read, fixture.getChannelsForAttribute('Dimmer').filter(ch => shared.has(ch)));
        const colored = (cell) => cell.attributes.some(a => /^Color(Add|Sub)_|^Color\d$/.test(a));
        let common = null;
        return fixture.cells.map(cell => {
            const rgb = colored(cell) ? this._rgbOf(cell, read) : (common = common || this._rgbOf(fixture, read));
            return {
                index: cell.cellIndex,
                color: this._rgbToHex(rgb),
                level: master * this._level(cell, read, cell.getChannelsForAttribute('Dimmer')),
                selected: Programmer.isSelected(cell.ref)
            };
        });
    }

    /* What comes out of a light: { dimmer, color, shutter, strobeHz, children }. */
    static lightOf(fixture, read) {
        const dimmer = this._level(fixture, read, fixture.getChannelsForAttribute('Dimmer'));
        const rgb = this._rgbOf(fixture, read);

        let shutter = 'open';
        let strobeHz = 0;
        const sh = this._channelOf(fixture, read, 'Shutter1');
        if (sh) {
            if (sh.set && /closed|blackout/i.test(sh.set.name)) shutter = 'closed';
            else if (sh.set && /open/i.test(sh.set.name)) shutter = 'open';
            else if (/Strobe|Pulse|Random/i.test(sh.fn.attribute)) {
                shutter = 'strobe';
                strobeHz = sh.fn.physicalTo !== sh.fn.physicalFrom ? Math.max(0.5, sh.phys) : 2 + sh.norm * 18;
            }
        }
        return { dimmer, color: this._rgbToHex(rgb), shutter, strobeHz, children: this._childStates(fixture, read) };
    }

    /* What shapes the beam: { gobos, prism, soft (0 sharp … 1), iris (1 = open) }. */
    static opticsOf(fixture, read) {
        const A = (attr) => this._attr(fixture, read, attr);

        const gobos = [];
        ['Gobo1', 'Gobo2', 'Gobo3'].forEach(attr => {
            const g = this._channelOf(fixture, read, attr);
            if (!g) return;
            const spin = /Spin|Shake/i.test(g.fn.attribute) ? (g.phys || (g.norm - 0.5) * 120) : 0;
            const slot = spin ? null : this._wheelSlot(fixture, A(attr));
            const rotate = A(`${attr}PosRotate`);
            const pos = A(`${attr}Pos`);
            const image = slot && slot.media ? fixture.type.images[slot.media] : null;
            const isOpen = slot && /open/i.test(slot.name || '') && !image;
            if (isOpen && !spin) return;
            gobos.push({
                name: spin ? `${g.fn.name}` : (slot ? slot.name : g.set?.name || ''),
                image,
                spin: rotate ? (rotate.phys || (rotate.norm - 0.5) * 360) : spin,
                angle: pos ? pos.phys : 0
            });
        });

        let prism = null;
        const pr = this._channelOf(fixture, read, 'Prism1');
        if (pr && !(pr.set && /open|off|out/i.test(pr.set.name)) && pr.norm > 0.02) {
            const name = pr.set?.name || pr.fn.name, turn = A('Prism1PosRotate'), pos = A('Prism1Pos');
            /* "Prism 1 - 6 - facet linear": the first number only counts the prisms. */
            const facets = /(\d+)\W*(?:facet|fold|way|fach)/i.exec(name) || /(\d+)/.exec(name.replace(/prisma?\s*\d+/i, ''));
            prism = {
                name, facets: Math.max(2, Math.min(8, Number(facets?.[1]) || 3)), linear: /linear/i.test(name),
                spin: turn ? turn.phys || (turn.norm - 0.5) * 360 : 0, angle: pos ? pos.phys : 0
            };
        }

        const focus = A('Focus1');
        const frost = A('Frost1');
        /* A focus nobody touched counts as sharp. */
        const soft = Math.max(frost ? frost.norm : 0, focus && focus.raw !== focus.ch.default ? Math.abs(focus.norm - 0.5) * 0.6 : 0);
        const iris = A('Iris');
        const closed = iris ? Math.abs(iris.norm - FixturePatch.rawToNorm(iris.fn, Math.max(iris.fn.dmxFrom, Math.min(iris.fn.dmxTo, iris.ch.default)))) : 0;
        return { gobos, prism, soft, iris: 1 - 0.9 * Math.min(1, closed) };
    }

    static stateOf(fixture) {
        const read = this.reader(fixture);
        const A = (attr) => this._attr(fixture, read, attr);
        const { gobos, prism, soft } = this.opticsOf(fixture, read);
        const zoomA = A('Zoom');
        const zoom = zoomA ? zoomA.norm : 0.5;

        const pan = A('Pan');
        const tilt = A('Tilt');
        const range = (a) => (a ? [a.fn.physicalFrom, a.fn.physicalTo] : null);

        return {
            fixture,
            selected: Programmer.isSelected(fixture.fid) || Programmer.hasSelectedCells(fixture.fid),
            ...this.lightOf(fixture, read),
            childLayout: fixture.cellLayout,
            programmed: Programmer.hasValues(fixture.fid),
            live: DMXOutput.connected && DMXOutput.universes.size > 0,
            gobos,
            prism,
            zoom,
            soft,
            pan: pan ? pan.phys : null,
            tilt: tilt ? tilt.phys : null,
            panRange: range(pan),
            tiltRange: range(tilt),
            chips: this._chips(fixture, read)
        };
    }

    static _chips(fixture, read) {
        const out = [];
        const seen = new Set();
        /* Children repeat the same attributes: one chip for all, "*" when they differ. */
        const inChild = new Set(fixture.cells.flatMap(c => c.channels));
        const childChips = new Map();
        const covered = new Set(fixture.virtualDimmers.filter(d => d.covered).map(d => d.channel));
        fixture.channels.forEach(ch => {
            const { fn, set } = fixture.decodeValue(ch, read(ch), read);
            const attribute = ch.functions[0]?.attribute;
            if (!attribute || seen.has(ch.key) || attribute === 'NoFeature') return;
            seen.add(ch.key);
            const meta = fixture.type.attributes[attribute] || {};
            if (!meta.featureGroup || meta.featureGroup === 'Control') return;
            /* Pixels under a master dimmer are full until somebody dims them. */
            if (covered.has(ch) && read(ch) === ch.default) return;
            const label = typeof FGMFixtureSheet !== 'undefined' ? FGMFixtureSheet.columnLabel(attribute, meta.pretty) : (meta.pretty || attribute);
            let value = fn ? FGMFixtureSheet._format(fixture, fn, read(ch), 'auto') : String(read(ch));
            if (set && set.name) value = set.name;
            else if (fn && fn.attribute !== attribute && fn.attribute !== 'NoFeature') value = `${fn.name} ${value}`;
            if (value === label) return;
            const programmed = Programmer.isChannelProgrammed(fixture.fid, ch.key);
            const same = inChild.has(ch) ? childChips.get(attribute) : null;
            if (same) {
                if (same.value.replace(/\*$/, '') !== value) same.value = `${same.value.replace(/\*$/, '')}*`;
                same.programmed = same.programmed || programmed;
                return;
            }
            const chip = { group: meta.featureGroup || 'Control', label, value, programmed };
            if (inChild.has(ch)) childChips.set(attribute, chip);
            out.push(chip);
        });
        const order = FGMFixtureSheet.GROUP_ORDER;
        return out.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
    }

    static handle(field, intent, data) {
        if (intent === 'card') ConsoleLink.command(`Select toggle ${data.fid}`);
        else if (intent === 'button' && data.key === 'show') {
            const next = field.getViewerOptions().show === 'all' ? 'selection' : 'all';
            field.setViewerOptions({ show: next });
        }
    }
}

globalThis.FGMFixtureViewer = FGMFixtureViewer;
