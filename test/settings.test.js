/* The settings field: every row can be read and tapped at any size, a dialog is as high as its content. */
const test = require('node:test');
const assert = require('node:assert');
require('../public/global-types.js');
require('../public/global-styles.js');
require('../public/fields/hcw-baseField.js');
require('../public/fields/hcw-settingsField.js');

/* A canvas that only knows how wide its text is and remembers what was written. */
let written = [];
const ctx = new Proxy({ font: '', textAlign: 'left' }, {
    get: (o, k) => {
        if (k in o) return o[k];
        const width = (text) => String(text).length * parseFloat(/(\d+)px/.exec(o.font)[1]) * 0.55;
        if (k === 'measureText') return (text) => ({ width: width(text) });
        if (k === 'fillText') return (text, x, y) => written.push({ text: String(text), y, from: x - (o.textAlign === 'center' ? width(text) / 2 : o.textAlign === 'right' ? width(text) : 0), width: width(text) });
        return () => { };
    }
});
globalThis.HCW = { ctx };
globalThis.HCWRender = { updateFrame() { } };
globalThis.HCWWindow = { _recalc() { } };

const schema = () => ({
    items: [
        {
            type: 'folder', id: 'midi', title: 'MIDI on this console', items: [
                { type: 'toggle', id: 'midi', label: 'MIDI controllers', value: true },
                { type: 'info', id: 'none', label: 'At the console', value: 'no controller found' },
                { type: 'info', id: 'hint', label: 'Only a text without a value', value: '' }]
        },
        {
            type: 'folder', id: 'look', title: 'Look', items: [
                { type: 'radio', id: 'mix', label: 'Colour mixing', value: 'direct', options: [{ label: 'Only RGB', value: 'direct' }, { label: '+ White, Amber …', value: 'white' }, { label: 'Same on all lights', value: 'calibrated' }] },
                { type: 'value', id: 'port', label: 'UDP port', value: '8000' },
                { type: 'button', id: 'val', label: '101 Bar 1', hint: Array(8).fill('Dimmer 80 %').join(' · ') }]
        },
        { type: 'folder', id: 'empty', title: 'Nothing', items: [] },
        { type: 'folder', id: 'danger', title: 'Delete', collapsed: true, items: [{ type: 'button', id: 'delete', label: 'Delete it', color: GS.STATUS.ERROR }] }
    ]
});

const make = (sx = 976, sy = 700) => {
    const field = new HCWSettingsField('Test').setSchema(schema());
    field.sent = [];
    field.onAction((type, d) => field.sent.push([type, d.id, d.value]));
    field.draw = () => { written = []; field.render({ x: 50, y: 40, sx, sy, x2: 50 + sx, y2: 40 + sy }); return field; };
    field.target = (type, id, value) => field.renderProps.hitTargets.find(t => t.targetType === type && t.item.id === id && (value === undefined || t.optValue === value));
    field.at = (type, t) => field._interaction({ type, mouseX: t.x + t.w / 2, mouseY: t.y + t.h / 2 });
    field.tap = (...what) => { const t = field.draw().target(...what); assert.ok(t, `nothing to tap: ${what}`); field.at('mousedown', t); field.at('mouseup', t); return field.draw(); };
    return field.draw();
};
const { CHANGE, PRESS } = GLOBAL_TYPES.ACTIONS.SETTINGS_UPDATES;

test('a tap on a row changes it or opens it', () => {
    const f = make();
    f.tap('toggle', 'midi').tap('radioOption', 'mix', 'white').tap('textInput', 'port').tap('button', 'val');
    assert.deepEqual(f.sent, [[CHANGE, 'midi', false], [CHANGE, 'mix', 'white'], [PRESS, 'port', undefined], [PRESS, 'val', undefined]]);
    assert.equal(f.getValue('mix'), 'white');
});

test('a tap on the section folds it, also when new values arrive while the finger is down', () => {
    const f = make();
    assert.equal(f.target('button', 'delete'), undefined);
    f.tap('folderToggle', 'danger').tap('button', 'delete');
    assert.deepEqual(f.sent, [[PRESS, 'delete', undefined]]);

    const t = f.target('folderToggle', 'look');
    f.at('mousedown', t);
    f.schema = schema();
    f.at('mouseup', t);
    f.draw();
    assert.equal(f.target('textInput', 'port'), undefined);
});

test('a drag scrolls and presses nothing, a finger that is taken away neither', () => {
    const f = make(400, 160);
    const t = f.target('toggle', 'midi');
    f.at('mousedown', t);
    f.at('mousemove', { ...t, y: t.y - 60 });
    assert.equal(f.scrollOffset, 60);
    f.at('mouseup', { ...t, y: t.y - 60 });
    f.draw();
    f.at('mousedown', f.renderProps.hitTargets[0]);
    f.cancelPress();
    assert.deepEqual(f.sent, []);
    assert.equal(f.draw().getValue('midi'), true);
});

test('at any size the text stays inside and nothing under the title can be tapped', () => {
    for (const sx of [276, 376, 476, 676, 976, 1600]) {
        const f = make(sx, 300);
        for (let y = 0; y <= f._maxScrollOffset; y += 25) {
            f.scrollOffset = y;
            f.draw();
            written.forEach(w => assert.ok(w.from >= 50 && w.from + w.width <= 50 + sx, `${sx} wide: "${w.text}" leaves the window`));
            f.renderProps.hitTargets.forEach(t => assert.ok(t.y >= 68 && t.y + t.h <= 340 && t.x >= 50 && t.x + t.w <= 50 + sx, `${sx} wide: ${t.item.id} outside`));
        }
        ['direct', 'white', 'calibrated'].forEach(v => {
            f.scrollOffset = 0;
            while (!f.draw().target('radioOption', 'mix', v) && f.scrollOffset < f._maxScrollOffset) f._scrollTo(f.scrollOffset + 20);
            assert.ok(f.target('radioOption', 'mix', v), `${sx} wide: no ${v}`);
        });
    }
});

test('a dialog is as high as its content, up to its limit', () => {
    const f = make().setMaxWindowHeight(600);
    const win = { sx: 1000, sy: 600, touchzone: 12 };
    f.fitWindow(win);
    f.draw();
    assert.equal(win.sy, f.totalContentHeight + 28 + 24);
    const open = win.sy;
    f.tap('folderToggle', 'look').fitWindow(win);
    assert.ok(win.sy < open);
    f.setMaxWindowHeight(150).fitWindow(win);
    assert.equal(win.sy, 150);
});

test('only the look is saved, not the content', () => {
    const saved = JSON.parse(JSON.stringify(make()));
    ['schema', 'scrollOffset', 'renderProps'].forEach(k => assert.ok(!(k in saved)));
    assert.deepEqual(Object.keys(saved).filter(k => k.startsWith('_')), []);
});
