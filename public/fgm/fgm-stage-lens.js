/*
 * FGMStageLens: the camera of a 3D view for one picture. Turns places on the
 * stage (metres) into what the camera sees ([right, up, depth]) and that into
 * points on the screen. Cuts off what lies behind the camera.
 */

class FGMStageLens {
    /* Nothing nearer than this (m) is drawn. */
    static get NEAR() { return 0.1; }
    static get FAR() { return 600; }

    /* `eye` = { yaw, pitch, distance, x, y, z }: looks at x / y / z. `view` = { x, y, w, h } on the screen. */
    constructor(eye, view) {
        Object.assign(this, FGMStageLens.axes(eye));
        this.view = view;
        this.focal = FGMStageLens.focalOf(view);
        this.from = [eye.x, eye.y, eye.z].map((v, k) => v - this.forward[k] * eye.distance);
        this.cx = view.x + view.w / 2;
        this.cy = view.y + view.h / 2;
    }

    static focalOf(view) { return view.h * 1.2; }

    static axes({ yaw, pitch }) {
        const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
        return { forward: [sy * cp, cy * cp, -sp], right: [cy, -sy, 0], up: [sy * sp, cy * sp, cp] };
    }

    see([x, y, z]) {
        const { right, up, forward, from } = this;
        const [a, b, c] = [x - from[0], y - from[1], z - from[2]];
        return [a * right[0] + b * right[1] + c * right[2], a * up[0] + b * up[1] + c * up[2], a * forward[0] + b * forward[1] + c * forward[2]];
    }

    flat(p) {
        return { x: this.cx + p[0] * this.focal / p[2], y: this.cy - p[1] * this.focal / p[2] };
    }

    /* Pixels per metre in this depth. */
    scaleAt(depth) {
        return this.focal / Math.max(FGMStageLens.NEAR, depth);
    }

    /* A line from a to b (as seen) as far as it lies in front of the camera, null when it is behind. */
    clip(a, b) {
        const near = FGMStageLens.NEAR;
        if (a[2] < near && b[2] < near) return null;
        const cut = (p, q) => {
            if (p[2] >= near) return p;
            const t = (near - p[2]) / (q[2] - p[2]);
            return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, near];
        };
        return [cut(a, b), cut(b, a)];
    }

    /* Points on the screen of a flat shape. */
    shape(points) {
        const near = FGMStageLens.NEAR;
        const seen = points.map(p => this.see(p));
        const out = [];
        seen.forEach((p, i) => {
            const q = seen[(i + 1) % seen.length];
            if (p[2] >= near) out.push(p);
            if ((p[2] >= near) !== (q[2] >= near)) {
                const t = (near - p[2]) / (q[2] - p[2]);
                out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, near]);
            }
        });
        return out.map(p => this.flat(p));
    }

    /* Adds a line between two places to the path of `ctx`. */
    line(ctx, a, b) {
        const seen = this.clip(this.see(a), this.see(b));
        if (!seen) return;
        const [p, q] = seen.map(v => this.flat(v));
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
    }

    static path(ctx, points) {
        ctx.beginPath();
        points.forEach((p, i) => { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
        ctx.closePath();
    }

    /* The smallest outline around points on the screen. */
    static outline(points) {
        const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
        const half = (list) => {
            const out = [];
            list.forEach(p => {
                while (out.length > 1) {
                    const [a, b] = [out[out.length - 2], out[out.length - 1]];
                    if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0) break;
                    out.pop();
                }
                out.push(p);
            });
            out.pop();
            return out;
        };
        return [...half(sorted), ...half(sorted.reverse())];
    }
}

globalThis.FGMStageLens = FGMStageLens;
