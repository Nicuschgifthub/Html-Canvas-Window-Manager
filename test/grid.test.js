/* The background grid: drawn once, again only when the size or the grid setting changes. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const pictures = [];
globalThis.document = {
    createElement: () => {
        const picture = { width: 0, height: 0, rects: 0, on: {}, addEventListener(name, f) { this.on[name] = f; } };
        picture.getContext = () => ({ fillRect: () => { picture.rects++; } });
        pictures.push(picture);
        return picture;
    }
};
let copied = 0;
let queued = 0;
globalThis.requestAnimationFrame = () => { queued++; };
globalThis.HCW = {
    canvas: { width: 1000, height: 500 },
    ctx: { drawImage: () => { copied++; } },
    grid: { pointDistanceX: 100, pointDistanceY: 100, crossLineLength: 0.1, lineColor: '#00ff95', snappoints: null }
};
const file = path.join(__dirname, '../public/hcw/hcw-render.js');
const HCWRender = vm.runInThisContext(`${fs.readFileSync(file, 'utf8')}\nHCWRender;`, { filename: file });

/* How many crosses were drawn for this frame. */
const frame = () => {
    const before = pictures[0]?.rects || 0;
    HCWRender.drawGrid();
    return (pictures[0].rects - before) / 4;
};

test('the crosses are drawn once, a frame only copies them', () => {
    assert.deepEqual([frame(), frame(), frame()], [50, 0, 0]);
    assert.deepEqual([copied, pictures.length], [3, 1]);
    assert.deepEqual([HCW.grid.snappoints.length, HCW.grid.snappoints[0], HCW.grid.snappoints.at(-1)], [50, [0, 0], [900, 400]], 'windows snap to them');
});

test('another size, grid or colour draws them again', () => {
    HCW.canvas.width = 2000;
    assert.deepEqual([frame(), frame(), HCW.grid.snappoints.length], [100, 0, 100]);
    HCW.grid.pointDistanceX = HCW.grid.pointDistanceY = 50;
    assert.deepEqual([frame(), frame(), HCW.grid.snappoints.length], [400, 0, 400]);
    HCW.grid.lineColor = '#ffffff';
    assert.deepEqual([frame(), frame()], [400, 0]);
});

test('a picture the browser threw away is drawn again', () => {
    pictures[0].on.contextrestored();
    assert.equal(queued, 1);
    assert.deepEqual([frame(), frame()], [400, 0]);
});

test('a window without a size', () => {
    HCW.canvas.height = 0;
    const before = copied;
    assert.deepEqual([frame(), copied - before, HCW.grid.snappoints.length], [0, 0, 0]);
});
