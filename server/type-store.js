/*
 * TypeStore: the fixture types of all shows, each stored once under its hash in
 * shows/fixture-types. A show file and the screens only get the hashes, the
 * screens load a type over HTTP and keep it in the browser cache.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

class TypeStore {
    constructor(dir) {
        this.dir = path.join(dir, 'fixture-types');
        this._hashes = new WeakMap();
        this._current = new Map();
        this._zipped = new Map();
    }

    hashOf(type) {
        let hash = this._hashes.get(type);
        if (!hash) {
            hash = crypto.createHash('sha256').update(JSON.stringify(type)).digest('hex').slice(0, 20);
            this._hashes.set(type, hash);
        }
        return hash;
    }

    /* { key: hash } of these types, which are the ones that can be asked for from now on. */
    refs(types) {
        const out = {};
        this._current = new Map();
        Object.entries(types).forEach(([key, type]) => {
            out[key] = this.hashOf(type);
            this._current.set(out[key], type);
        });
        [...this._zipped.keys()].forEach(hash => { if (!this._current.has(hash)) this._zipped.delete(hash); });
        return out;
    }

    /* The type as compressed JSON, null when nobody knows the hash. */
    zipped(hash) {
        if (!/^[0-9a-f]{20}$/.test(hash)) return null;
        let data = this._zipped.get(hash);
        if (data) return data;
        const type = this._current.get(hash);
        if (type) data = zlib.gzipSync(JSON.stringify(type), { level: 5 });
        else {
            const file = this._file(hash);
            if (!fs.existsSync(file)) return null;
            data = fs.readFileSync(file);
        }
        if (type) this._zipped.set(hash, data);
        return data;
    }

    _file(hash) {
        return path.join(this.dir, `${hash}.json.gz`);
    }

    /* Writes the types that are not there yet, returns { key: { ref } } for the show file. */
    save(types) {
        const refs = this.refs(types);
        fs.mkdirSync(this.dir, { recursive: true });
        Object.values(refs).forEach(hash => {
            const file = this._file(hash);
            if (fs.existsSync(file)) return;
            fs.writeFileSync(`${file}.tmp`, this.zipped(hash));
            fs.renameSync(`${file}.tmp`, file);
        });
        return Object.fromEntries(Object.entries(refs).map(([key, hash]) => [key, { ref: hash }]));
    }

    /* Puts the types into a show that was read from a file. Shows with the types inside stay as they are. */
    resolve(fixtureTypes) {
        return Object.fromEntries(Object.entries(fixtureTypes || {}).map(([key, entry]) => {
            if (!entry || !entry.ref) return [key, entry];
            const data = this.zipped(String(entry.ref));
            if (!data) throw new Error(`The fixture type "${key}" is missing in ${path.basename(path.dirname(this.dir))}/fixture-types`);
            const type = JSON.parse(zlib.gunzipSync(data));
            this._hashes.set(type, String(entry.ref));
            return [key, type];
        }));
    }
}

module.exports = TypeStore;
