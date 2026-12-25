/*
 * FGMStageCanvas: draws the stage for the 3D view without a graphics card, with
 * plain shapes from the back to the front. Used when FGMStageGL cannot work on
 * this screen. Beams and their light on the floor are only roughly right and
 * have no gobos.
 */

class FGMStageCanvas {
    /* Beams that hit no floor end after this way (m). */
    static get THROW() { return 14; }

    /* `scene` from FGMStageView, `haze` 0 … 1.5, `floor` = { x1, y1, x2, y2, step }. */
    static draw(ctx, lens, scene, { haze, floor, picked = [] }) {
        ctx.fillStyle = GS.FIELDS.VIEWER_3D.VIEWPORT_BG;
        ctx.fillRect(lens.view.x, lens.view.y, lens.view.w, lens.view.h);
        this._floor(ctx, lens, floor);
        this._bodies(ctx, lens, scene, new Set(picked));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const now = performance.now() / 1000;
        scene.lights.forEach(l => l.beams.forEach(beam => {
            if (beam.level <= 0.004 || (beam.strobeHz && (now * beam.strobeHz) % 1 > 0.5)) return;
            const power = Math.pow(beam.level, 0.6);
            if (FGMStageView.isNarrow(beam) && l.beams.length <= 40) this._beam(ctx, lens, beam, power / Math.sqrt(l.beams.length), l.beams.length > 4 ? 8 : 16, Math.min(1.5, haze));
            this._source(ctx, lens, beam, power);
        }));
        ctx.restore();
    }

    static _floor(ctx, lens, { x1, y1, x2, y2, step }) {
        const C = GS.FIELDS.VIEWER_3D;
        const floor = lens.shape([[x1, y1, 0], [x2, y1, 0], [x2, y2, 0], [x1, y2, 0]]);
        if (floor.length > 2) {
            FGMStageLens.path(ctx, floor);
            ctx.fillStyle = C.FLOOR;
            ctx.fill();
        }
        ctx.strokeStyle = C.GRID;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = x1; x <= x2; x += step) lens.line(ctx, [x, y1, 0], [x, y2, 0]);
        for (let y = y1; y <= y2; y += step) lens.line(ctx, [x1, y, 0], [x2, y, 0]);
        ctx.stroke();
        /* The green edge is where the audience is. */
        ctx.strokeStyle = C.FRONT;
        ctx.lineWidth = 2;
        ctx.beginPath();
        lens.line(ctx, [x1, y1, 0], [x2, y1, 0]);
        ctx.stroke();
    }

    static get FACES() {
        return [
            { corners: [0, 1, 3, 2], out: [0, 0, -1] }, { corners: [4, 5, 7, 6], out: [0, 0, 1] },
            { corners: [0, 1, 5, 4], out: [0, -1, 0] }, { corners: [2, 3, 7, 6], out: [0, 1, 0] },
            { corners: [0, 2, 6, 4], out: [-1, 0, 0] }, { corners: [1, 3, 7, 5], out: [1, 0, 0] }
        ];
    }

    static _facesOf(lens, { place, at, size }, edge) {
        const out = [];
        const corners = Array.from({ length: 8 }, (_, i) => FGMStageView.at(place, [0, 1, 2].map(k => at[k] + (((i >> k) & 1) - 0.5) * size[k])));
        FGMStageCanvas.FACES.forEach(face => {
            const normal = FGMStageView.turn(place.r, face.out);
            const points = face.corners.map(i => corners[i]);
            const middle = [0, 1, 2].map(k => (points[0][k] + points[2][k]) / 2);
            const toEye = middle.map((v, k) => lens.from[k] - v);
            if (normal[0] * toEye[0] + normal[1] * toEye[1] + normal[2] * toEye[2] <= 0) return;
            const shade = Math.round(52 + 26 * normal[2] - 10 * normal[1] + 8 * normal[0]);
            out.push({ points, depth: Math.hypot(...toEye), fill: `rgb(${shade},${shade},${shade + 4})`, edge });
        });
        return out;
    }

    static _bodies(ctx, lens, { lights, things }, picked) {
        const C = GS.FIELDS.VIEWER_3D;
        const faces = lights.flatMap(l => l.boxes.flatMap(box => FGMStageView.piecesOf(box)).flatMap(piece => this._facesOf(lens, piece, l.selected ? C.SELECTED : C.EDGE)));
        things.forEach(t => {
            const edge = picked.has(t.id) ? C.PICKED : C.EDGE;
            /* The bars across a truss are too many for this way of drawing. */
            FGMStageParts.piecesOf(t).filter(p => !p.fine).forEach(piece => faces.push(...this._facesOf(lens, piece, edge)));
        });
        faces.sort((a, b) => b.depth - a.depth).forEach(face => {
            const shape = lens.shape(face.points);
            if (shape.length < 3) return;
            FGMStageLens.path(ctx, shape);
            ctx.fillStyle = face.fill;
            ctx.fill();
            ctx.strokeStyle = face.edge;
            ctx.lineWidth = 1;
            ctx.stroke();
        });
    }

    static _alpha(color, alpha) {
        return color + Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, '0');
    }

    static _beam(ctx, lens, beam, power, samples, haze) {
        const { from, to, side } = beam;
        const other = FGMStageView.otherSide(beam);
        const spread = Math.tan(Math.min(80, beam.angle) * Math.PI / 360);
        const start = [], ends = [], floor = [];
        for (let i = 0; i < samples; i++) {
            const a = i / samples * Math.PI * 2, [c, s] = [Math.cos(a), Math.sin(a)];
            const out = side.map((v, k) => v * c + other[k] * s);
            const begin = from.map((v, k) => v + out[k] * beam.radius);
            const way = to.map((v, k) => v + out[k] * spread);
            const hit = way[2] < -0.001 && begin[2] > 0 ? -begin[2] / way[2] : Infinity;
            const t = Math.min(hit, FGMStageCanvas.THROW);
            const end = begin.map((v, k) => v + way[k] * t);
            if (hit <= FGMStageCanvas.THROW) floor.push(end);
            const seen = lens.clip(lens.see(begin), lens.see(end));
            if (seen) { start.push(lens.flat(seen[0])); ends.push(lens.flat(seen[1])); }
        }
        const A = FGMStageCanvas._alpha;
        if (floor.length > 2) {
            const middle = [0, 1, 2].map(k => floor.reduce((n, p) => n + p[k], 0) / floor.length);
            [[1, 0.22], [0.7, 0.3]].forEach(([part, alpha]) => {
                const pool = lens.shape(floor.map(p => p.map((v, k) => middle[k] + (v - middle[k]) * part)));
                if (pool.length < 3) return;
                FGMStageLens.path(ctx, pool);
                ctx.fillStyle = A(beam.color, alpha * power);
                ctx.fill();
            });
        }
        if (start.length < 2 || !haze) return;
        const outline = FGMStageLens.outline([...start, ...ends]);
        if (outline.length < 3) return;
        const mean = (list, k) => list.reduce((n, p) => n + p[k], 0) / list.length;
        const fade = ctx.createLinearGradient(mean(start, 'x'), mean(start, 'y'), mean(ends, 'x'), mean(ends, 'y'));
        fade.addColorStop(0, A(beam.color, 0.55 * power * haze));
        fade.addColorStop(0.35, A(beam.color, 0.2 * power * haze));
        fade.addColorStop(1, A(beam.color, floor.length ? 0.07 * power * haze : 0));
        FGMStageLens.path(ctx, outline);
        ctx.fillStyle = fade;
        ctx.fill();
    }

    /* The light source itself: a lit surface and the glow around it. */
    static _source(ctx, lens, beam, power) {
        const other = FGMStageView.otherSide(beam);
        const [l, w] = beam.size;
        const surface = lens.shape([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => beam.from.map((v, k) => v + beam.to[k] * 0.005 + beam.side[k] * a * l / 2 + other[k] * b * w / 2)));
        if (surface.length > 2) {
            FGMStageLens.path(ctx, surface);
            ctx.fillStyle = FGMStageCanvas._alpha(beam.color, 0.25 + 0.75 * power);
            ctx.fill();
        }
        const seen = lens.see(beam.from);
        if (seen[2] < FGMStageLens.NEAR) return;
        const p = lens.flat(seen);
        const r = Math.min(200, Math.max(3, (Math.max(l, w) + 0.12) * lens.scaleAt(seen[2])));
        const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        glow.addColorStop(0, FGMStageCanvas._alpha(beam.color, 0.6 * power));
        glow.addColorStop(1, FGMStageCanvas._alpha(beam.color, 0));
        ctx.fillStyle = glow;
        ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }
}

globalThis.FGMStageCanvas = FGMStageCanvas;
