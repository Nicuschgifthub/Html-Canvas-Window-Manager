class ColorMix {
    static get MODES() {
        return [
            { key: 'direct', label: 'Direct (red, green and blue only)' },
            { key: 'white', label: 'Use white, amber … too' },
            { key: 'calibrated', label: 'Same colour on every light (LED data of the GDTF)' }
        ];
    }

    static get ADDITIVE() {
        return {
            r: ['ColorAdd_R', 'ColorRGB_Red'], g: ['ColorAdd_G', 'ColorRGB_Green'], b: ['ColorAdd_B', 'ColorRGB_Blue']
        };
    }

    static get EXTRA() {
        return [
            { attribute: 'ColorAdd_W', rgb: [1, 1, 1] },
            { attribute: 'ColorAdd_WW', rgb: [1, 0.72, 0.42] },
            { attribute: 'ColorAdd_CW', rgb: [0.85, 0.92, 1] },
            { attribute: 'ColorAdd_A', rgb: [1, 0.45, 0] },
            { attribute: 'ColorAdd_RY', rgb: [1, 0.45, 0] },
            { attribute: 'ColorAdd_GY', rgb: [0.65, 1, 0] }
        ];
    }

    static get SHINE() {
        return [
            ...ColorMix.EXTRA,
            { attribute: 'ColorAdd_C', rgb: [0, 1, 1] },
            { attribute: 'ColorAdd_M', rgb: [1, 0, 1] },
            { attribute: 'ColorAdd_Y', rgb: [1, 1, 0] },
            { attribute: 'ColorAdd_GC', rgb: [0, 1, 0.7] },
            { attribute: 'ColorAdd_BC', rgb: [0, 0.6, 1] },
            { attribute: 'ColorAdd_BM', rgb: [0.5, 0, 1] },
            { attribute: 'ColorAdd_RM', rgb: [1, 0, 0.5] },
            { attribute: 'ColorAdd_UV', rgb: [0.3, 0, 1] }
        ];
    }

    static shine(target, level) {
        const parts = [
            ...Object.values(ColorMix.ADDITIVE).map((list, i) => ({ attribute: ColorMix._first(target, list), rgb: [0, 1, 2].map(k => (k === i ? 1 : 0)) })),
            ...ColorMix.SHINE
        ].filter(({ attribute }) => attribute && target.hasAttribute(attribute));
        if (!parts.length) return null;
        const sum = [0, 0, 0], levels = parts.map(({ attribute }) => level(attribute));
        parts.forEach(({ rgb }, n) => rgb.forEach((c, i) => { sum[i] += c * levels[n]; }));
        const mixed = parts.some(({ attribute }) => Object.values(ColorMix.ADDITIVE).flat().includes(attribute));
        const top = mixed ? Math.max(1, ...sum) : Math.max(...sum) / Math.max(...levels) || 1;
        return sum.map(v => v / top);
    }

    static get SUBTRACTIVE() {
        return { r: 'ColorSub_C', g: 'ColorSub_M', b: 'ColorSub_Y' };
    }

    static get WHEELS() { return ['Color1', 'Color2', 'Color3']; }

    static _first(target, attributes) {
        return attributes.find(a => target.hasAttribute(a)) || null;
    }

    static systemOf(target) {
        if (Object.values(ColorMix.ADDITIVE).some(list => ColorMix._first(target, list))) return 'add';
        if (Object.values(ColorMix.SUBTRACTIVE).some(a => target.hasAttribute(a))) return 'sub';
        return ColorMix.WHEELS.some(a => target.hasAttribute(a)) ? 'wheel' : null;
    }

    static hsv(h, s = 1, v = 1) {
        const f = (n) => {
            const k = (n + h * 6) % 6;
            return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
        };
        return { r: f(5), g: f(3), b: f(1) };
    }

    static fromHex(hex) {
        const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
        return m ? { r: parseInt(m[1], 16) / 255, g: parseInt(m[2], 16) / 255, b: parseInt(m[3], 16) / 255 } : null;
    }

    static toHex({ r, g, b }) {
        return `#${[r, g, b].map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')}`;
    }

    static _linear(v) {
        return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }

    static _emitter(target, attribute) {
        const channel = target.getChannelsForAttribute(attribute)[0];
        const fn = channel && channel.functions.find(f => f.attribute === attribute);
        const c = fn && fn.emitter ? ColorMix.fromHex(target.type.emitters?.[fn.emitter]?.hex) : null;
        return c ? [ColorMix._linear(c.r), ColorMix._linear(c.g), ColorMix._linear(c.b)] : null;
    }

    static _det(m) {
        return m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
            - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
            + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    }

    static _solve(columns, wanted) {
        const m = [0, 1, 2].map(row => columns.map(c => c[row]));
        const det = ColorMix._det(m);
        if (Math.abs(det) < 1e-4) return null;
        return columns.map((_, i) => ColorMix._det(m.map((line, row) => line.map((v, col) => (col === i ? wanted[row] : v)))) / det);
    }

    static _mixes = new WeakMap();

    static _primaries(target) {
        const byCell = ColorMix._mixes.get(target.mode) || new Map();
        ColorMix._mixes.set(target.mode, byCell);
        let info = byCell.get(target.cellIndex);
        if (!info) {
            const base = Object.fromEntries(Object.entries(ColorMix.ADDITIVE).map(([k, list]) => [k, ColorMix._first(target, list)]));
            const lights = ['r', 'g', 'b'].map(k => base[k] && ColorMix._emitter(target, base[k]));
            info = {
                base,
                lights: lights.every(Boolean) ? lights : null,
                extra: ColorMix.EXTRA.filter(e => target.hasAttribute(e.attribute))
                    .map(e => ({ ...e, light: ColorMix._emitter(target, e.attribute) || e.rgb })),
                startsOn: ColorMix.SHINE.map(e => e.attribute).filter(a => target.getChannelsForAttribute(a).some(ch => ch.default > 0))
            };
            byCell.set(target.cellIndex, info);
        }
        return info;
    }

    static levels(target, rgb, mode = 'direct') {
        const system = ColorMix.systemOf(target);
        if (system === 'sub') {
            return Object.fromEntries(Object.entries(ColorMix.SUBTRACTIVE).filter(([, a]) => target.hasAttribute(a)).map(([k, a]) => [a, 1 - rgb[k]]));
        }
        if (system === 'wheel') {
            const wheel = ColorMix.nearestWheelSlot(target, rgb);
            return wheel ? { wheel } : {};
        }
        if (system !== 'add') return {};

        const { base, lights, extra, startsOn } = ColorMix._primaries(target);
        const calibrated = mode === 'calibrated' && lights;
        let rest = [rgb.r, rgb.g, rgb.b];
        const bright = Math.max(...rest);
        if (calibrated) rest = rest.map(ColorMix._linear);
        const out = {};

        if (mode !== 'direct') extra.forEach(({ attribute, light, rgb: plain }) => {
            const shine = calibrated ? light : plain;
            const amount = Math.max(0, Math.min(1, ...shine.map((v, i) => (v > 0.02 ? rest[i] / v : Infinity))));
            out[attribute] = amount;
            rest = rest.map((v, i) => Math.max(0, v - amount * shine[i]));
        });
        const solved = calibrated ? ColorMix._solve(lights, rest) : null;
        (solved || rest).forEach((v, i) => {
            const attribute = base['rgb'[i]];
            if (attribute) out[attribute] = Math.max(0, v);
        });

        const top = Math.max(...Object.values(out));
        if (calibrated && top > 0) Object.keys(out).forEach(a => { out[a] = out[a] / top * bright; });
        startsOn.forEach(a => { if (out[a] === undefined) out[a] = 0; });
        return out;
    }

    static nearestWheelSlot(target, rgb) {
        let best = null;
        ColorMix.WHEELS.forEach(attribute => target.getChannelsForAttribute(attribute).forEach(ch => {
            ch.functions.filter(fn => fn.attribute === attribute && fn.wheel).forEach(fn => {
                const wheel = target.type.wheels[fn.wheel];
                fn.sets.forEach(set => {
                    const slot = set.wheelSlotIndex ? wheel?.slots[set.wheelSlotIndex - 1] : null;
                    const c = set.name && slot ? ColorMix.fromHex(slot.hex) : null;
                    if (!c || (set.physicalFrom && set.physicalFrom !== 0)) return;
                    const d = (c.r - rgb.r) ** 2 + (c.g - rgb.g) ** 2 + (c.b - rgb.b) ** 2;
                    if (!best || d < best.d) best = { d, attribute, set: set.name, raw: set.dmxFrom };
                });
            });
        }));
        return best && { attribute: best.attribute, set: best.set, raw: best.raw };
    }

    static colorOf(target, read) {
        const level = (attribute) => {
            const ch = attribute && target.getChannelsForAttribute(attribute)[0];
            if (!ch) return 0;
            const fn = target.pickFunction(ch, attribute, read);
            const raw = read(ch);
            return fn && raw >= fn.dmxFrom && raw <= fn.dmxTo ? FixturePatch.rawToNorm(fn, raw) : 0;
        };
        const system = ColorMix.systemOf(target);
        if (system === 'add') {
            const { base, extra } = ColorMix._primaries(target);
            const sum = [level(base.r), level(base.g), level(base.b)];
            extra.forEach(({ attribute, rgb }) => { const v = level(attribute); rgb.forEach((c, i) => { sum[i] += c * v; }); });
            const top = Math.max(1, ...sum);
            return { r: sum[0] / top, g: sum[1] / top, b: sum[2] / top };
        }
        if (system === 'sub') {
            const S = ColorMix.SUBTRACTIVE;
            const open = (a) => (target.hasAttribute(a) ? 1 - level(a) : 1);
            return { r: open(S.r), g: open(S.g), b: open(S.b) };
        }
        if (system === 'wheel') {
            for (const attribute of ColorMix.WHEELS) {
                for (const ch of target.getChannelsForAttribute(attribute)) {
                    const { fn, set } = target.decodeValue(ch, read(ch), read);
                    const slot = fn && fn.wheel && set && set.wheelSlotIndex ? target.type.wheels[fn.wheel]?.slots[set.wheelSlotIndex - 1] : null;
                    const c = slot && ColorMix.fromHex(slot.hex);
                    if (c) return c;
                }
            }
        }
        return null;
    }
}

globalThis.ColorMix = ColorMix;
if (typeof module !== 'undefined') module.exports = ColorMix;
