class FGMStageTools {
    static _put(place) {
        const { from } = FGMStageEdit.drag, n = from.size;
        const to = new Map([...from].map(([fid, s], i) => [fid, FGMStageEdit._clean({ ...s, ...place(s, i, n, fid) })]));
        FGMStageEdit._show(to);
        return to;
    }

    static _between(a, b, t) {
        const at = a.map((v, k) => v + (b[k] - v) * t);
        return { x: at[0], y: at[1], z: at[2] };
    }

    static at({ x, y, z }) { return [x, y, z]; }

    static line(a, b) {
        return this._put((s, i, n) => this._between(a, b, n > 1 ? i / (n - 1) : 0.5));
    }

    static endsOf(places) {
        const [a, b] = [this.at(places[0]), this.at(places[places.length - 1])];
        if (Math.hypot(...a.map((v, k) => v - b[k])) > 0.05) return [a, b];
        const half = (places.length - 1) / 4;
        return [[a[0] - half, a[1], a[2]], [a[0] + half, a[1], a[2]]];
    }

    static circle({ middle, radius, start, arc, face }) {
        return this._put((s, i, n) => {
            const a = start + arc * (arc === 360 ? i / n : n > 1 ? i / (n - 1) : 0), turned = a * Math.PI / 180;
            const place = { x: middle[0] + Math.cos(turned) * radius, y: middle[1] + Math.sin(turned) * radius, z: middle[2] };
            const inwards = (face === 'in') === (Math.abs(s.rx) <= 90);
            return face === 'keep' ? place : { ...place, rz: a + (inwards ? -90 : 90) };
        });
    }

    static circleFor(places) {
        const n = places.length, points = places.map(this.at);
        const middle = [0, 1, 2].map(k => Math.round(points.reduce((sum, p) => sum + p[k], 0) / n * 100) / 100);
        const away = points.map(p => Math.hypot(p[0] - middle[0], p[1] - middle[1]));
        const radius = Math.round(Math.max(1, n / 12, away.reduce((a, b) => a + b, 0) / n) * 10) / 10;
        const start = away[0] > 0.05 ? Math.round(Math.atan2(points[0][1] - middle[1], points[0][0] - middle[0]) * 180 / Math.PI) : -90;
        return { middle, radius, start, arc: 360, face: 'keep' };
    }

    static gaps() {
        const points = [...FGMStageEdit.drag.from].map(([fid, s]) => ({ fid, p: this.at(s) }));
        let ends = null, far = 0;
        points.forEach((a, i) => points.slice(i + 1).forEach(b => {
            const d = Math.hypot(...a.p.map((v, k) => v - b.p[k]));
            if (d > far) [far, ends] = [d, [a, b]];
        }));
        if (!ends) return null;
        const way = ends[1].p.map((v, k) => (v - ends[0].p[k]) / far);
        const along = ({ p }) => p.reduce((sum, v, k) => sum + (v - ends[0].p[k]) * way[k], 0);
        const order = points.map(q => ({ fid: q.fid, d: along(q) })).sort((a, b) => a.d - b.d);
        const step = new Map(order.map(({ fid, d }, i) => [fid, i / (order.length - 1) * far - d]));
        return this._put((s, i, n, fid) => { const d = step.get(fid); return { x: s.x + way[0] * d, y: s.y + way[1] * d, z: s.z + way[2] * d }; });
    }

    static mirror(pairs = null) {
        const { from } = FGMStageEdit.drag;
        return this._put((s, i, n, fid) => {
            const model = pairs ? from.get(pairs.get(fid)) : s;
            return model ? { ...model, x: -model.x, ry: -model.ry, rz: -model.rz } : s;
        });
    }

    static onTruss({ from, to, z, h }) {
        return this._put((s, i, n) => ({ ...this._between([...from, z], [...to, z], (i + 0.5) / n), z: Math.abs(s.rx) > 90 ? z + h : z }));
    }

    static trussFor(places) {
        const middle = ['x', 'y', 'z'].map(k => places.reduce((n, s) => n + s[k], 0) / places.length);
        const away = (t) => Math.hypot(t.x - middle[0], t.y - middle[1], t.z - middle[2]);
        return Scenery.list().filter(t => t.kind === 'truss').sort((a, b) => away(a) - away(b))[0] || null;
    }

    static async _ask(question) {
        try { return await question; } finally { FGMShowHandler.setPageCursor(); }
    }

    static metres(value) {
        return `${Math.round(value * 100) / 100} m`;
    }

    static askMetres(label, value, low = 0.01) {
        return this._ask(FGMModal.input({ label, initial: String(Math.round(value * 1000) / 1000), verify: FGMEffectEngine.verifyNumber(low, 200) }))
            .then(v => (v === null ? null : FGMEffectEngine._parse(v)));
    }

    static async askMirror(fids) {
        const half = Math.floor(fids.length / 2), first = fids.slice(0, half), second = fids.slice(-half);
        const pairs = (list) => new Map(list.map((fid, i) => [fid, first[i]]));
        const example = (list) => `${list[0]} like ${first[0]}${half > 1 ? `, ${list[1]} like ${first[1]}${half > 2 ? ' …' : ''}` : ''}`;
        const back = [...second].reverse();
        return this._ask(FGMModal.choose({
            title: 'Mirror left / right, over the middle of the stage',
            options: [
                ...(half ? [{ label: `Second half like the first: ${example(back)}`, value: { pairs: pairs(back) }, color: GS.MENU_BUTTONS.CREATE }] : []),
                ...(half > 1 ? [{ label: `Second half like the first: ${example(second)}`, value: { pairs: pairs(second) }, color: GS.MENU_BUTTONS.CREATE }] : []),
                { label: `Swap sides: all ${fids.length} from left to right and back`, value: { pairs: null } }
            ]
        }));
    }

    static async askKind() {
        return this._ask(FGMModal.choose({
            title: 'Put on the stage',
            options: SceneryCore.KINDS.map(k => ({ label: k.label, value: k.key, color: GS.MENU_BUTTONS.CREATE }))
        }));
    }

    static async editThings(ids) {
        const first = () => Scenery.get(ids[0]);
        if (!first()) return;
        const fields = [
            ['l', 'Length (left / right)'], ['w', 'Depth (front / back)'], ['h', 'Height'],
            ['x', 'Left − / right +'], ['y', 'Front − / back +'], ['z', 'Lower edge over the floor'], ['rz', 'Turned']
        ];
        const unit = (key) => (key === 'rz' ? '°' : ' m');
        const schemaFor = () => {
            const t = first(), items = fields.map(([key, label]) => ({ type: 'value', id: key, label, value: `${t[key]}${unit(key)}` }));
            const title = `${SceneryCore.kindOf(t.kind)?.label || t.kind}${ids.length > 1 ? ` and ${ids.length - 1} more` : ''}`;
            return { items: [{ type: 'folder', id: 'size', title: `Size · ${title}`, items: items.slice(0, 3) }, { type: 'folder', id: 'place', title: 'Place', items: items.slice(3) }] };
        };
        const { window, field } = FGMModal.openSettings({ title: 'Stage object', schema: schemaFor() });
        try {
            while (true) {
                const a = await FGMModal.nextSettingsAction();
                if (a.type === 'close' || !FGMModal.isOpen(window) || !first()) return;
                const known = a.type === 'press' && fields.find(([key]) => key === a.id);
                if (known) {
                    const [key, label] = known, size = ['l', 'w', 'h'].includes(key);
                    const v = await FGMModal.input({ label: `${label} (${unit(key).trim()})`, initial: String(first()[key]), verify: FGMEffectEngine.verifyNumber(size ? 0.05 : -1000, size ? 200 : 1000) });
                    if (v !== null) await Scenery.change(ids.map(id => ({ id, [key]: FGMEffectEngine._parse(v) })));
                }
                if (!first()) return;
                field.schema = schemaFor();
                FGMModal.showOnly(window);
            }
        } finally {
            FGMModal.drop(window);
            FGMShowHandler.setPageCursor();
        }
    }
}

globalThis.FGMStageTools = FGMStageTools;
