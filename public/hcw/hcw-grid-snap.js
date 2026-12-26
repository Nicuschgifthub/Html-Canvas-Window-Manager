class HCWGridSnap {
    static snapBox(box = {}) {
        const gridX = (typeof HCW !== 'undefined' && HCW.grid && HCW.grid.pointDistanceX) ? HCW.grid.pointDistanceX : 100;
        const gridY = (typeof HCW !== 'undefined' && HCW.grid && HCW.grid.pointDistanceY) ? HCW.grid.pointDistanceY : 100;

        const x = box.x || 0;
        const y = box.y || 0;
        const sx = box.sx || gridX;
        const sy = box.sy || gridY;

        return {
            x: Math.round(x / gridX) * gridX,
            y: Math.round(y / gridY) * gridY,
            sx: Math.max(gridX, Math.round(sx / gridX) * gridX),
            sy: Math.max(gridY, Math.round(sy / gridY) * gridY)
        };
    }

    static snapWindow(window, kind = 'new') {
        const { gx, gy } = HCWWindow._area();
        if (kind !== 'resize') {
            window.x = Math.max(0, Math.round(window.x / gx) * gx);
            window.y = Math.max(0, Math.round(window.y / gy) * gy);
        }
        if (kind !== 'move') {
            window.sx = Math.max(Math.ceil((window.minsizex || 0) / gx), Math.round(window.sx / gx), 1) * gx;
            window.sy = Math.max(Math.ceil((window.minsizey || 0) / gy), Math.round(window.sy / gy), 1) * gy;
        }
        HCWWindow._recalc(window);
    }
}
