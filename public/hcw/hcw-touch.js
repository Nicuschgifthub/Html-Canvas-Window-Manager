class HCWInteraction {
    static _windowsFilteredByMouseCoords(mouseX, mouseY) {
        return HCW.windows.filter(window =>
            window.boundingbox.startx < mouseX &&
            window.boundingbox.endx > mouseX &&
            window.boundingbox.starty < mouseY &&
            window.boundingbox.endy > mouseY && window.hidden == false
        )
    }

    static getWindowPartByCords(mouseX, mouseY) {
        const window = this._windowsFilteredByMouseCoords(mouseX, mouseY)[0];

        if (!window) return {
            window: null,
            parts: []
        }

        let parts = ['body'];

        const top = window.touchzones.top;
        const bottom = window.touchzones.bottom;
        const left = window.touchzones.left;
        const right = window.touchzones.right;

        if (top.startx < mouseX && top.starty < mouseY && top.endx > mouseX && top.endy > mouseY) {
            parts.push('top');
        }

        if (bottom.startx < mouseX && bottom.starty < mouseY && bottom.endx > mouseX && bottom.endy > mouseY) {
            parts.push('bottom');
        }

        if (left.startx < mouseX && left.starty < mouseY && left.endx > mouseX && left.endy > mouseY) {
            parts.push('left');
        }

        if (right.startx < mouseX && right.starty < mouseY && right.endx > mouseX && right.endy > mouseY) {
            parts.push('right');
        }

        return { window, parts };
    }

    static touchZoneTop(windowPartResults) {
        return windowPartResults.parts.includes('top');
    }

    static touchZoneBottom(windowPartResults) {
        return windowPartResults.parts.includes('bottom');
    }

    static touchZoneLeft(windowPartResults) {
        return windowPartResults.parts.includes('left');
    }

    static touchZoneRight(windowPartResults) {
        return windowPartResults.parts.includes('right');
    }

    static _windowContextFilteredByMouseCoords(mouseX, mouseY) {
        return HCW.windows.filter(window =>
            window.contextwindow.x < mouseX &&
            window.contextwindow.x2 > mouseX &&
            window.contextwindow.y < mouseY &&
            window.contextwindow.y2 > mouseY && window.hidden == false
        )
    }

    static getContextHitByCords(mouseX, mouseY) {
        const windows = this._windowContextFilteredByMouseCoords(mouseX, mouseY);
        if (!windows || windows.length === 0) return { window: null, field: null };
        let window = windows[0];

        if (window.contextfield) {
            const field = window.contextfield;
            const rp = field.renderProps;

            if (!rp || rp.startX === null) return; // Not rendered yet
            // When renderprops dont exist the element will not have interaction called at all
            if (mouseX >= rp.startX && mouseX <= rp.endX &&
                mouseY >= rp.startY && mouseY <= rp.endY) {
                return { window, field };
            }
        }
        return { window, field: null };
    }
}

class HCWWindowActions {

    static getMovingWindow() { return HCW.pointer.draggingWindow; }
    static getRightResizeWindow() { return HCW.pointer.rightResizeWindow; }
    static getMultiResizeWindow() { return HCW.pointer.multiResizeWindow; }
    static getDownResizeWindow() { return HCW.pointer.downResizeWindow; }

    static moveStart(window, mouseX, mouseY) {
        HCW.pointer.usermoveorresize = true;

        HCW.pointer.draggingWindow = window;
        window._dragStart = { x: window.x, y: window.y, sx: window.sx, sy: window.sy, kind: 'move' };   // to undo a drop that does not fit
        HCW.pointer.lastMouseX = mouseX;
        HCW.pointer.lastMouseY = mouseY;

        HCWMouseStyle.drag();
    }

    static moveMove(mouseX, mouseY) {
        const dx = mouseX - HCW.pointer.lastMouseX;
        const dy = mouseY - HCW.pointer.lastMouseY;

        HCW.pointer.draggingWindow.x += dx;
        HCW.pointer.draggingWindow.y += dy;

        HCW.pointer.lastMouseX = mouseX;
        HCW.pointer.lastMouseY = mouseY;

        HCWMouseStyle.drag();
    }

    static moveEnd() {
        HCW.pointer.usermoveorresize = false;

        HCW.pointer.activewindow = HCW.pointer.draggingWindow;
        HCW.pointer.draggingWindow = null;

        HCWMouseStyle.default();
    }

    static _createResizeHandlers(windowKey, axisKeys, minSizeKeys, mouseKeys, cursorStyleMethod) {
        return {
            start(window, mouseX, mouseY) {
                HCW.pointer.usermoveorresize = true;
                HCW.pointer[windowKey] = window;
                window._dragStart = { x: window.x, y: window.y, sx: window.sx, sy: window.sy, kind: 'resize' };

                if (mouseKeys.includes('X')) HCW.pointer.lastMouseX = mouseX;
                if (mouseKeys.includes('Y')) HCW.pointer.lastMouseY = mouseY;

                HCWMouseStyle[cursorStyleMethod]();
            },

            move(mouseX, mouseY) {
                const window = HCW.pointer[windowKey];

                if (axisKeys.includes('X')) {
                    const dx = mouseX - HCW.pointer.lastMouseX;
                    window.sx += dx;
                    const windowSizeXBefore = window.sx;
                    window.sx = Math.max(window.sx, window[minSizeKeys.x]);

                    if (windowSizeXBefore < window.sx) {
                        HCW.pointer.userForceWindowSmallerLimit = true;
                    } else {
                        HCW.pointer.userForceWindowSmallerLimit = false;
                    }

                    HCW.pointer.lastMouseX = mouseX;
                }

                if (axisKeys.includes('Y')) {
                    const dy = mouseY - HCW.pointer.lastMouseY;
                    window.sy += dy;
                    const windowSizeYBefore = window.sy;
                    window.sy = Math.max(window.sy, window[minSizeKeys.y]);

                    if (windowSizeYBefore < window.sy) {
                        HCW.pointer.userForceWindowSmallerLimit = true;
                    } else {
                        HCW.pointer.userForceWindowSmallerLimit = false;
                    }

                    HCW.pointer.lastMouseY = mouseY;
                }

                HCWMouseStyle[cursorStyleMethod]();
            },

            end() {
                HCW.pointer.usermoveorresize = false;
                HCW.pointer.activewindow = HCW.pointer[windowKey];
                HCW.pointer[windowKey] = null;
                HCWMouseStyle.default();
            }
        };
    }

    static rightResize = HCWWindowActions._createResizeHandlers(
        'rightResizeWindow',
        ['X'],
        { x: 'minsizex' },
        ['X'],
        'moveX'
    );

    static downResize = HCWWindowActions._createResizeHandlers(
        'downResizeWindow',
        ['Y'],
        { y: 'minsizey' },
        ['Y'],
        'moveY'
    );

    static multiResize = HCWWindowActions._createResizeHandlers(
        'multiResizeWindow',
        ['X', 'Y'],
        { x: 'minsizex', y: 'minsizey' },
        ['X', 'Y'],
        'move'
    );
}

class HCWBackgroundActions {
    static backgroundPressed() {
        return HCW.pointer.backgroundPress;

    }
    static backgroundClickStart(mouseX, mouseY) {
        HCW.pointer.backgroundPress = true;
        HCW.pointer.backgroundStartX = mouseX;
        HCW.pointer.backgroundStartY = mouseY;
    }

    static backgroundClickEnd() {
        if (!HCW.pointer.backgroundPress) return;

        if (HCW.pointer.backgroundDragSizeX !== 0 && HCW.pointer.backgroundDragSizeY !== 0) {
            if (typeof FGMEvents !== 'undefined' && FGMEvents.backgroundBoxDrag) {
                let finalX = Math.min(HCW.pointer.backgroundStartX, HCW.pointer.backgroundStartX + HCW.pointer.backgroundDragSizeX);
                let finalY = Math.min(HCW.pointer.backgroundStartY, HCW.pointer.backgroundStartY + HCW.pointer.backgroundDragSizeY);

                let finalWidth = Math.abs(HCW.pointer.backgroundDragSizeX);
                let finalHeight = Math.abs(HCW.pointer.backgroundDragSizeY);

                // Add ckeck if box intercepts with other real elements;
                // Box needs to be = or > then the next element selection; Otherwise dont spawn??

                FGMEvents.backgroundBoxDrag({
                    x: finalX,
                    y: finalY,
                    sx: finalWidth,
                    sy: finalHeight
                });
            }
        } else {
            FGMEvents.backgroundClicked({
                x: HCW.pointer.backgroundStartX,
                y: HCW.pointer.backgroundStartY,
            });
        }

        HCW.pointer.backgroundStartX = 0;
        HCW.pointer.backgroundStartY = 0;
        HCW.pointer.backgroundDragSizeX = 0;
        HCW.pointer.backgroundDragSizeY = 0;
        HCW.pointer.backgroundPress = false;
        HCW.pointer.backgroundDragDraw = false;
    }

    static backgroundMouseMove(mouseX, mouseY) {
        if (!HCW.pointer.backgroundPress) return;

        HCW.pointer.backgroundDragDraw = true;

        HCW.pointer.backgroundDragSizeX = mouseX - HCW.pointer.backgroundStartX;
        HCW.pointer.backgroundDragSizeY = mouseY - HCW.pointer.backgroundStartY;
    }
}

class HCWTouch {
    static _eventMouseToCords(e) {
        const rect = HCW.canvas.getBoundingClientRect();
        const scaleX = HCW.canvas.width / rect.width;
        const scaleY = HCW.canvas.height / rect.height;

        let clientX, clientY;

        if (e.touches && e.touches.length > 0) {
            clientX = e.touches[0].clientX;
            clientY = e.touches[0].clientY;
        } else if (e.changedTouches && e.changedTouches.length > 0) {
            clientX = e.changedTouches[0].clientX;
            clientY = e.changedTouches[0].clientY;
        } else {
            clientX = e.clientX;
            clientY = e.clientY;
        }

        const mouseX = (clientX - rect.left) * scaleX;
        const mouseY = (clientY - rect.top) * scaleY;

        return { mouseX, mouseY };
    }

    static _handleMouseDown(e) {
        e.preventDefault();
        const { mouseX, mouseY } = HCWTouch._eventMouseToCords(e);

        const windowParts = HCWInteraction.getWindowPartByCords(mouseX, mouseY);

        if (windowParts.window) {
            HCWDB.bringToFront(windowParts.window);
            HCW.pointer._windowPressCandidate = windowParts.window;
            HCW.pointer._windowPressStartX = mouseX;
            HCW.pointer._windowPressStartY = mouseY;
        }

        if (HCWInteraction.touchZoneTop(windowParts) && !HCWInteraction.touchZoneRight(windowParts)) {
            HCWWindowActions.moveStart(windowParts.window, mouseX, mouseY);
        }

        if (!HCWInteraction.touchZoneTop(windowParts) && HCWInteraction.touchZoneRight(windowParts) && !HCWInteraction.touchZoneBottom(windowParts)) {
            HCWWindowActions.rightResize.start(windowParts.window, mouseX, mouseY);
        }

        if (HCWInteraction.touchZoneBottom(windowParts) && HCWInteraction.touchZoneRight(windowParts)) {
            HCWWindowActions.multiResize.start(windowParts.window, mouseX, mouseY);
        }

        if (HCWInteraction.touchZoneBottom(windowParts) && !HCWInteraction.touchZoneRight(windowParts) && !HCWInteraction.touchZoneLeft(windowParts)) {
            HCWWindowActions.downResize.start(windowParts.window, mouseX, mouseY);
        }

        const contextHit = HCWInteraction.getContextHitByCords(mouseX, mouseY);
        if (contextHit.field) {
            HCW.pointer.contextdrag = true;
            HCW.pointer.contextwindow = contextHit.field;
            HCW.pointer.focusedField = contextHit.field;
            contextHit.field._interaction({ type: 'mousedown', mouseX, mouseY });
        } else if (!windowParts.window) {
            HCWBackgroundActions.backgroundClickStart(mouseX, mouseY);
        }

        HCWRender.updateFrame();
    }

    static _handleMouseMove(e) {
        e.preventDefault();

        if (e.touches && e.touches.length === 2) {
            const rect = HCW.canvas.getBoundingClientRect();
            const scaleX = HCW.canvas.width / rect.width;
            const scaleY = HCW.canvas.height / rect.height;

            const t1 = e.touches[0];
            const t2 = e.touches[1];
            const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);

            const midX = ((t1.clientX + t2.clientX) / 2 - rect.left) * scaleX;
            const midY = ((t1.clientY + t2.clientY) / 2 - rect.top) * scaleY;

            if (HCWTouch._lastPinchDist && HCWTouch._lastPinchDist > 0) {
                const ratio = dist / HCWTouch._lastPinchDist;
                const contextHit = HCWInteraction.getContextHitByCords(midX, midY);
                if (contextHit.field && typeof contextHit.field._interaction === 'function') {
                    contextHit.field._interaction({ type: 'pinch', ratio, distDelta: dist - HCWTouch._lastPinchDist });
                }
            }
            HCWTouch._lastPinchDist = dist;
            HCWRender.updateFrame();
            return;
        } else {
            HCWTouch._lastPinchDist = null;
        }

        const { mouseX, mouseY } = HCWTouch._eventMouseToCords(e);

        if (HCWWindowActions.getMovingWindow()) {
            HCWWindowActions.moveMove(mouseX, mouseY);
        }

        if (HCWWindowActions.getRightResizeWindow()) {
            HCWWindowActions.rightResize.move(mouseX, mouseY);
        }

        if (HCWWindowActions.getMultiResizeWindow()) {
            HCWWindowActions.multiResize.move(mouseX, mouseY);
        }

        if (HCWWindowActions.getDownResizeWindow()) {
            HCWWindowActions.downResize.move(mouseX, mouseY);
        }

        if (HCW.pointer.contextdrag && HCW.pointer.contextwindow) {
            HCW.pointer.contextwindow._interaction({ type: 'mousemove', mouseX, mouseY });
        }

        if (HCWBackgroundActions.backgroundPressed()) {
            HCWBackgroundActions.backgroundMouseMove(mouseX, mouseY);
        }

        HCWRender.updateFrame();
    }

    static _handleMouseUp(e) {
        // listened on the whole window — only take the default away from the canvas
        if (e.target === HCW.canvas) e.preventDefault();
        HCWTouch._lastPinchDist = null;

        // Check for Dragging Window End
        if (HCWWindowActions.getMovingWindow()) {
            const win = HCWWindowActions.getMovingWindow();
            HCWWindowActions.moveEnd();
            if (typeof HCWWindow !== 'undefined' && typeof HCWWindow.resolveCollisions === 'function') {
                HCWWindow.resolveCollisions(win);
            }
        }

        // Check for Resize Ends (Right)
        if (HCWWindowActions.getRightResizeWindow()) {
            const win = HCWWindowActions.getRightResizeWindow();
            HCWWindowActions.rightResize.end();
            if (typeof HCWWindow !== 'undefined' && typeof HCWWindow.resolveCollisions === 'function') {
                HCWWindow.resolveCollisions(win);
            }
        }

        // Check for Resize Ends (Multi)
        if (HCWWindowActions.getMultiResizeWindow()) {
            const win = HCWWindowActions.getMultiResizeWindow();
            HCWWindowActions.multiResize.end();
            if (typeof HCWWindow !== 'undefined' && typeof HCWWindow.resolveCollisions === 'function') {
                HCWWindow.resolveCollisions(win);
            }
        }

        // Check for Resize Ends (Down)
        if (HCWWindowActions.getDownResizeWindow()) {
            const win = HCWWindowActions.getDownResizeWindow();
            HCWWindowActions.downResize.end();
            if (typeof HCWWindow !== 'undefined' && typeof HCWWindow.resolveCollisions === 'function') {
                HCWWindow.resolveCollisions(win);
            }
        }

        // Check for Window Clicked
        if (HCW.pointer._windowPressCandidate) {
            const { mouseX, mouseY } = HCWTouch._eventMouseToCords(e);
            const dist = Math.sqrt(Math.pow(mouseX - HCW.pointer._windowPressStartX, 2) + Math.pow(mouseY - HCW.pointer._windowPressStartY, 2));

            if (dist < 5) {
                const contextHit = HCWInteraction.getContextHitByCords(mouseX, mouseY);
                if (!contextHit.field) { // && HCW.pointer._windowPressCandidate.onPressCallback
                    FGMEvents.onAction(GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED, { window: HCW.pointer._windowPressCandidate });
                }
            }
            HCW.pointer._windowPressCandidate = null;
        }

        if (HCW.pointer.contextdrag && HCW.pointer.contextwindow) {
            HCW.pointer.contextwindow._interaction({ type: 'mouseup' });
            HCW.pointer.contextdrag = false;
            HCW.pointer.contextwindow = null;
        }

        // Reset Background Click no false
        if (HCWBackgroundActions.backgroundPressed()) HCWBackgroundActions.backgroundClickEnd();

        HCWRender.updateFrame();
    }

    /**
     * End whatever the pointer is doing without a click (focus lost, touch cancelled).
     * Otherwise a control would stay "being dragged" and ignore every value from the server.
     */
    static _cancelPointer() {
        if (HCWWindowActions.getMovingWindow()) HCWWindowActions.moveEnd();
        if (HCWWindowActions.getRightResizeWindow()) HCWWindowActions.rightResize.end();
        if (HCWWindowActions.getMultiResizeWindow()) HCWWindowActions.multiResize.end();
        if (HCWWindowActions.getDownResizeWindow()) HCWWindowActions.downResize.end();
        HCW.pointer._windowPressCandidate = null;
        if (HCW.pointer.contextdrag && HCW.pointer.contextwindow) {
            HCW.pointer.contextwindow._interaction({ type: 'mouseup' });
        }
        HCW.pointer.contextdrag = false;
        HCW.pointer.contextwindow = null;
        HCW.pointer.backgroundPress = false;
        HCW.pointer.backgroundDragDraw = false;
        HCW.pointer.backgroundDragSizeX = 0;
        HCW.pointer.backgroundDragSizeY = 0;
        HCWTouch._lastPinchDist = null;
        HCWRender.updateFrame();
    }

    static _handleWheel(e) {
        e.preventDefault();
        const { mouseX, mouseY } = HCWTouch._eventMouseToCords(e);

        const contextHit = HCWInteraction.getContextHitByCords(mouseX, mouseY);
        if (contextHit.field) {
            contextHit.field._interaction({ type: 'scroll', deltaY: e.deltaY });
            HCWRender.updateFrame();
        }
    }

    static _handleKeyDown(e) {
        if (HCW.pointer.focusedField && HCW.pointer.focusedField._interaction) {
            HCW.pointer.focusedField._interaction({
                type: 'keydown',
                key: e.key,
                keyCode: e.keyCode,
                shiftKey: e.shiftKey,
                ctrlKey: e.ctrlKey,
                altKey: e.altKey
            });
            HCWRender.updateFrame();

            if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Backspace', 'Enter', 'Delete', 'Tab'].includes(e.key)) {
                e.preventDefault();
            }
        }
    }

    static _handleKeyUp(e) {
        if (HCW.pointer.focusedField && HCW.pointer.focusedField._interaction) {
            HCW.pointer.focusedField._interaction({
                type: 'keyup',
                key: e.key,
                keyCode: e.keyCode,
                shiftKey: e.shiftKey,
                ctrlKey: e.ctrlKey,
                altKey: e.altKey
            });
            HCWRender.updateFrame();
        }
    }

    static _handleDragOver(e) {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) {
            e.dataTransfer.dropEffect = 'copy';
        }
    }

    static _handleDrop(e) {
        e.preventDefault();
        e.stopPropagation();

        const files = e.dataTransfer ? e.dataTransfer.files : null;
        if (!files || files.length === 0) return;

        const file = files[0];
        const name = file.name.toLowerCase();

        // ── GDTF fixture file ──────────────────────────────────────────────
        if (name.endsWith('.gdtf')) {
            if (typeof FixtureLibrary !== 'undefined') {
                FixtureLibrary.importFile(file).catch(err => console.error('GDTF import failed:', err));
            } else {
                console.error('FixtureLibrary is not loaded.');
            }
            return;
        }

        // ── Show file (.json) ──────────────────────────────────────────────
        if (typeof FGMShowHandler !== 'undefined' && typeof FGMShowHandler.importShowFromFile === 'function') {
            FGMShowHandler.importShowFromFile(file).then(show => {
                console.log(`%c Show File Loaded Successfully: ${file.name}`, 'background: #00ff95; color: #000; font-size: 14px; font-weight: bold; padding: 4px 8px; border-radius: 4px;');
            }).catch(err => {
                console.error("Failed to load dropped show file:", err);
            });
        }
    }

    static setupListener() {
        HCW.canvas.addEventListener('mousedown', this._handleMouseDown);
        HCW.canvas.addEventListener('mousemove', this._handleMouseMove);

        window.addEventListener('mouseup', this._handleMouseUp);
        window.addEventListener('blur', () => this._cancelPointer());
        HCW.canvas.addEventListener('wheel', this._handleWheel);

        HCW.canvas.addEventListener('dragover', this._handleDragOver);
        HCW.canvas.addEventListener('drop', this._handleDrop);

        window.addEventListener('dragover', this._handleDragOver);
        window.addEventListener('drop', this._handleDrop);

        window.addEventListener('keydown', this._handleKeyDown.bind(this));
        window.addEventListener('keyup', this._handleKeyUp.bind(this));

        HCW.canvas.addEventListener('touchstart', this._handleMouseDown);
        HCW.canvas.addEventListener('touchmove', this._handleMouseMove);
        HCW.canvas.addEventListener('touchend', this._handleMouseUp);
        HCW.canvas.addEventListener('touchcancel', () => this._cancelPointer());
    }
}