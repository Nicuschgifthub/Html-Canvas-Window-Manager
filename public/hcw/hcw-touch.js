/*
 * HCWTouch and helpers: mouse / touch input of the canvas. Hit testing, moving
 * and resizing windows, background clicks and drag boxes, forwarding input to
 * context fields.
 */

class HCWInteraction {
    static _windowsFilteredByMouseCoords(mouseX, mouseY) {
        return HCW.windows.filter(window =>
            window.boundingbox.startx < mouseX &&
            window.boundingbox.endx > mouseX &&
            window.boundingbox.starty < mouseY &&
            window.boundingbox.endy > mouseY && window.hidden == false
        )
    }

    /* Windows are drawn in array order, so the last hit is the one on top. */
    static topWindowAt(mouseX, mouseY) {
        const hits = this._windowsFilteredByMouseCoords(mouseX, mouseY);
        return hits[hits.length - 1] || null;
    }

    static getWindowPartByCords(mouseX, mouseY) {
        const window = this.topWindowAt(mouseX, mouseY);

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

    static getContextHitByCords(mouseX, mouseY) {
        const window = this.topWindowAt(mouseX, mouseY);
        if (!window) return { window: null, field: null };

        const c = window.contextwindow;
        const insideContext = c.x < mouseX && c.x2 > mouseX && c.y < mouseY && c.y2 > mouseY;

        if (insideContext && window.contextfield) {
            const field = window.contextfield;
            const rp = field.renderProps;

            if (!rp || rp.startX === null) return { window, field: null };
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
        window._dragStart = { x: window.x, y: window.y, sx: window.sx, sy: window.sy, kind: 'move' };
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
    /* A finger never lifts exactly where it landed: below this distance (px) it is a tap. */
    static get MIN_DRAG() { return 12; }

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

        const dragX = Math.abs(HCW.pointer.backgroundDragSizeX);
        const dragY = Math.abs(HCW.pointer.backgroundDragSizeY);
        if (dragX > 0 && dragY > 0 && Math.max(dragX, dragY) >= this.MIN_DRAG) {
            if (typeof FGMEvents !== 'undefined' && FGMEvents.backgroundBoxDrag) {
                let finalX = Math.min(HCW.pointer.backgroundStartX, HCW.pointer.backgroundStartX + HCW.pointer.backgroundDragSizeX);
                let finalY = Math.min(HCW.pointer.backgroundStartY, HCW.pointer.backgroundStartY + HCW.pointer.backgroundDragSizeY);

                let finalWidth = Math.abs(HCW.pointer.backgroundDragSizeX);
                let finalHeight = Math.abs(HCW.pointer.backgroundDragSizeY);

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

/*
 * Every finger (and the mouse) is a pointer of its own and drives what it
 * touched: a field, a window or the background. So two faders move at once. A
 * second finger on the same field pinches it when the field can do that,
 * otherwise it takes over. The middle mouse button looks around in a field that
 * can do that, whatever else is going on.
 */
class HCWTouch {
    /* Held this long without moving = edit, like a right click. */
    static get HOLD_MS() { return 600; }
    /* A finger shakes: up to this many px it did not move. */
    static get HOLD_SLOP() { return 8; }
    /* Two fingers turn when they were twisted this far (radians), they never pinch quite straight. */
    static get TWIST_SLOP() { return 0.2; }

    static _pointers = new Map();
    static _pinch = null;
    /* The middle button: { field, x, y }. */
    static _look = null;

    static _toCanvas(point) {
        const rect = HCW.canvas.getBoundingClientRect();
        return {
            mouseX: (point.clientX - rect.left) * HCW.canvas.width / rect.width,
            mouseY: (point.clientY - rect.top) * HCW.canvas.height / rect.height
        };
    }

    /* Somebody holds this field right now, so no feedback may move it. */
    static isHeld(field) {
        return this._of(field).length > 0;
    }

    static _of(field) {
        return [...this._pointers.values()].filter(p => p.field === field);
    }

    static _down(id, mouseX, mouseY, shiftKey = false) {
        if (this._pointers.has(id)) this._up(id);
        const windowParts = HCWInteraction.getWindowPartByCords(mouseX, mouseY);
        const { field } = HCWInteraction.getContextHitByCords(mouseX, mouseY);
        const pointer = { id, kind: 'none', window: windowParts.window, field: null, x: mouseX, y: mouseY, startX: mouseX, startY: mouseY, timer: null };
        if (windowParts.window) HCWDB.bringToFront(windowParts.window);

        if (field) {
            const [other] = this._of(field);
            HCW.pointer.focusedField = field;
            if (other && field.canPinch) {
                this._startPinch(field, other, pointer);
            } else {
                if (other) this._letGo(other);
                pointer.kind = 'field';
                pointer.field = field;
                pointer.timer = setTimeout(() => this._holding(pointer), this.HOLD_MS);
                field._interaction({ type: 'mousedown', mouseX, mouseY, shiftKey });
            }
        } else if (![...this._pointers.values()].some(p => p.kind === 'window' || p.kind === 'background')) {
            pointer.kind = windowParts.window ? 'window' : 'background';
            if (windowParts.window) this._grabWindow(windowParts, mouseX, mouseY);
            else HCWBackgroundActions.backgroundClickStart(mouseX, mouseY);
        }
        this._pointers.set(id, pointer);
    }

    static _grabWindow(parts, mouseX, mouseY) {
        const top = HCWInteraction.touchZoneTop(parts), bottom = HCWInteraction.touchZoneBottom(parts);
        const left = HCWInteraction.touchZoneLeft(parts), right = HCWInteraction.touchZoneRight(parts);
        if (top && !right) HCWWindowActions.moveStart(parts.window, mouseX, mouseY);
        else if (right && bottom) HCWWindowActions.multiResize.start(parts.window, mouseX, mouseY);
        else if (right && !top) HCWWindowActions.rightResize.start(parts.window, mouseX, mouseY);
        else if (bottom && !left) HCWWindowActions.downResize.start(parts.window, mouseX, mouseY);
    }

    static _move(id, mouseX, mouseY) {
        const pointer = this._pointers.get(id);
        if (!pointer) return;
        pointer.x = mouseX;
        pointer.y = mouseY;
        if (pointer.timer && Math.hypot(mouseX - pointer.startX, mouseY - pointer.startY) > this.HOLD_SLOP) this._stopTimer(pointer);

        if (pointer.kind === 'field') pointer.field._interaction({ type: 'mousemove', mouseX, mouseY });
        else if (pointer.kind === 'pinch') this._pinch.moved = true;
        else if (pointer.kind === 'background') HCWBackgroundActions.backgroundMouseMove(mouseX, mouseY);
        else if (pointer.kind === 'window') {
            if (HCWWindowActions.getMovingWindow()) HCWWindowActions.moveMove(mouseX, mouseY);
            if (HCWWindowActions.getRightResizeWindow()) HCWWindowActions.rightResize.move(mouseX, mouseY);
            if (HCWWindowActions.getMultiResizeWindow()) HCWWindowActions.multiResize.move(mouseX, mouseY);
            if (HCWWindowActions.getDownResizeWindow()) HCWWindowActions.downResize.move(mouseX, mouseY);
        }
    }

    static _up(id) {
        const pointer = this._pointers.get(id);
        if (!pointer) return;
        const { kind, window } = pointer;
        if (kind === 'field') this._letGo(pointer);
        else if (kind === 'pinch') this._endPinch();
        this._pointers.delete(id);

        if (kind === 'background') HCWBackgroundActions.backgroundClickEnd();
        else if (kind === 'window') {
            const changed = this._dropWindow();
            if (changed) HCWWindow.resolveCollisions(changed);
            if (Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) < 5) {
                FGMEvents.onAction(GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED, { window });
            }
        }
    }

    static _dropWindow() {
        const window = HCWWindowActions.getMovingWindow() || HCWWindowActions.getRightResizeWindow()
            || HCWWindowActions.getMultiResizeWindow() || HCWWindowActions.getDownResizeWindow();
        if (HCWWindowActions.getMovingWindow()) HCWWindowActions.moveEnd();
        if (HCWWindowActions.getRightResizeWindow()) HCWWindowActions.rightResize.end();
        if (HCWWindowActions.getMultiResizeWindow()) HCWWindowActions.multiResize.end();
        if (HCWWindowActions.getDownResizeWindow()) HCWWindowActions.downResize.end();
        return window;
    }

    static _stopTimer(pointer) {
        clearTimeout(pointer.timer);
        pointer.timer = null;
    }

    /* The finger leaves its field. `cancel`: whatever it was about to press does not happen. */
    static _letGo(pointer, cancel = false) {
        const { field } = pointer;
        this._stopTimer(pointer);
        if (cancel) field.cancelPress();
        else field._interaction({ type: 'mouseup' });
        pointer.kind = 'none';
        pointer.field = null;
    }

    static _startPinch(field, first, second) {
        if (this._pinch) return;
        this._letGo(first, true);
        [first, second].forEach(p => { p.kind = 'pinch'; p.field = field; });
        this._pinch = { field, a: first, b: second, twisted: 0, ...this._between(first, second) };
    }

    static _between(a, b) {
        return { dist: Math.hypot(a.x - b.x, a.y - b.y), midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    }

    static _movePinch() {
        const { field, a, b, dist, midX, midY, angle } = this._pinch;
        const now = this._between(a, b);
        const by = Math.atan2(Math.sin(now.angle - angle), Math.cos(now.angle - angle));
        const turn = this._pinch.turns ? by : 0;
        Object.assign(this._pinch, now, { moved: false });
        this._pinch.twisted += by;
        if (Math.abs(this._pinch.twisted) > this.TWIST_SLOP) this._pinch.turns = true;
        if (dist > 0) field._interaction({ type: 'pinch', ratio: now.dist / dist, distDelta: now.dist - dist, dx: now.midX - midX, dy: now.midY - midY, midX: now.midX, midY: now.midY, turn });
    }

    static _endPinch() {
        [this._pinch.a, this._pinch.b].forEach(p => { p.kind = 'none'; p.field = null; });
        this._pinch = null;
    }

    /* The middle button went down: Shift slides, Ctrl zooms, without a key it turns. */
    static _startLook(e) {
        const { mouseX, mouseY } = this._toCanvas(e);
        const { field } = HCWInteraction.getContextHitByCords(mouseX, mouseY);
        this._look = field && field.canLook ? { field, x: mouseX, y: mouseY } : null;
        return !!this._look;
    }

    static _moveLook(e) {
        /* Let go outside of the browser. */
        if (!(e.buttons & 4)) { this._endLook(); return; }
        const { mouseX, mouseY } = this._toCanvas(e);
        const { field, x, y } = this._look;
        Object.assign(this._look, { x: mouseX, y: mouseY });
        field._interaction({ type: 'look', dx: mouseX - x, dy: mouseY - y, how: e.shiftKey ? 'slide' : e.ctrlKey || e.metaKey ? 'zoom' : 'turn' });
    }

    static _endLook() {
        if (!this._look) return;
        const { field } = this._look;
        this._look = null;
        field._interaction({ type: 'lookend' });
    }

    static _holding(pointer) {
        pointer.timer = null;
        if (pointer.kind !== 'field') return;
        const edit = this._editAction(pointer.window, pointer.field, pointer.startX, pointer.startY, false);
        if (!edit) return;
        this._letGo(pointer, true);
        edit();
        HCWRender.updateFrame();
    }

    /*
     * What a long press or right click edits: what the field offers there, or the
     * window (long press only on the title, so nobody loses a fader while holding it).
     */
    static _editAction(window, field, x, y, anywhere) {
        const own = field ? field.holdAction(x, y, anywhere) : null;
        if (own) return own;
        const { CLICKED } = GLOBAL_TYPES.ACTIONS.WINDOW;
        if (!window || window.getPageId() === GLOBAL_CORE.DEFS.PAGES.EMPTY || GlobalInterrupter.hasEventWaiting(CLICKED)) return null;
        if (!anywhere && !(field && y < field.renderProps.startY + field.holdTitleHeight)) return null;
        return () => FGMEvents.onAction(CLICKED, { window });
    }

    /* The page lost the pointers: everything stays where it is, nothing gets pressed. */
    static _cancelPointers(ids = [...this._pointers.keys()]) {
        ids.forEach(id => {
            const pointer = this._pointers.get(id);
            if (!pointer) return;
            if (pointer.kind === 'field') this._letGo(pointer, true);
            else if (pointer.kind === 'pinch') this._endPinch();
            else if (pointer.kind === 'window') this._dropWindow();
            else if (pointer.kind === 'background') {
                Object.assign(HCW.pointer, { backgroundPress: false, backgroundDragDraw: false, backgroundDragSizeX: 0, backgroundDragSizeY: 0 });
            }
            this._pointers.delete(id);
        });
        HCWRender.updateFrame();
    }

    static _mouse(e, action) {
        const { mouseX, mouseY } = this._toCanvas(e);
        this[action]('mouse', mouseX, mouseY, e.shiftKey);
        HCWRender.updateFrame();
    }

    static _touches(e, action) {
        e.preventDefault();
        [...e.changedTouches].forEach(t => {
            const { mouseX, mouseY } = this._toCanvas(t);
            this[action](t.identifier, mouseX, mouseY);
        });
        /* Both fingers first, one alone would look like a twist. */
        if (this._pinch && this._pinch.moved) this._movePinch();
        HCWRender.updateFrame();
    }

    static _handleContextMenu(e) {
        e.preventDefault();
        /* The right button while the left one drags something in there: give it up. */
        const held = this._pointers.get('mouse');
        if (held && held.kind === 'field' && held.field.canLook) { this._letGo(held, true); HCWRender.updateFrame(); }
        if (this._pointers.size) return;
        const { mouseX, mouseY } = this._toCanvas(e);
        const window = HCWInteraction.topWindowAt(mouseX, mouseY);
        const { field } = HCWInteraction.getContextHitByCords(mouseX, mouseY);
        const edit = this._editAction(window, field, mouseX, mouseY, true);
        if (edit) edit();
        HCWRender.updateFrame();
    }

    static _handleWheel(e) {
        e.preventDefault();
        const { mouseX, mouseY } = HCWTouch._toCanvas(e);

        const contextHit = HCWInteraction.getContextHitByCords(mouseX, mouseY);
        if (contextHit.field) {
            contextHit.field._interaction({ type: 'scroll', deltaY: e.deltaY, deltaX: e.deltaX, mouseX, mouseY, ctrlKey: e.ctrlKey });
            HCWRender.updateFrame();
        }
    }

    static _handleKeyDown(e) {
        if (typeof FGMCommandLine !== 'undefined' && FGMCommandLine.takesKeys(HCW.pointer.focusedField)) {
            if (FGMCommandLine.keyPressed(e)) e.preventDefault();
            return;
        }
        if (HCW.pointer.focusedField && HCW.pointer.focusedField._interaction) {
            HCW.pointer.focusedField._interaction({
                type: 'keydown',
                key: e.key,
                keyCode: e.keyCode,
                shiftKey: e.shiftKey,
                ctrlKey: e.ctrlKey,
                altKey: e.altKey,
                metaKey: e.metaKey,
                capsLock: e.getModifierState ? e.getModifierState('CapsLock') : undefined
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
                altKey: e.altKey,
                capsLock: e.getModifierState ? e.getModifierState('CapsLock') : undefined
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

        if (name.endsWith('.gdtf')) {
            if (typeof FixtureLibrary !== 'undefined') {
                FixtureLibrary.importFile(file).catch(err => console.error('GDTF import failed:', err));
            } else {
                console.error('FixtureLibrary is not loaded.');
            }
            return;
        }

        if (name.endsWith('.mvr')) {
            FGMMvrImport.dropped(file).catch(err => console.error('MVR import failed:', err));
            return;
        }

        if (typeof FGMShowHandler !== 'undefined' && typeof FGMShowHandler.importShowFromFile === 'function') {
            FGMShowHandler.importShowFromFile(file).then(show => {
                console.log(`%c Show File Loaded Successfully: ${file.name}`, 'background: #00ff95; color: #000; font-size: 14px; font-weight: bold; padding: 4px 8px; border-radius: 4px;');
            }).catch(err => {
                console.error("Failed to load dropped show file:", err);
            });
        }
    }

    static setupListener() {
        HCW.canvas.addEventListener('mousedown', (e) => {
            e.preventDefault();
            if (e.button === 0) this._mouse(e, '_down');
            else if (e.button === 1) this._startLook(e);
        });
        HCW.canvas.addEventListener('mousemove', (e) => {
            e.preventDefault();
            if (this._look) this._moveLook(e);
            this._mouse(e, '_move');
        });
        window.addEventListener('mouseup', (e) => {
            if (e.target === HCW.canvas) e.preventDefault();
            if (e.button === 0) this._mouse(e, '_up');
            else if (e.button === 1) this._endLook();
        });
        window.addEventListener('blur', () => { this._endLook(); this._cancelPointers(); });
        HCW.canvas.addEventListener('contextmenu', (e) => this._handleContextMenu(e));
        HCW.canvas.addEventListener('wheel', this._handleWheel);

        HCW.canvas.addEventListener('dragover', this._handleDragOver);
        HCW.canvas.addEventListener('drop', this._handleDrop);

        window.addEventListener('dragover', this._handleDragOver);
        window.addEventListener('drop', this._handleDrop);

        window.addEventListener('keydown', this._handleKeyDown.bind(this));
        window.addEventListener('keyup', this._handleKeyUp.bind(this));

        HCW.canvas.addEventListener('touchstart', (e) => this._touches(e, '_down'), { passive: false });
        HCW.canvas.addEventListener('touchmove', (e) => this._touches(e, '_move'), { passive: false });
        HCW.canvas.addEventListener('touchend', (e) => this._touches(e, '_up'), { passive: false });
        HCW.canvas.addEventListener('touchcancel', (e) => this._cancelPointers([...e.changedTouches].map(t => t.identifier)));
    }
}