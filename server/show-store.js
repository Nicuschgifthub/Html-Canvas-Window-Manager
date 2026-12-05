/*
 * ShowStore: the show file on the console server. Loads, saves, lists, renames
 * and tracks unsaved changes of shows in ./shows.
 */

const fs = require('fs');
const path = require('path');

class ShowStore {
    constructor(dir) {
        this.dir = dir;
        this.show = ShowDefaults.create();
        this.fileName = null;
        this.savedAt = null;
        this.dirty = false;
        this._listeners = [];
        fs.mkdirSync(dir, { recursive: true });
    }

    getShowFile() {
        return this.show;
    }

    startup() {
        const last = this._readLast();
        if (last && fs.existsSync(path.join(this.dir, last))) {
            try {
                this.open(last);
                console.log(`[Show] loaded "${this.show.name}" (${last})`);
                return;
            } catch (e) {
                console.error(`[Show] cannot load ${last}: ${e.message} — starting a new show`);
            }
        }
        this.newShow('My First Show');
        console.log(`[Show] new show "${this.show.name}" (${this.fileName})`);
    }

    _readLast() {
        try { return fs.readFileSync(path.join(this.dir, '.last'), 'utf8').trim() || null; } catch (e) { return null; }
    }

    _writeLast() {
        try { fs.writeFileSync(path.join(this.dir, '.last'), this.fileName || ''); } catch (e) {   }
    }

    _apply(data, fileName) {
        this.show = ShowDefaults.normalise(data);
        this.fileName = fileName;
        this.dirty = false;
        this.savedAt = null;
        PatchManager.loadFromShow(this.show);
        Programmer.loadJSON(this.show.memory.programmer);
        Pools.resetRuntime();
        this._writeLast();
        this._emit('loaded', {});
    }

    newShow(name = 'New Show') {
        const fileName = this._freeFileName(name);
        this._apply(ShowDefaults.create(name), fileName);
        this.save();
        return this.info();
    }

    open(fileName) {
        const file = this._path(fileName);
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        this._apply(data, path.basename(file));
        return this.info();
    }

    upload(data) {
        if (!data || typeof data !== 'object' || !data.pages) throw new Error('Not a show file');
        const name = String(data.name || 'Imported Show');
        this._apply(data, this._freeFileName(name));
        this.save();
        return this.info();
    }

    exportJSON(pretty = false) {
        const out = {
            ...this.show,
            fixtureTypes: PatchManager._types,
            patch: PatchManager.toJSON(),
            memory: { ...this.show.memory, programmer: Programmer.toJSON() }
        };
        return pretty ? JSON.stringify(out, null, 2) : JSON.stringify(out);
    }

    save() {
        if (!this.fileName) this.fileName = this._freeFileName(this.show.name);
        fs.mkdirSync(this.dir, { recursive: true });
        const file = this._path(this.fileName);
        const tmp = `${file}.tmp`;
        fs.writeFileSync(tmp, this.exportJSON(true));
        fs.renameSync(tmp, file);
        this.savedAt = Date.now();
        this._writeLast();
        this._setDirty(false);
        return this.info();
    }

    saveAs(name) {
        const clean = String(name || '').trim();
        if (!clean) throw new Error('Name is empty');
        this.show.name = clean;
        this.fileName = this._freeFileName(clean, true);
        return this.save();
    }

    markDirty() {
        this._setDirty(true);
    }

    _setDirty(dirty) {
        if (this.dirty === dirty) return;
        this.dirty = dirty;
        this._emit('dirty', { dirty });
    }

    list() {
        return fs.readdirSync(this.dir)
            .filter(f => f.toLowerCase().endsWith('.json'))
            .map(f => {
                const stat = fs.statSync(path.join(this.dir, f));
                let name = f.replace(/\.json$/i, '');
                try { name = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')).name || name; } catch (e) {   }
                return { fileName: f, name, modified: stat.mtimeMs, size: stat.size, current: f === this.fileName };
            })
            .sort((a, b) => b.modified - a.modified);
    }

    remove(fileName) {
        const file = this._path(fileName);
        const base = path.basename(file);
        if (base === this.fileName) throw new Error('The open show cannot be deleted — open another show first');
        if (!fs.existsSync(file)) throw new Error(`${base} does not exist`);
        const trash = path.join(this.dir, '.trash');
        fs.mkdirSync(trash, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        fs.renameSync(file, path.join(trash, base.replace(/\.json$/i, `_${stamp}.json`)));
        return this.list();
    }

    info() {
        return { name: this.show.name, fileName: this.fileName, savedAt: this.savedAt, dirty: this.dirty };
    }

    _path(fileName) {
        const base = path.basename(String(fileName || ''));
        if (!base.toLowerCase().endsWith('.json')) throw new Error('Not a .json show file');
        return path.join(this.dir, base);
    }

    static slug(name) {
        return String(name || 'show').trim().toLowerCase()
            .replace(/[^a-z0-9äöüß _-]+/g, '').replace(/\s+/g, '_').replace(/^_+|_+$/g, '') || 'show';
    }

    _freeFileName(name, keepCurrent = false) {
        const base = ShowStore.slug(name);
        let candidate = `${base}.json`;
        for (let n = 2; fs.existsSync(path.join(this.dir, candidate)) && !(keepCurrent && candidate === this.fileName); n++) {
            candidate = `${base}_${n}.json`;
        }
        return candidate;
    }

    on(callback) {
        this._listeners.push(callback);
    }

    _emit(event, data) {
        this._listeners.forEach(cb => {
            try { cb(event, data); } catch (e) { console.error('ShowStore listener error:', e); }
        });
    }
}

module.exports = ShowStore;
