/*
 * HCWRender / HCWCanvasDraw: draws the canvas (background, grid, windows, their
 * context fields, tags and the background drag box) and triggers frame updates.
 */

class HCWCanvasDraw {
    static drawRect(x, y, sx, sy, color = (typeof GS !== 'undefined' && GS.PALETTE) ? GS.PALETTE.TEXT_PRIMARY : '#ffffff') {
        if (!HCW.ctx) return;
        HCW.ctx.fillStyle = color;
        HCW.ctx.fillRect(x, y, sx, sy);
    }

    static drawBackground(color = (typeof GS !== 'undefined' && GS.CANVAS) ? GS.CANVAS.BACKGROUND : '#000000') {
        if (!HCW.ctx || !HCW.canvas) return;
        HCW.ctx.fillStyle = color;
        HCW.ctx.fillRect(0, 0, HCW.canvas.width, HCW.canvas.height);
    }

    static drawHollowRect(x, y, sx, sy, color = (typeof GS !== 'undefined' && GS.CANVAS) ? GS.CANVAS.SELECTION_OUTLINE : '#ffff00', thickness = 2, alpha = 0.5) {
        if (!HCW.ctx) return;
        HCW.ctx.save();
        HCW.ctx.globalAlpha = alpha;
        HCW.ctx.strokeStyle = color;
        HCW.ctx.lineWidth = thickness;
        HCW.ctx.strokeRect(x, y, sx, sy);
        HCW.ctx.restore();
    }
}

class HCWRender {
    static debugDraw(window) {
        HCWCanvasDraw.drawRect(window.contextwindow.x, window.contextwindow.y, 5, 5, GS.CANVAS.DEBUG);
        HCWCanvasDraw.drawRect(window.contextwindow.x2, window.contextwindow.y2, 5, 5, GS.CANVAS.DEBUG);
        HCWCanvasDraw.drawRect(window.contextwindow.x, window.contextwindow.y, window.contextwindow.sx, window.contextwindow.sy, GS.CANVAS.DEBUG);
    }

    static _drawBaseBox(window) {
        HCWCanvasDraw.drawRect(window.x, window.y, window.sx, window.sy, window.basecolor);
    }

    static _drawTouchZones(window) {
        HCWCanvasDraw.drawRect(window.x, window.y, window.sx, window.touchzone, window.touchzonecolor)
        HCWCanvasDraw.drawRect(window.x, (window.y + window.sy), window.sx, -window.touchzone, window.touchzonecolor)
        HCWCanvasDraw.drawRect((window.x + window.sx), window.y, -window.touchzone, window.sy, window.touchzonecolor)
        HCWCanvasDraw.drawRect(window.x, window.y, window.touchzone, window.sy, window.touchzonecolor)
    }

    /* The crosses are drawn once into a picture of their own, a frame only copies it. */
    static drawGrid() {
        const { width, height } = HCW.canvas;
        const { pointDistanceX, pointDistanceY, crossLineLength, lineColor } = HCW.grid;
        const key = [width, height, pointDistanceX, pointDistanceY, crossLineLength, lineColor].join('|');
        if (key !== this._gridKey) {
            this._gridKey = key;
            this._buildGrid();
        }
        if (width && height) HCW.ctx.drawImage(this._gridPicture, 0, 0);
    }

    static _buildGrid() {
        if (!this._gridPicture) {
            this._gridPicture = document.createElement('canvas');
            /* The browser can throw the picture away, e.g. when a tablet was asleep. */
            this._gridPicture.addEventListener('contextrestored', () => {
                this._gridKey = null;
                this.queueFrame();
            });
        }
        const { pointDistanceX, pointDistanceY, crossLineLength, lineColor } = HCW.grid;
        const width = this._gridPicture.width = HCW.canvas.width;
        const height = this._gridPicture.height = HCW.canvas.height;
        const ctx = this._gridPicture.getContext('2d');
        ctx.fillStyle = lineColor;

        HCW.grid.snappoints = [];
        for (let x = 0; x < width; x += pointDistanceX) {
            for (let y = 0; y < height; y += pointDistanceY) {
                ctx.fillRect(x, y, pointDistanceY * crossLineLength, 1);
                ctx.fillRect(x, y, -(pointDistanceY * crossLineLength), 1);

                ctx.fillRect(x, y, 1, pointDistanceX * crossLineLength);
                ctx.fillRect(x, y, 1, -(pointDistanceX * crossLineLength));

                HCW.grid.snappoints.push([x, y]);
            }
        }
    }

    static calculateRenderProps(field, w) {
        field.renderProps.startX = w.x;
        field.renderProps.startY = w.y;
        field.renderProps.endX = w.x2;
        field.renderProps.endY = w.y2;
        field.renderProps.sx = w.sx;
        field.renderProps.sy = w.sy;
    }

    static drawContextField(window) {
        if (!window.getContextField()) return;

        const contextField = window.getContextField();

        this.calculateRenderProps(contextField, window.contextwindow);

        const { x, y, sx, sy } = window.contextwindow;
        HCW.ctx.save();
        HCW.ctx.beginPath();
        HCW.ctx.rect(x, y, sx, sy);
        HCW.ctx.clip();
        try {
            contextField.render(window.contextwindow);
        } finally {
            HCW.ctx.restore();
        }
    }

    static drawWindow(window) {
        if (window.hidden) return;

        if (window.contextfield?.fitsContent) window.contextfield.fitWindow(window);
        this._drawBaseBox(window);
        this._drawTouchZones(window);
        this.drawContextField(window);
        this._drawTag(window);
    }

    static _drawTag(window) {
        const field = window.getContextField();
        const tag = field && typeof field.getTag === 'function' ? field.getTag() : null;
        if (!tag || !HCW.ctx) return;

        const ctx = HCW.ctx;
        const zone = window.touchzone || 12;
        const maxW = window.sx - zone * 2;
        if (maxW < 20) return;

        ctx.save();
        ctx.font = GS.WINDOW.TAG_FONT;
        let text = tag.text;
        while (text.length > 1 && ctx.measureText(text).width + 8 > maxW) text = text.slice(0, -2) + '…';
        const w = Math.min(maxW, ctx.measureText(text).width + 8);
        const x = window.x + zone;
        const y = window.y + window.sy - zone;

        ctx.fillStyle = tag.color || GS.WINDOW.TAG_BG;
        ctx.fillRect(x, y, w, zone);
        ctx.fillStyle = GS.WINDOW.TAG_TEXT;
        ctx.textBaseline = 'middle';
        ctx.fillText(text, x + 4, y + zone / 2 + 1);
        ctx.restore();
    }

    static drawBackgroundBoxDrag() {
        const x = HCW.pointer.backgroundStartX;
        const y = HCW.pointer.backgroundStartY;

        const sx = HCW.pointer.backgroundDragSizeX;
        const sy = HCW.pointer.backgroundDragSizeY;

        HCWCanvasDraw.drawHollowRect(x, y, sx, sy);
    }

    /* Draws with the next picture of the screen, however often it is asked for until then. */
    static queueFrame() {
        if (this._queued) return;
        this._queued = true;
        requestAnimationFrame(() => { if (this._queued) this.updateFrame(); });
    }

    /* Everything `change` wants to draw is drawn once. */
    static together(change) {
        this._holding = (this._holding || 0) + 1;
        try { change(); } finally { this._holding--; }
        this.queueFrame();
    }

    static updateFrame() {
        if (!HCW.ctx || !HCW.canvas) return;
        if (this._holding) return;
        this._queued = false;
        HCWCanvasDraw.drawBackground(HCW.background.color);

        if (HCW.grid.pointDistanceX !== null) {
            this.drawGrid();
            HCWGridSnap.updateWindows();
        }

        if (HCW.pointer.backgroundDragDraw) {
            this.drawBackgroundBoxDrag();
        }

        HCW.windows.forEach(window => {
            window._calculateTouchZones();
            window._calculateBoundingBox();
            window._calculateContextWindow();

            this.drawWindow(window);
        });

        FGMEvents.onRenderUpdate();
    }
}