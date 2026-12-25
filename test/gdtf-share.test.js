const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const GdtfShare = require('../server/gdtf-share.js');

/* A small stand-in for gdtf-share.com that answers as its documentation says. */
const list = [
    { rid: 1, fixture: 'Robin Pointe', manufacturer: 'Robe Lighting', revision: 'user', uploader: 'User', rating: '5.0', lastModified: '3', filesize: 10, modes: [{}, {}] },
    { rid: 2, fixture: 'Robin Pointe', manufacturer: 'Robe Lighting', revision: '../../v2: new/', uploader: 'Manuf.', rating: '4.1', lastModified: '2', filesize: 10, modes: [{}] },
    { rid: 3, fixture: 'Other', manufacturer: 'Acme', revision: 'a', uploader: 'User', rating: 1, filesize: 10, modes: [] }
];
const seen = { lists: 0, logins: [] };
const server = http.createServer((req, res) => {
    const send = (status, body, headers = {}) => { res.writeHead(status, headers); res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    const allowed = req.headers.cookie === 'sid=abc';
    if (req.url === '/login.php') {
        let body = '';
        req.on('data', d => { body += d; });
        req.on('end', () => {
            const { user, password } = JSON.parse(body);
            seen.logins.push(user);
            if (password !== 'right') return send(401, { result: false, error: 'No valid user or password provided.' });
            return send(200, { result: true, notice: '' }, { 'Set-Cookie': 'sid=abc; Path=/; HttpOnly' });
        });
    } else if (!allowed) send(401, { result: false, error: 'Unauthorized.' });
    else if (req.url === '/getList.php') { seen.lists++; send(200, { result: true, list }); }
    else if (req.url === '/downloadFile.php?rid=2') send(200, Buffer.from('PK\x03\x04data'));
    else send(404, { result: false, error: 'File does not exist.' });
});

test('login, search and download', async () => {
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gdtf-share-'));
    const share = new GdtfShare(dir, { base: `http://127.0.0.1:${server.address().port}` });
    try {
        await assert.rejects(share.search('robe'), /Log in/);
        await assert.rejects(share.login('me', 'wrong'), /No valid user/);
        assert.equal(share.loggedIn, false);
        await share.login('me', 'right');

        const found = await share.search('pointe ROBE');
        assert.deepEqual([found.count, found.list.map(e => e.rid)], [2, [2, 1]]);
        await share.search('acme');
        assert.equal(seen.lists, 1, 'the list is asked for once');

        const name = await share.download(2);
        assert.equal(path.basename(name), name);
        assert.deepEqual(fs.readdirSync(dir), [name]);
        await assert.rejects(share.download(1), /does not exist/);
        await assert.rejects(share.download(99), /not in the list/);
        assert.equal(JSON.stringify(share).includes('right'), false, 'the password is not kept');

        share._cookie = 'sid=old';
        share._listAt = 0;
        await assert.rejects(share.search('robe'), (e) => e.login === true);
        assert.equal(share.loggedIn, false);
    } finally {
        fs.rmSync(dir, { recursive: true });
        server.close();
    }
});
