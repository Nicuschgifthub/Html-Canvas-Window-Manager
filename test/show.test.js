const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { Bench, assert } = require('./bench.js');
const bench = new Bench();
const ShowStore = require('../server/show-store.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shows-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
const typeFiles = () => fs.readdirSync(path.join(dir, 'fixture-types'));

const store = new ShowStore(dir);
globalThis.FGMShowHandler = store;

test('fixture types are stored once, beside the shows', () => {
    store.newShow('One');
    bench.generic('LED', 'Dim RGB', 1, 3);
    store.save();
    store.saveAs('Two');
    const file = read('two.json');
    const [key] = Object.keys(file.fixtureTypes);
    assert.match(file.fixtureTypes[key].ref, /^[0-9a-f]{20}$/);
    assert.equal(typeFiles().length, 1);

    store.open('one.json');
    assert.equal(PatchManager.getAllFixtures().length, 3);
    assert.equal(PatchManager.getType(key).name, GenericTypes.create('LED').name);

    const sent = JSON.parse(zlib.gunzipSync(store.types.zipped(file.fixtureTypes[key].ref)));
    assert.deepEqual(sent, JSON.parse(JSON.stringify(PatchManager.getType(key))));
    assert.equal(store.types.zipped('../../secret'), null);
});

test('a download has everything inside and works on another console', () => {
    const data = JSON.parse(store.exportJSON());
    assert.ok(Object.values(data.fixtureTypes).every(t => !t.ref && t.modes));
    const other = new ShowStore(path.join(dir, 'other'));
    globalThis.FGMShowHandler = other;
    other.upload(data);
    assert.equal(PatchManager.getAllFixtures().length, 3);
    globalThis.FGMShowHandler = store;
});

test('a show without its types is not opened and nothing is lost', () => {
    store.open('one.json');
    const [name] = typeFiles();
    const away = path.join(dir, 'away');
    fs.renameSync(path.join(dir, 'fixture-types', name), away);
    const fresh = new ShowStore(dir);
    assert.throws(() => fresh.open('two.json'), /missing in .*fixture-types/);
    fs.renameSync(away, path.join(dir, 'fixture-types', name));
    fresh.open('two.json');
    assert.equal(PatchManager.getAllFixtures().length, 3);
});

test('old shows are brought up to date, the old file is kept', () => {
    store.open('one.json');
    const old = JSON.parse(store.exportJSON());
    delete old.version.format;
    old.pages.content = {
        1: [{ className: 'HCWWindow', id: 2001, pageId: 1, x: 0, y: 0, touchzones: {}, contextfield: { className: 'HCWPresetField', label: 'My keys', presets: [{}], renderProps: {}, _tmp: 1, address: { locationId: '1.001' } } }]
    };
    const text = JSON.stringify(old);
    fs.writeFileSync(path.join(dir, 'old.json'), text);
    store.open('old.json');
    assert.deepEqual(store.getShowFile().pages.content[1][0], { className: 'HCWWindow', id: 2001, pageId: 1, x: 0, y: 0, contextfield: { className: 'HCWPresetField', label: 'My keys', address: { locationId: '1.001' } } });
    assert.equal(PatchManager.getAllFixtures().length, 3);
    assert.ok(!fs.existsSync(path.join(dir, '.backup')), 'opening alone changes no file');
    store.save();
    store.save();
    const kept = fs.readdirSync(path.join(dir, '.backup'));
    assert.equal(kept.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, '.backup', kept[0]), 'utf8'), text);
    assert.equal(read('old.json').version.format, ShowDefaults.FORMAT);
});

test('a show of a newer console is refused', () => {
    const show = read('one.json');
    show.version.format = ShowDefaults.FORMAT + 1;
    fs.writeFileSync(path.join(dir, 'newer.json'), JSON.stringify(show));
    assert.throws(() => store.open('newer.json'), /newer version/);
});

test('Save as with a similar name makes a second file', () => {
    const files = [];
    [['Act 1/2', 'Act 12'], ['Club night', 'Club Night!'], ['Шоу Москва', 'Шоу Казань'], ['演出一', '演出二']].forEach(([first, second]) => {
        store.newShow(first);
        const kept = store.info().fileName;
        store.saveAs(second);
        assert.notEqual(store.info().fileName, kept);
        assert.deepEqual([read(kept).name, read(store.info().fileName).name], [first, second]);
        store.saveAs(second);
        files.push(kept, store.info().fileName);
    });
    assert.equal(new Set(files).size, 8);
    assert.equal(ShowStore.slug('x'.repeat(300)).length, 50);
});

test('a full disk changes nothing', () => {
    store.newShow('Friday');
    store.markDirty();
    const before = JSON.stringify([store.info(), fs.readdirSync(dir)]);
    const { writeFileSync } = fs;
    fs.writeFileSync = () => { throw new Error('ENOSPC'); };
    try {
        [() => store.saveAs('Saturday'), () => store.newShow('Sunday'), () => store.save()].forEach(job => assert.throws(job, /ENOSPC/));
    } finally {
        fs.writeFileSync = writeFileSync;
    }
    assert.equal(JSON.stringify([store.info(), fs.readdirSync(dir)]), before);
});
