/*
 * GdtfShare: looks for fixture types on gdtf-share.com and downloads them into
 * ./gdtf. Every user needs an own account there. The password is only passed on
 * for the login, the console keeps nothing but the session, and only in memory.
 */

const fs = require('fs');
const path = require('path');
const express = require('express');

class GdtfShare {
    static get BASE() { return 'https://gdtf-share.com/apis/public'; }
    /* The share asks for not more than one list every two hours. */
    static get LIST_MS() { return 2 * 3600 * 1000; }
    static get TIMEOUT_MS() { return 60 * 1000; }
    static get MAX_RESULTS() { return 100; }

    constructor(dir, { base = GdtfShare.BASE } = {}) {
        this.dir = dir;
        this.base = base;
        this._cookie = null;
        this._list = null;
        this._listAt = 0;
    }

    get loggedIn() {
        return !!this._cookie;
    }

    async _request(url, options = {}) {
        let res;
        try {
            res = await fetch(`${this.base}/${url}`, {
                ...options,
                headers: { ...(options.headers || {}), ...(this._cookie ? { Cookie: this._cookie } : {}) },
                signal: AbortSignal.timeout(GdtfShare.TIMEOUT_MS)
            });
        } catch (e) {
            throw new Error(e.name === 'TimeoutError' ? 'The GDTF share does not answer' : 'No connection to the GDTF share');
        }
        if (res.status === 401) { this._cookie = null; this._list = null; }
        return res;
    }

    static async _error(res, fallback) {
        const body = await res.json().catch(() => null);
        const error = new Error((body && body.error) || `${fallback} (${res.status})`);
        error.login = res.status === 401;
        return error;
    }

    async login(user, password) {
        if (!user || !password) throw new Error('User and password are needed');
        this._cookie = null;
        const res = await this._request('login.php', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: String(user), password: String(password) })
        });
        if (!res.ok) throw await GdtfShare._error(res, 'Login failed');
        const body = await res.json().catch(() => ({}));
        if (body.result === false) throw new Error(body.error || 'Login failed');
        const cookies = res.headers.getSetCookie().map(c => c.split(';')[0]).filter(Boolean);
        if (!cookies.length) throw new Error('The GDTF share did not open a session');
        this._cookie = cookies.join('; ');
        return true;
    }

    logout() {
        this._cookie = null;
        this._list = null;
    }

    async _all() {
        if (this._list && Date.now() - this._listAt < GdtfShare.LIST_MS) return this._list;
        const res = await this._request('getList.php');
        if (!res.ok) throw await GdtfShare._error(res, 'No list');
        const body = await res.json().catch(() => null);
        if (!body || !Array.isArray(body.list)) throw new Error('The GDTF share sent no list');
        this._list = body.list;
        this._listAt = Date.now();
        return this._list;
    }

    /* Entries with all words of the text in name or manufacturer, files of the manufacturer first, then the best rated. */
    async search(text) {
        if (!this.loggedIn) throw Object.assign(new Error('Log in first'), { login: true });
        const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
        const hits = (await this._all()).filter(e => {
            const name = `${e.manufacturer} ${e.fixture}`.toLowerCase();
            return words.every(w => name.includes(w));
        });
        const official = (e) => (String(e.uploader).startsWith('Manuf') ? 1 : 0);
        hits.sort((a, b) => official(b) - official(a) || Number(b.rating || 0) - Number(a.rating || 0) || Number(b.lastModified || 0) - Number(a.lastModified || 0));
        return {
            count: hits.length,
            list: hits.slice(0, GdtfShare.MAX_RESULTS).map(e => ({
                rid: Number(e.rid), fixture: String(e.fixture || ''), manufacturer: String(e.manufacturer || ''), revision: String(e.revision || ''),
                official: !!official(e), rating: Number(e.rating) || 0, size: Number(e.filesize) || 0, modes: Array.isArray(e.modes) ? e.modes.length : 0
            }))
        };
    }

    static fileNameFor(entry) {
        const clean = (s) => String(s || '').replace(/[^\p{L}\p{N} ._+()-]+/gu, ' ').replace(/^[. ]+|[. ]+$/g, '').replace(/\s+/g, '_').slice(0, 60);
        return [entry.manufacturer, entry.fixture, entry.revision].map(clean).filter(Boolean).join('@') + '.gdtf';
    }

    /* Saves one revision into ./gdtf, returns its file name. */
    async download(rid) {
        if (!this.loggedIn) throw Object.assign(new Error('Log in first'), { login: true });
        const entry = (await this._all()).find(e => Number(e.rid) === Number(rid));
        if (!entry) throw new Error('This fixture is not in the list');
        const fileName = GdtfShare.fileNameFor(entry);
        const res = await this._request(`downloadFile.php?rid=${Number(rid)}`);
        if (!res.ok) throw await GdtfShare._error(res, 'Download failed');
        const data = Buffer.from(await res.arrayBuffer());
        if (data[0] !== 0x50 || data[1] !== 0x4b) throw new Error('This is not a GDTF file');
        fs.mkdirSync(this.dir, { recursive: true });
        const file = path.join(this.dir, fileName);
        fs.writeFileSync(`${file}.tmp`, data);
        fs.renameSync(`${file}.tmp`, file);
        return fileName;
    }

    router() {
        const router = express.Router();
        const answer = (work) => async (req, res) => {
            try {
                res.json({ ok: true, ...(await work(req)) });
            } catch (e) {
                res.status(e.login ? 401 : 400).json({ ok: false, error: e.message, login: !!e.login });
            }
        };
        router.get('/status', answer(async () => ({ loggedIn: this.loggedIn })));
        router.post('/login', answer(async (req) => { await this.login(req.body.user, req.body.password); return {}; }));
        router.post('/logout', answer(async () => { this.logout(); return {}; }));
        router.post('/search', answer((req) => this.search(req.body.text)));
        router.post('/download', answer(async (req) => ({ fileName: await this.download(req.body.rid) })));
        return router;
    }
}

module.exports = GdtfShare;
