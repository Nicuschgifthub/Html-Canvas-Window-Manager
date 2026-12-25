/*
 * MVRParser: reads a stage plan (.mvr, "My Virtual Rig", DIN SPEC 15801) that
 * drawing programs and other consoles export. It is a zip with
 * GeneralSceneDescription.xml and the GDTF files of its lights. Only the lights
 * are used: number, name, type, mode, addresses and place. Trusses and groups
 * count for the place of what hangs in them.
 *
 * In the file a place is {u}{v}{w}{o}: the turned x, y and z axis and the
 * position in millimetres, inside the thing it belongs to. z is up.
 */

class MVRParser {
    static get SCENE_FILE() { return 'GeneralSceneDescription.xml'; }

    /* { provider, lights, gdtf(name) → ArrayBuffer or null }, see parse. */
    static async loadFromFile(file) {
        if (typeof JSZip === 'undefined') throw new Error('JSZip is not loaded');
        const zip = await JSZip.loadAsync(file instanceof ArrayBuffer || ArrayBuffer.isView(file) ? file : await file.arrayBuffer()).catch(() => { throw new Error('This is not an MVR file'); });
        const plain = (name) => MVRParser._decode(String(name).split('/').pop()).toLowerCase();
        const entries = new Map(Object.values(zip.files).filter(f => !f.dir).map(f => [plain(f.name), f]));
        const scene = entries.get(MVRParser.SCENE_FILE.toLowerCase());
        if (!scene) throw new Error(`The file has no ${MVRParser.SCENE_FILE}`);
        const gdtf = (spec) => {
            const entry = entries.get(plain(spec)) || entries.get(`${plain(spec)}.gdtf`);
            return entry ? entry.async('arraybuffer') : null;
        };
        return { ...MVRParser.parse(await scene.async('text')), gdtf };
    }

    static _decode(name) {
        try { return decodeURIComponent(name); } catch (e) { return name; }
    }

    /*
     * { provider, lights: [{ fid, name, copy, spec, modeName, addresses: [{ universe,
     * address }], stage, invertPan, invertTilt }] }. `fid` is null without a number,
     * `copy` = it does the same as another light (multipatch).
     */
    static parse(xml) {
        const root = GDTFXml.child(GDTFXml.parse(xml), 'GeneralSceneDescription');
        const scene = GDTFXml.child(root, 'Scene');
        if (!scene) throw new Error('The stage plan is empty');
        const lights = [];
        GDTFXml.childrenOf(GDTFXml.child(scene, 'Layers'), 'Layer').forEach(layer => MVRParser._walk(layer, MVRParser._place(layer, null), lights));
        return { provider: [root.attr.provider, root.attr.providerVersion].filter(Boolean).join(' '), lights };
    }

    static _walk(node, place, lights) {
        GDTFXml.childrenOf(GDTFXml.child(node, 'ChildList')).forEach(child => {
            const at = MVRParser._place(child, place);
            if (child.tag === 'Fixture') lights.push(MVRParser._light(child, at));
            MVRParser._walk(child, at, lights);
        });
    }

    static _text(node, tag) {
        return (GDTFXml.child(node, tag)?.text || '').trim();
    }

    static _light(node, place) {
        const text = (tag) => MVRParser._text(node, tag);
        const yes = (tag) => /^(true|1|yes)$/i.test(text(tag));
        const number = [text('FixtureIDNumeric'), text('FixtureID')].map(t => (/^\d+$/.test(t) ? Number(t) : 0)).find(n => n > 0 && n < 100000);
        const copy = !!node.attr.multipatch && !/^[0-]*$/.test(node.attr.multipatch);
        return {
            fid: copy ? null : number || null,
            copy,
            name: (node.attr.name || '').trim(),
            spec: text('GDTFSpec'),
            modeName: text('GDTFMode'),
            addresses: MVRParser._addresses(node),
            stage: MVRParser._stage(place),
            invertPan: yes('DMXInvertPan'),
            invertTilt: yes('DMXInvertTilt')
        };
    }

    /* In the order of their "break" numbers. Some programs count these from 0, others from 1. */
    static _addresses(node) {
        return GDTFXml.childrenOf(GDTFXml.child(node, 'Addresses'), 'Address')
            .map(a => ({ order: Number(a.attr.break) || 0, at: MVRParser.address(a.text) }))
            .sort((a, b) => a.order - b.order).map(a => a.at).filter(Boolean);
    }

    /* "2.45" or counted through from 1: 557 → { universe: 2, address: 45 }, null when it is not patched. */
    static address(text) {
        const m = /^\s*(\d+)(?:\s*[./]\s*(\d+))?\s*$/.exec(String(text ?? ''));
        if (!m) return null;
        const n = Number(m[1]);
        const at = m[2] === undefined ? { universe: Math.floor((n - 1) / 512) + 1, address: (n - 1) % 512 + 1 } : { universe: n, address: Number(m[2]) };
        return n >= 1 && at.address >= 1 && at.address <= 512 ? at : null;
    }

    /* { r: 3 x 3 in rows, t: millimetres } on the stage. */
    static _place(node, parent) {
        const rows = (MVRParser._text(node, 'Matrix').match(/\{[^}]*\}/g) || []).map(row => row.slice(1, -1).split(',').map(Number));
        const good = rows.length === 4 && rows.every(row => row.length >= 3 && row.every(Number.isFinite));
        const [u, v, w, o] = good ? rows : [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]];
        const own = { r: [u[0], v[0], w[0], u[1], v[1], w[1], u[2], v[2], w[2]], t: o.slice(0, 3) };
        if (!parent) return own;
        const { r, t } = parent;
        const turn = (x, y, z) => [0, 3, 6].map(i => r[i] * x + r[i + 1] * y + r[i + 2] * z);
        const axes = [0, 1, 2].map(c => turn(own.r[c], own.r[c + 3], own.r[c + 6]));
        return { r: [0, 1, 2].flatMap(i => axes.map(a => a[i])), t: turn(...own.t).map((n, i) => n + t[i]) };
    }

    /* Metres and degrees: turned around x first, then y, then z, as the patch has it. */
    static _stage({ r, t }) {
        const size = [0, 1, 2].map(c => Math.hypot(r[c], r[c + 3], r[c + 6]) || 1);
        const m = r.map((n, i) => n / size[i % 3]);
        const round = (n, digits) => Math.round(n * 10 ** digits) / 10 ** digits + 0;
        const angle = (n) => round(n * 180 / Math.PI, 2);
        const flat = Math.abs(m[6]) < 0.99999;
        const ry = Math.asin(Math.max(-1, Math.min(1, -m[6])));
        const rx = flat ? Math.atan2(m[7], m[8]) : Math.atan2(-m[6] * m[1], m[4]);
        const rz = flat ? Math.atan2(m[3], m[0]) : 0;
        return { x: round(t[0] / 1000, 3), y: round(t[1] / 1000, 3), z: round(t[2] / 1000, 3), rx: angle(rx), ry: angle(ry), rz: angle(rz) };
    }
}

globalThis.MVRParser = MVRParser;
if (typeof module !== 'undefined') module.exports = MVRParser;
