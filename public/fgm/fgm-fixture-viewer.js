/**
 * FGMFixtureViewer — what every fixture is doing right now, for HCWFixtureViewerField.
 *
 * Values come from the live DMX the console server sends back (DMXOutput, ~10 Hz)
 * so effects, sequences, programmer and highlight are all included. Inverted
 * Pan / Tilt are mirrored back to the logical value. Without a DMX frame (not
 * connected yet / universe not output) it falls back to programmer → sequences →
 * default (Sequences.resolveRaw).
 *
 * stateOf(fixture) → {
 *   fixture, selected, programmed, live,
 *   dimmer 0..1, color '#rrggbb', shutter 'open' | 'closed' | 'strobe', strobeHz,
 *   gobos [{ name, image, spin, angle }], prism { name, facets } | null,
 *   zoom 0..1 (beam size), soft 0..1 (focus / frost), pan °, tilt °, panRange, tiltRange,
 *   chips [{ group, label, value, programmed }]
 * }
 */
class FGMFixtureViewer {
    static _queued = false;
    static _timer = null;
    static _images = new Map();     // data url → Image

    static init() {
        const queue = () => this.queueRedraw();
        Programmer.on(queue);
        PatchManager.on(queue);
        if (typeof Sequences !== 'undefined') Sequences.on(queue);
        DMXOutput.on((event) => { if (event === 'frame') queue(); });
        // strobes and spinning gobos move without new data: animate while a visible viewer shows one
        this._timer = setInterval(() => {
            if (this.visibleFields().some(f => f._animating)) HCWRender.updateFrame();
        }, 50);
    }

    static queueRedraw() {
        if (this._queued) return;
        this._queued = true;
        Promise.resolve().then(() => {
            this._queued = false;
            if (typeof HCWRender !== 'undefined' && this.visibleFields().length) HCWRender.updateFrame();
        });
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

    /** Fixtures a viewer shows: the selection (in order) or every fixture. */
    static fixturesFor(field) {
        const all = PatchManager.getAllFixtures().slice().sort((a, b) => a.fid - b.fid);
        if (field.getViewerOptions().show === 'all') return all;
        const sel = Programmer.getSelectedFixtures();
        return sel.length ? sel : all;
    }

    static image(url) {
        if (!url) return null;
        let img = this._images.get(url);
        if (!img) {
            img = new Image();
            img.onload = () => this.queueRedraw();
            img.src = url;
            this._images.set(url, img);
        }
        return img.complete && img.naturalWidth ? img : null;
    }

    // ── values ───────────────────────────────────────────────────────────

    /** (channel) → raw as the fixture receives it right now (logical, i.e. un-inverted). */
    static reader(fixture) {
        const universe = (ch) => fixture.getBreakStart(ch.dmxBreak).universe;
        return (ch) => {
            if (DMXOutput.connected && DMXOutput.universes.has(universe(ch))) {
                // outputRaw mirrors an inverted Pan / Tilt — mirroring again gives the logical value
                return fixture.outputRaw(ch, DMXOutput.readChannel(fixture, ch).raw);
            }
            return typeof Sequences !== 'undefined' ? Sequences.resolveRaw(fixture, ch) : Programmer.resolveRaw(fixture, ch);
        };
    }

    /** The channel function an attribute is in right now: { ch, fn, set, raw, norm, phys } or null. */
    static _attr(fixture, read, attribute) {
        for (const ch of fixture.getChannelsForAttribute(attribute)) {
            const raw = read(ch);
            const { fn, set } = fixture.decodeValue(ch, raw, read);
            if (fn && fn.attribute === attribute) {
                return { ch, fn, set, raw, norm: FixturePatch.rawToNorm(fn, raw), phys: FixturePatch.rawToPhysical(fn, raw) };
            }
        }
        return null;
    }

    /**
     * What the channel carrying an attribute does right now, whatever its function is.
     * Matched by prefix: a shutter channel may only have "Shutter1Strobe" (with an
     * "Open" range inside it), a gobo channel "Gobo1" + "Gobo1WheelSpin" …
     */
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

    static stateOf(fixture) {
        const read = this.reader(fixture);
        const has = (attr) => fixture.hasAttribute(attr);
        const A = (attr) => this._attr(fixture, read, attr);

        // intensity
        const dim = A('Dimmer');
        const dimmer = has('Dimmer') ? (dim ? dim.norm : 0) : 1;

        // colour: additive mix, subtractive mix, then colour wheels as filters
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

        // shutter / strobe
        let shutter = 'open';
        let strobeHz = 0;
        const sh = this._channelOf(fixture, read, 'Shutter1');
        if (sh) {
            // named ranges win (a strobe function often starts with "Shutter Open" / "Closed")
            if (sh.set && /closed|blackout/i.test(sh.set.name)) shutter = 'closed';
            else if (sh.set && /open/i.test(sh.set.name)) shutter = 'open';
            else if (/Strobe|Pulse|Random/i.test(sh.fn.attribute)) {
                shutter = 'strobe';
                strobeHz = sh.fn.physicalTo !== sh.fn.physicalFrom ? Math.max(0.5, sh.phys) : 2 + sh.norm * 18;
            }
        }

        // gobos (index or spin)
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
                spin: rotate ? (rotate.phys || (rotate.norm - 0.5) * 360) : spin,   // degrees / s
                angle: pos ? pos.phys : 0
            });
        });

        // prism
        let prism = null;
        const pr = this._channelOf(fixture, read, 'Prism1');
        if (pr && !(pr.set && /open|off|out/i.test(pr.set.name)) && pr.norm > 0.02) {
            const facets = Number((/(\d+)/.exec(pr.set?.name || pr.fn.name) || [])[1]) || 3;
            prism = { name: pr.set?.name || pr.fn.name, facets: Math.max(2, Math.min(8, facets)) };
        }

        // beam size and softness
        const zoomA = A('Zoom');
        const zoom = zoomA ? zoomA.norm : 0.5;
        const focus = A('Focus1');
        const frost = A('Frost1');
        const soft = Math.max(frost ? frost.norm : 0, focus ? Math.abs(focus.norm - 0.5) * 0.6 : 0);

        // position
        const pan = A('Pan');
        const tilt = A('Tilt');
        const range = (a) => (a ? [a.fn.physicalFrom, a.fn.physicalTo] : null);

        return {
            fixture,
            selected: Programmer.isSelected(fixture.fid),
            programmed: Programmer.hasValues(fixture.fid),
            live: DMXOutput.connected && DMXOutput.universes.size > 0,
            dimmer,
            color: this._rgbToHex(rgb),
            shutter,
            strobeHz,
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

    /** One chip per attribute column of the fixture sheet: { group, label, value, programmed } */
    static _chips(fixture, read) {
        const out = [];
        const seen = new Set();
        fixture.channels.forEach(ch => {
            const { fn, set } = fixture.decodeValue(ch, read(ch), read);
            const attribute = ch.functions[0]?.attribute;
            if (!attribute || seen.has(ch.key) || attribute === 'NoFeature') return;
            seen.add(ch.key);
            const meta = fixture.type.attributes[attribute] || {};
            // macros / reset / speed channels say nothing about what the light does
            if (!meta.featureGroup || meta.featureGroup === 'Control') return;
            const label = typeof FGMFixtureSheet !== 'undefined' ? FGMFixtureSheet.columnLabel(attribute, meta.pretty) : (meta.pretty || attribute);
            let value = fn ? FGMFixtureSheet._format(fixture, fn, read(ch), 'auto') : String(read(ch));
            if (set && set.name) value = set.name;
            else if (fn && fn.attribute !== attribute && fn.attribute !== 'NoFeature') value = `${fn.name} ${value}`;
            if (value === label) return;
            out.push({
                group: meta.featureGroup || 'Control',
                label,
                value,
                programmed: Programmer.isChannelProgrammed(fixture.fid, ch.key)
            });
        });
        const order = FGMFixtureSheet.GROUP_ORDER;
        return out.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
    }

    // ── touches ──────────────────────────────────────────────────────────

    static handle(field, intent, data) {
        if (intent === 'card') ConsoleLink.command(`Select toggle ${data.fid}`);
        else if (intent === 'button' && data.key === 'show') {
            const next = field.getViewerOptions().show === 'all' ? 'selection' : 'all';
            field.setViewerOptions({ show: next });
        }
    }
}

globalThis.FGMFixtureViewer = FGMFixtureViewer;
