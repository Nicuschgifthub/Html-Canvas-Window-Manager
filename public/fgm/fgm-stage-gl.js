/*
 * FGMStageGL: draws the stage for the 3D view with the graphics card (WebGL 2).
 * First everything solid (lights, stage objects, floor) into textures with its
 * colour, direction and depth. Then every beam as a cone that reads them: it adds
 * light to the haze as far as one can see into it and to the surface it hits,
 * both with the gobo in it. At the end both are put together. FGMStageCanvas is
 * used instead when draw() returns false.
 */

class FGMStageGL {
    static _gl = null;
    static _failed = false;
    static _targets = new Map();
    static _solid = null;
    static _gobos = new Map();
    static _gobosNew = false;

    static get GOBO_SIZE() { return 128; }
    static get GOBO_LAYERS() { return 96; }
    /* Beams that hit no floor end after this way (m). */
    static get THROW() { return 45; }

    /* ---- setup ---- */

    static _start() {
        if (this._gl || this._failed) return this._gl;
        try {
            const canvas = document.createElement('canvas');
            const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
            if (!gl) throw new Error('no WebGL 2');
            canvas.addEventListener('webglcontextlost', (e) => {
                e.preventDefault();
                if (this._gl === gl) this._gl = null;
                HCWRender.queueFrame();
            });
            this._float = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
            this._canvas = canvas;
            this._targets = new Map();
            this._solid = null;
            this._programs = Object.fromEntries(Object.entries(this.SHADERS).map(([key, [vertex, fragment]]) => [key, this._program(gl, vertex, fragment)]));
            this._meshes = { box: this._mesh(gl, this._boxMesh()), tube: this._mesh(gl, this._tubeMesh()), ball: this._mesh(gl, this._ballMesh()) };
            this._cone = this._mesh(gl, this._coneMesh(), 3);
            this._quad = this._mesh(gl, [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, -1, 0], [1, 1, 0], [-1, 1, 0]].flat(), 3);
            this._makeGobos(gl);
            this._makeNoise(gl);
            this._gl = gl;
        } catch (e) {
            console.warn('3D view without graphics card:', e.message);
            this._failed = true;
        }
        return this._gl;
    }

    static _program(gl, vertex, fragment) {
        const program = gl.createProgram();
        [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].forEach(([type, source]) => {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, `#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\nprecision highp sampler2DArray;\nprecision highp sampler3D;\n${source}`);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
            gl.attachShader(program, shader);
        });
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program));
        const uniforms = {};
        for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
            const { name } = gl.getActiveUniform(program, i);
            uniforms[name] = gl.getUniformLocation(program, name);
        }
        return { program, uniforms };
    }

    /* ---- shapes: 1 m large, around their middle, [place, direction, u, v] per corner ---- */

    static _boxMesh() {
        const out = [];
        [[0, 1, 2], [1, 2, 0], [2, 0, 1]].forEach(([n, u, v]) => [1, -1].forEach(way => {
            const corner = (a, b) => { const p = [0, 0, 0], d = [0, 0, 0]; p[n] = way / 2; d[n] = way; p[u] = (a - 0.5) * way; p[v] = b - 0.5; return [...p, ...d, a, b]; };
            [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]].forEach(([a, b]) => out.push(...corner(a, b)));
        }));
        return out;
    }

    static _tubeMesh() {
        const out = [], n = 10, at = (i) => [Math.cos(i / n * 2 * Math.PI), Math.sin(i / n * 2 * Math.PI)];
        for (let i = 0; i < n; i++) {
            const [a, b] = [at(i), at(i + 1)];
            const wall = ([x, y], z) => [x / 2, y / 2, z, x, y, 0, 0.5, 0.5];
            out.push(...wall(a, -0.5), ...wall(b, -0.5), ...wall(b, 0.5), ...wall(a, -0.5), ...wall(b, 0.5), ...wall(a, 0.5));
            [[a, b, 0.5], [b, a, -0.5]].forEach(([p, q, z]) => [[0, 0], p, q].forEach(([x, y]) => out.push(x / 2, y / 2, z, 0, 0, Math.sign(z), 0.5, 0.5)));
        }
        return out;
    }

    static _ballMesh() {
        const out = [], rows = 8, n = 12;
        const at = (r, i) => {
            const [a, b] = [r / rows * Math.PI - Math.PI / 2, i / n * 2 * Math.PI];
            const d = [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)];
            return [...d.map(v => v / 2), ...d, 0.5, 0.5];
        };
        for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) out.push(...at(r, i), ...at(r, i + 1), ...at(r + 1, i + 1), ...at(r, i), ...at(r + 1, i + 1), ...at(r + 1, i));
        return out;
    }

    /* [around x, around y, along]: a closed cone, seen from outside. */
    static _coneMesh() {
        const out = [], n = 16, at = (i, t) => [Math.cos(i / n * 2 * Math.PI) / Math.cos(Math.PI / n), Math.sin(i / n * 2 * Math.PI) / Math.cos(Math.PI / n), t];
        for (let i = 0; i < n; i++) {
            out.push(...at(i, 0), ...at(i + 1, 0), ...at(i + 1, 1), ...at(i, 0), ...at(i + 1, 1), ...at(i, 1));
            out.push(0, 0, 0, ...at(i + 1, 0), ...at(i, 0), 0, 0, 1, ...at(i, 1), ...at(i + 1, 1));
        }
        return out;
    }

    static _mesh(gl, data, floats = 8) {
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        const vao = gl.createVertexArray(), each = gl.createBuffer();
        gl.bindVertexArray(vao);
        (floats === 8 ? [[0, 3, 0], [1, 3, 12], [2, 2, 24]] : [[0, 3, 0]]).forEach(([place, size, offset]) => {
            gl.enableVertexAttribArray(place);
            gl.vertexAttribPointer(place, size, gl.FLOAT, false, floats * 4, offset);
        });
        /* Behind them six groups of four numbers per drawn thing. */
        gl.bindBuffer(gl.ARRAY_BUFFER, each);
        for (let i = 0; i < 6; i++) {
            gl.enableVertexAttribArray(3 + i);
            gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, 96, i * 16);
            gl.vertexAttribDivisor(3 + i, 1);
        }
        gl.bindVertexArray(null);
        return { vao, each, corners: data.length / floats, count: 0 };
    }

    static _fill(gl, mesh, numbers) {
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.each);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(numbers), gl.DYNAMIC_DRAW);
        mesh.count = numbers.length / 24;
    }

    static _show(gl, mesh) {
        if (!mesh.count) return;
        gl.bindVertexArray(mesh.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh.corners, mesh.count);
    }

    /* ---- textures ---- */

    static _texture(gl, kind, filter, wrap = gl.CLAMP_TO_EDGE) {
        const texture = gl.createTexture();
        gl.bindTexture(kind, texture);
        [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap], [gl.TEXTURE_WRAP_R, wrap]]
            .forEach(([what, value]) => gl.texParameteri(kind, what, value));
        return texture;
    }

    /* Haze is not the same everywhere. */
    static _makeNoise(gl) {
        const n = 24, data = new Uint8Array(n ** 3);
        let seed = 7;
        for (let i = 0; i < data.length; i++) { seed = (seed * 16807) % 2147483647; data[i] = seed % 256; }
        this._noise = this._texture(gl, gl.TEXTURE_3D, gl.LINEAR, gl.REPEAT);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, n, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, data);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    }

    static _makeGobos(gl) {
        const n = this.GOBO_SIZE;
        this._goboTexture = this._texture(gl, gl.TEXTURE_2D_ARRAY, gl.LINEAR_MIPMAP_LINEAR);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(n) + 1, gl.RGBA8, n, n, this.GOBO_LAYERS);
        this._gobos = new Map();
        this._stencil = document.createElement('canvas');
        this._stencil.width = this._stencil.height = n;
        this._goboLayer(gl, 'open', (ctx) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, n, n); });
        /* For gobos nobody has a picture of. */
        this._goboLayer(gl, 'blades', (ctx) => {
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, n, n);
            ctx.translate(n / 2, n / 2);
            ctx.fillStyle = '#000';
            for (let i = 0; i < 6; i++) { ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.moveTo(n * 0.09, -n * 0.04); ctx.lineTo(n, -n * 0.3); ctx.lineTo(n, n * 0.05); ctx.fill(); }
        });
    }

    static _goboLayer(gl, key, paint) {
        const layer = this._gobos.size, ctx = this._stencil.getContext('2d', { willReadFrequently: true }), n = this.GOBO_SIZE;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, n, n);
        paint(ctx);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this._goboTexture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, n, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, this._stencil);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        this._gobos.set(key, layer);
        this._gobosNew = true;
        return layer;
    }

    /* The layer with the picture of a gobo, "open" while it is still loading. */
    static _goboOf(gl, gobo) {
        const key = gobo.image || 'blades';
        if (this._gobos.has(key)) return this._gobos.get(key);
        const image = FGMFixtureViewer.image(gobo.image);
        if (!image) return 0;
        if (this._gobos.size >= this.GOBO_LAYERS) this._gobos = new Map([...this._gobos].slice(0, 2));
        const n = this.GOBO_SIZE;
        return this._goboLayer(gl, key, (ctx) => {
            ctx.drawImage(image, 0, 0, n, n);
            /* Black glass on a clear picture, or a white picture on nothing? */
            const { data } = ctx.getImageData(0, 0, n, n);
            let dark = 0, clear = 0;
            for (let y = 8; y < n; y += 8) for (let x = 8; x < n; x += 8) {
                const i = (y * n + x) * 4;
                if (Math.hypot(x - n / 2, y - n / 2) > n * 0.42) continue;
                if (data[i + 3] < 100) clear++; else if (data[i] + data[i + 1] + data[i + 2] < 200) dark++;
            }
            ctx.globalCompositeOperation = 'destination-over';
            ctx.fillStyle = clear > 0 && dark === 0 ? '#000' : '#fff';
            ctx.fillRect(0, 0, n, n);
            ctx.globalCompositeOperation = 'source-over';
        });
    }

    /* What is drawn into for one size of a view: { solid, light }. `fine` = more pixels for smooth edges. */
    static _target(gl, w, h, fine, scale) {
        const key = [w, h, fine, scale].join(' ');
        let t = this._targets.get(key);
        if (t) return t;
        if (this._targets.size > 3) {
            const [oldest, old] = this._targets.entries().next().value;
            old.textures.forEach(x => gl.deleteTexture(x));
            [old.solid, old.light].forEach(x => gl.deleteFramebuffer(x));
            this._targets.delete(oldest);
        }
        const [sw, sh, lw, lh] = [w * fine, h * fine, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
        const image = (inside, format, type, tw, th, filter) => {
            const texture = this._texture(gl, gl.TEXTURE_2D, filter);
            gl.texImage2D(gl.TEXTURE_2D, 0, inside, tw, th, 0, format, type, null);
            return texture;
        };
        const color = image(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, sw, sh, gl.LINEAR), normal = image(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, sw, sh, gl.NEAREST);
        const depth = image(gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, sw, sh, gl.NEAREST);
        const lit = this._float ? image(gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, lw, lh, gl.LINEAR) : image(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, lw, lh, gl.LINEAR);
        const buffer = (list) => {
            const b = gl.createFramebuffer();
            gl.bindFramebuffer(gl.FRAMEBUFFER, b);
            list.forEach(([where, texture]) => gl.framebufferTexture2D(gl.FRAMEBUFFER, where, gl.TEXTURE_2D, texture, 0));
            const colors = list.map(([where]) => where).filter(where => where !== gl.DEPTH_ATTACHMENT);
            gl.drawBuffers(colors);
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error('this graphics card cannot draw into textures');
            return b;
        };
        t = {
            sw, sh, lw, lh, color, normal, depth, lit, textures: [color, normal, depth, lit],
            solid: buffer([[gl.COLOR_ATTACHMENT0, color], [gl.COLOR_ATTACHMENT1, normal], [gl.DEPTH_ATTACHMENT, depth]]), light: buffer([[gl.COLOR_ATTACHMENT0, lit]])
        };
        this._targets.set(key, t);
        return t;
    }

    /* ---- drawing ---- */

    /* `scene` from FGMStageView, `haze` 0 … 1.5, `floor` = { x1, y1, x2, y2, step }, `picked` = ids of stage objects. */
    static draw(ctx, lens, scene, { haze, floor, picked = [] }) {
        const gl = this._start();
        if (!gl) return false;
        const { view } = lens, w = Math.max(1, Math.round(view.w)), h = Math.max(1, Math.round(view.h));
        try {
            const beams = this._beams(gl, scene);
            const fine = w * h > 1.5e6 ? 1 : 2, scale = beams.cones.length > 24 * 120 ? 0.5 : beams.cones.length > 24 * 40 ? 0.7 : 1;
            const t = this._target(gl, w, h, fine, scale);
            if (this._canvas.width !== w || this._canvas.height !== h) [this._canvas.width, this._canvas.height] = [w, h];
            this._drawSolid(gl, t, lens, scene, floor, picked, fine);
            this._drawLight(gl, t, lens, beams, haze);
            this._finish(gl, t, w, h);
        } catch (e) {
            console.warn('3D view without graphics card:', e.message);
            this._failed = true;
            this._gl = null;
            return false;
        }
        if (gl.isContextLost()) return false;
        ctx.drawImage(this._canvas, 0, 0, w, h, view.x, view.y, view.w, view.h);
        return true;
    }

    static _use(gl, name, values) {
        const { program, uniforms } = this._programs[name];
        gl.useProgram(program);
        Object.entries(values).forEach(([key, v]) => {
            const at = uniforms[key];
            if (!at) return;
            if (typeof v === 'number') gl.uniform1f(at, v);
            else if (v.length === 16) gl.uniformMatrix4fv(at, false, v);
            else gl[`uniform${v.length}fv`](at, v);
        });
        return uniforms;
    }

    static _bind(gl, uniforms, textures) {
        Object.entries(textures).forEach(([key, [kind, texture]], i) => {
            gl.activeTexture(gl.TEXTURE0 + i);
            gl.bindTexture(kind, texture);
            gl.uniform1i(uniforms[key], i);
        });
        gl.activeTexture(gl.TEXTURE0);
    }

    static _camera({ right, up, forward, from, focal, view }) {
        const [n, f] = [FGMStageLens.NEAR, FGMStageLens.FAR], [a, b] = [(f + n) / (f - n), -2 * f * n / (f - n)];
        const [sx, sy] = [2 * focal / view.w, 2 * focal / view.h];
        const back = (axis) => -(axis[0] * from[0] + axis[1] * from[1] + axis[2] * from[2]);
        const m = [];
        for (let k = 0; k < 3; k++) m.push(right[k] * sx, up[k] * sy, forward[k] * a, forward[k]);
        m.push(back(right) * sx, back(up) * sy, back(forward) * a + b, back(forward));
        return new Float32Array(m);
    }

    static _rgb(hex) {
        return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    }

    static _drawSolid(gl, t, lens, scene, floor, picked, fine) {
        const C = GS.FIELDS.VIEWER_3D, camera = this._camera(lens);
        this._fillSolid(gl, scene, picked);
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.solid);
        gl.viewport(0, 0, t.sw, t.sh);
        gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.disable(gl.CULL_FACE);
        gl.clearBufferfv(gl.COLOR, 0, [...this._rgb(C.VIEWPORT_BG), 1]);
        gl.clearBufferfv(gl.COLOR, 1, [0.5, 0.5, 0.5, 0]);
        gl.clearBufferfv(gl.DEPTH, 0, [1]);
        this._use(gl, 'solid', { uCamera: camera, uEdge: this._rgb(C.EDGE), uSelected: this._rgb(C.SELECTED), uPicked: this._rgb(C.PICKED), uThick: fine });
        Object.values(this._meshes).forEach(mesh => this._show(gl, mesh));
        /* From below one looks through the floor. */
        if (lens.from[2] > 0) {
            this._use(gl, 'floor', {
                uCamera: camera, uArea: [floor.x1, floor.y1, floor.x2, floor.y2], uStep: floor.step, uThick: fine,
                uFloor: this._rgb(C.FLOOR), uGrid: this._rgb(C.GRID), uFront: this._rgb(C.FRONT), uAround: this._rgb(C.VIEWPORT_BG)
            });
            this._quad.count = 1;
            gl.bindVertexArray(this._quad.vao);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
        }
    }

    /* The boxes, tubes and balls, only when something moved. */
    static _fillSolid(gl, scene, picked) {
        const key = [scene.lights, scene.things, picked.join(' ')];
        if (this._solid && this._solid.every((v, i) => v === key[i])) return;
        const list = { box: [], tube: [], ball: [] };
        const add = (shape, { r, t }, at, size, look, edge, mark) => {
            const middle = [0, 3, 6].map((i, k) => r[i] * at[0] + r[i + 1] * at[1] + r[i + 2] * at[2] + t[k]);
            const out = list[shape];
            for (let k = 0; k < 3; k++) out.push(r[k] * size[k], r[k + 3] * size[k], r[k + 6] * size[k], 0);
            out.push(...middle, 0, look.grey, look.back, edge, mark, 0, 0, 0, 0);
        };
        const body = { grey: 0.2, back: 0.3 };
        scene.lights.forEach(l => l.boxes.forEach(box => FGMStageView.piecesOf(box).forEach(p => add('box', p.place, p.at, p.size, body, 1, l.selected ? 1 : 0))));
        const marked = new Set(picked);
        scene.things.forEach(thing => FGMStageParts.piecesOf(thing).forEach(p => {
            add(p.shape, p.place, p.at, p.size, FGMStageParts.LOOKS[p.look], p.shape === 'box' ? 1 : 0, marked.has(thing.id) ? 2 : 0);
        }));
        Object.entries(list).forEach(([shape, numbers]) => this._fill(gl, this._meshes[shape], numbers));
        this._solid = key;
    }

    /* The numbers for all cones and light sources: { cones, sources }. */
    static _beams(gl, { lights }) {
        const cones = [], sources = [], now = performance.now() / 1000;
        const turned = (gobo) => ((gobo.angle || 0) + (gobo.spin ? (now * gobo.spin) % 360 : 0)) * Math.PI / 180;
        const cone = (from, to, side, { radius, angle, rgb, soft = 0, power, haze = 1, gobos = [] }) => {
            const spread = Math.tan(Math.max(0.5, angle) * Math.PI / 360);
            const [a, b] = gobos;
            cones.push(
                ...from, radius, ...to, spread, ...side, this._reach(from, to, radius, spread), ...rgb.map(v => v * power), Math.max(0.06, Math.min(1, 0.1 + soft)),
                a ? this._goboOf(gl, a) : 0, a ? turned(a) : 0, b ? this._goboOf(gl, b) : 0, b ? turned(b) : 0, haze, a || b ? 1 : 0, 0, 0
            );
        };
        lights.forEach(l => {
            const wide = [];
            l.beams.forEach(beam => {
                if (beam.level <= 0.004 || (beam.strobeHz && (now * beam.strobeHz) % 1 > 0.5)) return;
                const power = Math.pow(beam.level, 0.6), rgb = this._rgb(beam.color), other = FGMStageView.otherSide(beam);
                const [sl, sw] = beam.size;
                sources.push(...beam.from.map((v, k) => v + beam.to[k] * 0.005), power, ...beam.side, sl / 2, ...other, sw / 2, ...rgb, 0, ...beam.to, 0, 0, 0, 0, 0);
                if (!FGMStageView.isNarrow(beam) || l.beams.length > 40) { wide.push({ beam, power, rgb }); return; }
                const look = { ...beam, rgb, power: power / Math.sqrt(l.beams.length) };
                if (!beam.prism) { cone(beam.from, beam.to, beam.side, look); return; }
                const lean = Math.tan(Math.max(4, beam.angle * 0.55) * Math.PI / 180);
                const { facets, linear } = beam.prism, first = turned(beam.prism);
                for (let i = 0; i < facets; i++) {
                    /* All around the middle, or in a row. */
                    const a = first + (linear ? 0 : i / facets * 2 * Math.PI), away = lean * (linear ? (i / (facets - 1) * 2 - 1) * 1.6 : 1);
                    const c = Math.cos(a) * away, s = Math.sin(a) * away;
                    const to = FGMStageEdit._unit(beam.to.map((v, k) => v + beam.side[k] * c + other[k] * s));
                    const side = FGMStageEdit._unit(beam.side.map((v, k) => v - to[k] * FGMStageEdit._dot(beam.side, to)));
                    cone(beam.from, to, side, { ...look, power: look.power / Math.sqrt(facets) });
                }
            });
            /* Pixels, tubes and panels light up what is in front of them all together. */
            if (!wide.length) return;
            const sum = wide.reduce((n, b) => n + b.power, 0), middle = (of) => [0, 1, 2].map(k => wide.reduce((n, b) => n + of(b)[k] * b.power, 0) / sum);
            const way = middle(b => b.beam.to);
            if (Math.hypot(...way) < 0.3) return;
            const to = FGMStageEdit._unit(way), help = Math.abs(to[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
            cone(middle(b => b.beam.from), to, FGMStageEdit._unit(FGMStageEdit._cross(help, to)), { radius: 0.15, angle: 125, rgb: middle(b => b.rgb), soft: 0.9, power: 1.6 * sum / l.beams.length, haze: 0.12 });
        });
        return { cones, sources };
    }

    /* How long a cone has to be: until all of it is under the floor. */
    static _reach(from, to, radius, spread) {
        const flat = Math.sqrt(Math.max(0, 1 - to[2] ** 2)), sinks = -to[2] - spread * flat;
        return from[2] > 0 && sinks > 0.02 ? Math.min(this.THROW, (from[2] + radius * flat) / sinks + 0.1) : this.THROW;
    }

    static _drawLight(gl, t, lens, { cones, sources }, haze) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.light);
        gl.viewport(0, 0, t.lw, t.lh);
        gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
        if (!sources.length) return;
        if (this._gobosNew) {
            gl.bindTexture(gl.TEXTURE_2D_ARRAY, this._goboTexture);
            gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
            this._gobosNew = false;
        }
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        const { from, right, up, forward, view, focal } = lens;
        const camera = {
            uCamera: this._camera(lens), uFrom: from, uRight: right.map(v => v * view.w / 2 / focal), uUp: up.map(v => v * view.h / 2 / focal), uForward: forward,
            uSize: [t.lw, t.lh], uNear: FGMStageLens.NEAR, uFar: FGMStageLens.FAR
        };
        const seen = { uDepth: [gl.TEXTURE_2D, t.depth], uNormal: [gl.TEXTURE_2D, t.normal] };

        if (cones.length) {
            this._fill(gl, this._cone, cones);
            const many = this._cone.count > 120;
            this._bind(gl, this._use(gl, 'beam', { ...camera, uHaze: haze, uSteps: many ? 6 : 10, uGoboSteps: many ? 14 : 28 }), {
                ...seen, uGobos: [gl.TEXTURE_2D_ARRAY, this._goboTexture], uNoise: [gl.TEXTURE_3D, this._noise]
            });
            /* The far side of the cone, so it also works from inside. */
            gl.enable(gl.CULL_FACE);
            gl.cullFace(gl.FRONT);
            this._show(gl, this._cone);
            gl.disable(gl.CULL_FACE);
        }
        this._fill(gl, this._quad, sources);
        [0, 1].forEach(glow => {
            this._bind(gl, this._use(gl, 'source', { ...camera, uGlow: glow }), { uDepth: seen.uDepth });
            this._show(gl, this._quad);
        });
    }

    static _finish(gl, t, w, h) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, w, h);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        this._bind(gl, this._use(gl, 'finish', {}), { uColor: [gl.TEXTURE_2D, t.color], uLight: [gl.TEXTURE_2D, t.lit] });
        gl.bindVertexArray(this._quad.vao);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.bindVertexArray(null);
    }

    /* ---- what runs on the graphics card: [corners, pixels] ---- */

    static get SHADERS() {
        /* How far away (along `uForward`) the solid thing in this pixel is. */
        const seen = `
            uniform vec3 uFrom, uRight, uUp, uForward;
            uniform vec2 uSize;
            uniform float uNear, uFar;
            uniform sampler2D uDepth;
            ivec2 pixel() { return ivec2(gl_FragCoord.xy / uSize * vec2(textureSize(uDepth, 0))); }
            float away(float depth) { return 2.0 * uFar * uNear / ((uFar + uNear) - (depth * 2.0 - 1.0) * (uFar - uNear)); }
            vec3 look() { vec2 at = gl_FragCoord.xy / uSize * 2.0 - 1.0; return uForward + uRight * at.x + uUp * at.y; }`;
        return {
            solid: [`
                layout(location = 0) in vec3 aAt;
                layout(location = 1) in vec3 aOut;
                layout(location = 2) in vec2 aFace;
                layout(location = 3) in vec4 iX;
                layout(location = 4) in vec4 iY;
                layout(location = 5) in vec4 iZ;
                layout(location = 6) in vec4 iMiddle;
                layout(location = 7) in vec4 iLook;
                uniform mat4 uCamera;
                out vec3 vOut;
                out vec2 vFace;
                flat out vec4 vLook;
                void main() {
                    vOut = iX.xyz * aOut.x / dot(iX.xyz, iX.xyz) + iY.xyz * aOut.y / dot(iY.xyz, iY.xyz) + iZ.xyz * aOut.z / dot(iZ.xyz, iZ.xyz);
                    vFace = aFace;
                    vLook = iLook;
                    gl_Position = uCamera * vec4(iMiddle.xyz + iX.xyz * aAt.x + iY.xyz * aAt.y + iZ.xyz * aAt.z, 1.0);
                }`, `
                in vec3 vOut;
                in vec2 vFace;
                flat in vec4 vLook;
                uniform vec3 uEdge, uSelected, uPicked;
                uniform float uThick;
                layout(location = 0) out vec4 oColor;
                layout(location = 1) out vec4 oNormal;
                void main() {
                    vec3 n = normalize(vOut);
                    float mark = vLook.w, edge = vLook.z;
                    vec3 color = vec3(vLook.x) * (1.0 + 0.5 * n.z - 0.19 * n.y + 0.15 * n.x);
                    vec3 strong = mark > 1.5 ? uPicked : uSelected;
                    vec2 rim = min(vFace, 1.0 - vFace) / max(fwidth(vFace), 1e-6);
                    float line = edge * (1.0 - smoothstep(uThick - 0.5, uThick + 0.5, min(rim.x, rim.y)));
                    if (mark > 0.5) color = mix(color, strong, edge > 0.5 ? 0.12 : 0.55);
                    color = mix(color, mark > 0.5 ? strong : uEdge, line);
                    oColor = vec4(color, 1.0);
                    oNormal = vec4(n * 0.5 + 0.5, vLook.y);
                }`],
            floor: [`
                layout(location = 0) in vec3 aAt;
                uniform mat4 uCamera;
                uniform vec4 uArea;
                out vec2 vAt;
                void main() {
                    vAt = (uArea.xy + uArea.zw) * 0.5 + aAt.xy * 200.0;
                    gl_Position = uCamera * vec4(vAt, 0.0, 1.0);
                }`, `
                in vec2 vAt;
                uniform vec4 uArea;
                uniform float uStep, uThick;
                uniform vec3 uFloor, uGrid, uFront, uAround;
                layout(location = 0) out vec4 oColor;
                layout(location = 1) out vec4 oNormal;
                void main() {
                    vec2 px = max(fwidth(vAt), 1e-6);
                    vec2 past = max(uArea.xy - vAt, vAt - uArea.zw);
                    float outside = max(past.x, past.y);
                    float inside = 1.0 - smoothstep(0.0, max(px.x, px.y), outside);
                    vec2 near = abs(fract(vAt / uStep + 0.5) - 0.5) * uStep / px;
                    vec2 far = clamp(uStep / px / 6.0 / uThick, 0.0, 1.0);
                    float line = max((1.0 - smoothstep(uThick * 0.5, uThick * 0.5 + 1.0, near.x)) * far.x, (1.0 - smoothstep(uThick * 0.5, uThick * 0.5 + 1.0, near.y)) * far.y);
                    vec3 color = mix(uAround + (uFloor - uAround) * 0.4 * exp(-max(outside, 0.0) * 0.12), mix(uFloor, uGrid, line), inside);
                    float front = 1.0 - smoothstep(uThick, uThick + 1.0, abs(vAt.y - uArea.y) / px.y);
                    if (vAt.x > uArea.x - px.x && vAt.x < uArea.z + px.x) color = mix(color, uFront * 0.6, front);
                    oColor = vec4(color, 1.0);
                    oNormal = vec4(0.5, 0.5, 1.0, 0.5);
                }`],
            beam: [`
                layout(location = 0) in vec3 aAt;
                layout(location = 3) in vec4 iFrom;
                layout(location = 4) in vec4 iTo;
                layout(location = 5) in vec4 iSide;
                layout(location = 6) in vec4 iColor;
                layout(location = 7) in vec4 iGobo;
                layout(location = 8) in vec4 iMore;
                uniform mat4 uCamera;
                flat out vec4 vFrom, vTo, vSide, vColor, vGobo, vMore;
                void main() {
                    vFrom = iFrom; vTo = iTo; vSide = iSide; vColor = iColor; vGobo = iGobo; vMore = iMore;
                    vec3 other = cross(iTo.xyz, iSide.xyz);
                    float along = aAt.z * iSide.w;
                    float r = (iFrom.w + iTo.w * along) * 1.02 + 0.01;
                    gl_Position = uCamera * vec4(iFrom.xyz + iTo.xyz * along + (iSide.xyz * aAt.x + other * aAt.y) * r, 1.0);
                }`, `${seen}
                flat in vec4 vFrom, vTo, vSide, vColor, vGobo, vMore;
                uniform sampler2D uNormal;
                uniform sampler2DArray uGobos;
                uniform sampler3D uNoise;
                uniform float uHaze, uSteps, uGoboSteps;
                out vec4 oLight;

                vec3 through(vec2 q, float blur) {
                    vec3 light = vec3(1.0);
                    for (int i = 0; i < 2; i++) {
                        float layer = i == 0 ? vGobo.x : vGobo.z, a = i == 0 ? vGobo.y : vGobo.w;
                        if (layer < 0.5) continue;
                        vec2 turned = vec2(q.x * cos(a) + q.y * sin(a), q.y * cos(a) - q.x * sin(a));
                        light *= textureLod(uGobos, vec3(turned * 0.5 + 0.5, layer), blur).rgb;
                    }
                    return light;
                }

                /* The light at a point of the beam, s = along it, with its size there in r. */
                vec3 at(vec3 way, float s, float blur, out float r) {
                    r = vFrom.w + vTo.w * s;
                    vec3 beside = (way - vTo.xyz * s) / r;
                    float u = length(beside);
                    float lit = 1.0 - smoothstep(1.0 - vColor.w, 1.0, u);
                    if (lit <= 0.0) return vec3(0.0);
                    lit *= 1.0 - 0.3 * u * u;
                    if (vMore.y < 0.5) return vec3(lit);
                    return lit * through(vec2(dot(beside, vSide.xyz), dot(beside, cross(vTo.xyz, vSide.xyz))), blur + vColor.w * 5.5 - 0.5);
                }

                void main() {
                    vec3 ray = look(), o = uFrom - vFrom.xyz;
                    float depth = texelFetch(uDepth, pixel(), 0).r, solid = depth < 1.0 ? away(depth) : 1e6;
                    float spread = vTo.w, os = dot(o, vTo.xyz), rs = dot(ray, vTo.xyz), start = vFrom.w + spread * os;
                    vec3 light = vec3(0.0);

                    /* On the surface behind. */
                    if (depth < 1.0) {
                        vec3 way = o + ray * solid;
                        float s = dot(way, vTo.xyz), r;
                        if (s > 0.0) {
                            vec4 surface = texelFetch(uNormal, pixel(), 0);
                            vec3 lit = at(way, s, 0.0, r);
                            float facing = -dot(normalize(surface.xyz * 2.0 - 1.0), normalize(way + vTo.xyz * vFrom.w / spread));
                            light += lit * surface.a * max(0.0, facing) * 1.7 / pow(max(r, 0.12), 1.1);
                        }
                    }

                    /* In the haze, between where this line of sight goes into the cone and out of it. */
                    float a = dot(ray, ray) - rs * rs * (1.0 + spread * spread);
                    float b = dot(o, ray) - os * rs - spread * rs * start;
                    float c = dot(o, o) - os * os - start * start;
                    float root = b * b - a * c;
                    if (uHaze > 0.0 && root > 0.0) {
                        root = sqrt(root);
                        float one = (-b - root) / a, two = (-b + root) / a;
                        float t0 = uNear, t1 = solid;
                        if (a > 0.0) { t0 = max(t0, one); t1 = min(t1, two); }
                        else if (rs > 0.0) t0 = max(t0, one);
                        else t1 = min(t1, two);
                        if (abs(rs) > 1e-6) {
                            float p = -os / rs, q = (vSide.w - os) / rs;
                            t0 = max(t0, min(p, q));
                            t1 = min(t1, max(p, q));
                        } else if (os < 0.0 || os > vSide.w) t1 = -1.0;
                        if (ray.z < 0.0) t1 = min(t1, uFrom.z / -ray.z);
                        else if (uFrom.z < 0.0) t0 = max(t0, uFrom.z / -ray.z);
                        if (t1 > t0) {
                            float steps = vMore.y > 0.5 ? uGoboSteps : uSteps, part = (t1 - t0) / steps;
                            float shake = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
                            vec3 sum = vec3(0.0);
                            for (float i = 0.0; i < steps; i++) {
                                float t = t0 + (i + shake) * part, r;
                                vec3 way = o + ray * t;
                                float s = dot(way, vTo.xyz);
                                vec3 lit = at(way, s, 1.0, r);
                                float thick = 0.65 + 0.7 * texture(uNoise, (uFrom + ray * t) * 0.045).r;
                                sum += lit * thick * exp(-s * 0.05) / pow(max(r, 0.05), 1.65);
                            }
                            light += sum * part * length(ray) * uHaze * vMore.x * 0.17;
                        }
                    }
                    oLight = vec4(light * vColor.rgb, 0.0);
                }`],
            source: [`
                layout(location = 0) in vec3 aAt;
                layout(location = 3) in vec4 iFrom;
                layout(location = 4) in vec4 iSide;
                layout(location = 5) in vec4 iOther;
                layout(location = 6) in vec4 iColor;
                layout(location = 7) in vec4 iTo;
                uniform mat4 uCamera;
                uniform vec3 uFrom, uRight, uUp, uForward;
                uniform float uGlow;
                out vec2 vAt;
                out float vAway;
                flat out vec4 vLight;
                void main() {
                    vAt = aAt.xy;
                    vec3 eye = uFrom - iFrom.xyz;
                    float facing = dot(normalize(eye), iTo.xyz);
                    vec3 p = iFrom.xyz;
                    if (uGlow > 0.5) {
                        float r = max(iSide.w, iOther.w) * 2.0 + 0.14 + 0.25 * pow(max(facing, 0.0), 6.0);
                        p += (normalize(uRight) * aAt.x + normalize(uUp) * aAt.y) * r;
                        vLight = vec4(iColor.rgb * iFrom.w * (0.12 + 0.75 * pow(max(facing, 0.0), 2.0)), 1.0);
                    } else {
                        p += iSide.xyz * aAt.x * iSide.w + iOther.xyz * aAt.y * iOther.w;
                        vLight = vec4(iColor.rgb * (0.25 + 2.2 * iFrom.w), 1.0);
                    }
                    /* A lens can sit a bit inside the box around its head, but never shines out of its back. */
                    vAway = dot(iFrom.xyz - uFrom, uForward) - (facing > 0.0 ? 0.25 : -0.02);
                    gl_Position = uCamera * vec4(p, 1.0);
                }`, `${seen}
                in vec2 vAt;
                in float vAway;
                flat in vec4 vLight;
                uniform float uGlow;
                out vec4 oLight;
                void main() {
                    float depth = texelFetch(uDepth, pixel(), 0).r;
                    if (depth < 1.0 && vAway > away(depth)) discard;
                    float r = dot(vAt, vAt);
                    if (uGlow > 0.5 && r > 1.0) discard;
                    oLight = vec4(vLight.rgb * (uGlow > 0.5 ? (1.0 - r) * (1.0 - r) : 1.0), 0.0);
                }`],
            finish: [`
                layout(location = 0) in vec3 aAt;
                out vec2 vAt;
                void main() { vAt = aAt.xy * 0.5 + 0.5; gl_Position = vec4(aAt.xy, 0.0, 1.0); }`, `
                in vec2 vAt;
                uniform sampler2D uColor, uLight;
                out vec4 oColor;
                void main() {
                    vec3 light = texture(uLight, vAt).rgb;
                    vec3 color = 1.0 - (1.0 - texture(uColor, vAt).rgb) * exp(-light);
                    float shake = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
                    oColor = vec4(color + shake / 255.0, 1.0);
                }`]
        };
    }
}

globalThis.FGMStageGL = FGMStageGL;
