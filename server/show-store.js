/**
 * ShowStore — the show file, owned by the console server.
 *
 * The shared modules read their part of the show through
 * `FGMShowHandler.getShowFile()` (memory.effects, memory.pools, …), so the
 * server sets FGMShowHandler to this store. Types and patch live in
 * PatchManager while the show runs and are written back on save.
 *
 * Files: ./shows/<name>.json. The show is only written when someone presses
 * Save (or Save as / New / Upload, which create their file). Changes since the
 * last save are marked as unsaved (`dirty`, shown on the remotes). ./shows/.last
 * remembers which show is open, so a server restart comes back with that show
 * as it was last saved.
 */
const fs = require('fs');
const path = require('path');

class ShowStore {
    constructor(dir) {
        this.dir = dir;
        this.show = ShowDefaults.create();
        this.fileName = null;          // e.g. "my_first_show.json"
        this.savedAt = null;
        this.dirty = false;            // changed since the last save
        this._listeners = [];
        fs.mkdirSync(dir, { recursive: true });
    }

    getShowFile() {
        return this.show;
    }

    // ── startup ──────────────────────────────────────────────────────────

    /** Load the show that was current when the server stopped (or start a new one). */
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
        try { fs.writeFileSync(path.join(this.dir, '.last'), this.fileName || ''); } catch (e) { /* not important */ }
    }

    // ── load / new ───────────────────────────────────────────────────────

    /** Replace the running show with `data` (a show file object). */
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

    /** A show file from a remote (dropped / picked in the browser). Saved under a free name. */
    upload(data) {
        if (!data || typeof data !== 'object' || !data.pages) throw new Error('Not a show file');
        const name = String(data.name || 'Imported Show');
        this._apply(data, this._freeFileName(name));
        this.save();
        return this.info();
    }

    // ── save ─────────────────────────────────────────────────────────────

    /** The show as it is right now, as JSON text (types, patch and programmer included). */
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
        fs.renameSync(tmp, file); // never leave a half written show behind
        this.savedAt = Date.now();
        this._writeLast();
        this._setDirty(false);
        return this.info();
    }

    /** Save under a new name (the running show continues as that file). */
    saveAs(name) {
        const clean = String(name || '').trim();
        if (!clean) throw new Error('Name is empty');
        this.show.name = clean;
        this.fileName = this._freeFileName(clean, true);
        return this.save();
    }

    /** Something changed — it is not written until Save is pressed. */
    markDirty() {
        this._setDirty(true);
    }

    _setDirty(dirty) {
        if (this.dirty === dirty) return;
        this.dirty = dirty;
        this._emit('dirty', { dirty });
    }

    // ── files ────────────────────────────────────────────────────────────

    list() {
        return fs.readdirSync(this.dir)
            .filter(f => f.toLowerCase().endsWith('.json'))
            .map(f => {
                const stat = fs.statSync(path.join(this.dir, f));
                let name = f.replace(/\.json$/i, '');
                try { name = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8')).name || name; } catch (e) { /* keep file name */ }
                return { fileName: f, name, modified: stat.mtimeMs, size: stat.size, current: f === this.fileName };
            })
            .sort((a, b) => b.modified - a.modified);
    }

    /**
     * Delete a show file. The running show cannot be deleted (open another one first).
     * The file is moved to ./shows/.trash, so a wrong tap can still be undone by hand.
     */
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

    /**
     * "my_show.json", or "my_show_2.json" … when taken by another show.
     * keepCurrent: the running show's own file counts as free (Save As under the same name).
     */
    _freeFileName(name, keepCurrent = false) {
        const base = ShowStore.slug(name);
        let candidate = `${base}.json`;
        for (let n = 2; fs.existsSync(path.join(this.dir, candidate)) && !(keepCurrent && candidate === this.fileName); n++) {
            candidate = `${base}_${n}.json`;
        }
        return candidate;
    }

    // ── events ───────────────────────────────────────────────────────────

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
