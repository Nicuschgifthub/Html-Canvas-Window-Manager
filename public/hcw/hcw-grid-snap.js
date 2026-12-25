/*
 * HCWGridSnap: snaps window positions and sizes to the grid snap points.
 */

class HCWGridSnap {
    static _findClosestSnapPoint(x, y) {
        let closestPoint = null;
        let minDistance = Infinity;

        if (!HCW.grid || !HCW.grid.snappoints) return [x, y];

        HCW.grid.snappoints.forEach(([snapX, snapY]) => {
            let distance = Math.sqrt((snapX - x) ** 2 + (snapY - y) ** 2);
            if (distance < minDistance) {
                minDistance = distance;
                closestPoint = [snapX, snapY];
            }
        });

        return closestPoint || [x, y];
    }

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

    static updateWindows() {
        if (HCW.pointer.usermoveorresize) return;

        const gridX = HCW.grid ? HCW.grid.pointDistanceX : null;
        const gridY = HCW.grid ? HCW.grid.pointDistanceY : null;

        HCW.windows.forEach(window => {
            if (window.hidden) return;

            /* A dialog that fits its content is as big as it needs, not as the grid. */
            if (gridX && gridY && !window.contextfield?.fitsContent) {
                window.x = Math.max(0, Math.round(window.x / gridX) * gridX);
                window.y = Math.max(0, Math.round(window.y / gridY) * gridY);

                const minSx = Math.ceil((window.minsizex || 0) / gridX) * gridX;
                const minSy = Math.ceil((window.minsizey || 0) / gridY) * gridY;

                const snappedSx = Math.round(window.sx / gridX) * gridX;
                const snappedSy = Math.round(window.sy / gridY) * gridY;

                window.sx = Math.max(minSx, snappedSx <= 0 ? gridX : snappedSx);
                window.sy = Math.max(minSy, snappedSy <= 0 ? gridY : snappedSy);
            }

            if (typeof window._calculateTouchZones === 'function') window._calculateTouchZones();
            if (typeof window._calculateBoundingBox === 'function') window._calculateBoundingBox();
            if (typeof window._calculateContextWindow === 'function') window._calculateContextWindow();
        });
    }
}