/*
 * HCWKeyboardField: on-screen text keyboard field with display box and cursor.
 */

class HCWKeyboardField extends HCWBaseField {
    constructor(label = 'Keyboard') {
        super(label);
        this.className = 'HCWKeyboardField';
        this._insertClassKeyword();

        this.type = 'keyboard';

        this.value = "";
        this.cursorPos = 0;
        this.capsLock = false;
        this.shiftOnce = false;
        this.altGrOnce = false;

        this.headerHeight = 30;
        this.displayHeight = 40;
        this.gap = 4;

        this.keys = [
            ['^', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'ß', '´', 'BACKSPACE'],
            ['CLEAR', 'q', 'w', 'e', 'r', 't', 'z', 'u', 'i', 'o', 'p', 'ü', '+', 'ENTER'],
            ['CAPS', 'a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ö', 'ä', '#', 'ENTER'],
            ['SHIFT', '<', 'y', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '-', 'SHIFT_R'],
            [':', '@', 'SPACE', 'ALTGR', 'LEFT', 'RIGHT']
        ];

        this.physicalShiftDown = false;
        this.physicalAltGrDown = false;
        this._capsKeyDown = false;

        this.renderProps = {
            colors: {
                background: GS.FIELDS.KEYBOARD.BACKGROUND,
                headerText: GS.FIELDS.KEYBOARD.HEADER_TEXT,
                displayBg: GS.FIELDS.KEYBOARD.DISPLAY_BG,
                displayText: GS.FIELDS.KEYBOARD.DISPLAY_TEXT,
                cursorColor: GS.FIELDS.KEYBOARD.CURSOR_COLOR,
                keyDefault: GS.FIELDS.KEYBOARD.KEY_DEFAULT,
                keyActive: GS.FIELDS.KEYBOARD.KEY_ACTIVE,
                keyText: GS.FIELDS.KEYBOARD.KEY_TEXT,
                specialKey: GS.FIELDS.KEYBOARD.SPECIAL_KEY,
                specialKeyActive: GS.FIELDS.KEYBOARD.SPECIAL_KEY_ACTIVE,
                deleteKey: GS.FIELDS.KEYBOARD.DELETE_KEY,
                deleteKeyActive: GS.FIELDS.KEYBOARD.DELETE_KEY_ACTIVE,
                shiftKey: GS.FIELDS.KEYBOARD.SHIFT_KEY,
                shiftKeyActive: GS.FIELDS.KEYBOARD.SHIFT_KEY_ACTIVE
            },
            startX: null,
            startY: null,
            endX: null,
            endY: null,
            buttons: [],
            displayArea: null
        };

        this._pressedKey = null;
        this._dragLastY = null;
        this._allSelected = false;
        /* A password: dots instead of the text. */
        this.secret = false;
    }

    _shown(text) {
        return this.secret ? '•'.repeat(text.length) : text;
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.KEYBOARD;
    }

    setTextColor(color = GS.FIELDS.KEYBOARD.DISPLAY_TEXT) {
        this.renderProps.colors.displayText = color;
        return this;
    }

    static get SHIFT_MAP() {
        return {
            '^': '°', '1': '!', '2': '"', '3': '§', '4': '$', '5': '%', '6': '&', '7': '/', '8': '(', '9': ')', '0': '=',
            'ß': '?', '´': '`', '+': '*', '#': "'", '<': '>', ',': ';', '.': ':', '-': '_'
        };
    }

    static get ALTGR_MAP() {
        return {
            '2': '²', '3': '³', '7': '{', '8': '[', '9': ']', '0': '}', 'ß': '\\',
            'q': '@', 'e': '€', '+': '~', '<': '|', 'm': 'µ'
        };
    }

    static get SPECIAL_LABELS() {
        return {
            BACKSPACE: '⌫', CLEAR: 'CLEAR', ENTER: 'ENTER ↵', CAPS: '⇪ CAPS', SHIFT: '⇧', SHIFT_R: '⇧ SHIFT',
            SPACE: '', ALTGR: 'AltGr', LEFT: '←', RIGHT: '→'
        };
    }

    get shiftActive() {
        return this.shiftOnce || this.physicalShiftDown;
    }

    get altGrActive() {
        return this.altGrOnce || this.physicalAltGrDown;
    }

    get isUpperCase() {
        return this.capsLock !== this.shiftActive;
    }

    _isLetter(ch) {
        return !(ch in HCWKeyboardField.SHIFT_MAP) && ch.toUpperCase().length === 1 && ch.toUpperCase() !== ch.toLowerCase();
    }

    _charFor(key) {
        if (this.altGrActive) return HCWKeyboardField.ALTGR_MAP[key] || null;
        if (this._isLetter(key)) return this.isUpperCase ? key.toUpperCase() : key.toLowerCase();
        return this.shiftActive ? (HCWKeyboardField.SHIFT_MAP[key] || key) : key;
    }

    _keyWeight(key) {
        return {
            BACKSPACE: 2, CLEAR: 1.5, CAPS: 1.75, SHIFT: 1.25, SHIFT_R: 2.75,
            SPACE: 7, ALTGR: 1.5, LEFT: 2, RIGHT: 2, ':': 1.25, '@': 1.25
        }[key] || (key === 'ENTER' ? null : 1);
    }

    _enterWeight(rowIndex) {
        return rowIndex === 1 ? 1.5 : 1.25;
    }

    _consumeModifiers() {
        this.shiftOnce = false;
        this.altGrOnce = false;
    }

    _syncCapsLock(capsLock) {
        if (capsLock === true || capsLock === false) this.capsLock = capsLock;
    }

    _insert(char) {
        this.value = this.value.slice(0, this.cursorPos) + char + this.value.slice(this.cursorPos);
        this.cursorPos += char.length;
    }

    setValue(val) {
        this.value = String(val);
        this.cursorPos = this.value.length;
        this._allSelected = false;
        this.updateFrame();
        return this;
    }

    /* Marks the whole value: the next character replaces it, an arrow key or a tap into the text keeps it. */
    selectAll() {
        this._allSelected = this.value.length > 0;
        this.updateFrame();
        return this;
    }

    _dropSelected() {
        if (!this._allSelected) return false;
        this._allSelected = false;
        this.value = '';
        this.cursorPos = 0;
        return true;
    }

    _handleInput(key, physical = null) {
        const KBD_ACTIONS = GLOBAL_TYPES.ACTIONS.KEYBOARD_UPDATES;
        let actionTriggered = KBD_ACTIONS.KEY_PRESSED;

        if (key === 'ENTER' || key === 'Enter') {
            actionTriggered = KBD_ACTIONS.ENTER_PRESSED;
        } else if (key === 'BACKSPACE' || key === 'Backspace') {
            actionTriggered = KBD_ACTIONS.BACKSPACE_PRESSED;
            if (!this._dropSelected() && this.cursorPos > 0) {
                this.value = this.value.slice(0, this.cursorPos - 1) + this.value.slice(this.cursorPos);
                this.cursorPos--;
            }
        } else if (key === 'CLEAR') {
            actionTriggered = KBD_ACTIONS.DELETE_ALL_PRESSED;
            this._allSelected = false;
            this.value = "";
            this.cursorPos = 0;
        } else if (key === 'Delete' || key === 'entf') {
            if (!this._dropSelected() && this.cursorPos < this.value.length) {
                this.value = this.value.slice(0, this.cursorPos) + this.value.slice(this.cursorPos + 1);
            }
        } else if (key === 'SPACE' || key === ' ') {
            actionTriggered = KBD_ACTIONS.SPACE_PRESSED;
            this._dropSelected();
            this.value = this.value.slice(0, this.cursorPos) + " " + this.value.slice(this.cursorPos);
            this.cursorPos++;
        } else if (key === 'SHIFT' || key === 'SHIFT_R') {
            this.shiftOnce = !this.shiftOnce;
        } else if (key === 'CAPS') {
            this.capsLock = !this.capsLock;
            this.shiftOnce = false;
        } else if (key === 'ALTGR') {
            this.altGrOnce = !this.altGrOnce;
        } else if (key === 'Shift' || key === 'CapsLock' || key === 'AltGraph') {
            return;
        } else if (key === 'ArrowLeft' || key === 'LEFT') {
            actionTriggered = KBD_ACTIONS.ARROW_LEFT_PRESSED;
            this.cursorPos = this._allSelected ? 0 : Math.max(0, this.cursorPos - 1);
            this._allSelected = false;
        } else if (key === 'ArrowRight' || key === 'RIGHT') {
            actionTriggered = KBD_ACTIONS.ARROW_RIGHT_PRESSED;
            this.cursorPos = Math.min(this.value.length, this.cursorPos + 1);
            this._allSelected = false;
        } else if ([...key].length === 1) {
            if (physical && (physical.metaKey || (physical.ctrlKey && !physical.altKey))) return;
            let char = key;
            if (physical) {
                if (this.altGrOnce) char = HCWKeyboardField.ALTGR_MAP[char.toLowerCase()] || char;
                else if (this.shiftOnce && !physical.shiftKey) {
                    char = this._isLetter(char)
                        ? (char === char.toUpperCase() ? char.toLowerCase() : char.toUpperCase())
                        : (HCWKeyboardField.SHIFT_MAP[char] || char);
                }
            } else if (key === ':' || key === '@') {
                char = key;
            } else {
                char = this._charFor(key);
            }
            if (char) {
                this._dropSelected();
                this._insert(char);
            }
            this._consumeModifiers();
        }

        this.emitAction(actionTriggered, {
            key: key,
            value: this.value,
            cursorPos: this.cursorPos,
            length: this.value.length
        });
    }

    _interaction(interaction) {
        if (interaction.type === 'mousedown') {
            const { mouseX, mouseY } = interaction;
            this._potentialClick = true;
            this._clickStartY = mouseY;

            const da = this.renderProps.displayArea;
            if (da && mouseX >= da.x && mouseX <= da.x + da.w && mouseY >= da.y && mouseY <= da.y + da.h) {
                this._allSelected = false;
                this._setCursorByClick(mouseX);
                this.updateFrame();
                return;
            }

            const hit = this._findHitButton(mouseX, mouseY);
            if (hit) {
                this._pressedKey = hit.key;
                this.updateFrame();
            }
        } else if (interaction.type === 'mousemove') {
            const { mouseX, mouseY } = interaction;
            if (this._potentialClick && Math.abs(mouseY - this._clickStartY) > 5) {
                this._potentialClick = false;
                this._pressedKey = null;
                this.updateFrame();
            }
        } else if (interaction.type === 'mouseup') {
            if (this._potentialClick && this._pressedKey) {
                this._handleInput(this._pressedKey);
            }

            this._potentialClick = false;
            this._pressedKey = null;
            this.updateFrame();
        } else if (interaction.type === 'keydown') {
            this.physicalShiftDown = interaction.key === 'Shift' || !!interaction.shiftKey;
            if (interaction.key === 'AltGraph') this.physicalAltGrDown = true;
            if (interaction.key === 'CapsLock') {
                if (!this._capsKeyDown) this.capsLock = !this.capsLock;
                this._capsKeyDown = true;
            } else this._syncCapsLock(interaction.capsLock);
            this._handleInput(interaction.key, interaction);
        } else if (interaction.type === 'keyup') {
            if (interaction.key === 'CapsLock') {
                if (interaction.capsLock === false || !this._capsKeyDown) this._syncCapsLock(interaction.capsLock);
                this._capsKeyDown = false;
            }
            if (interaction.key === 'AltGraph') this.physicalAltGrDown = false;
            if (interaction.key === 'Shift') this.physicalShiftDown = false;
            else if (interaction.shiftKey !== undefined) this.physicalShiftDown = !!interaction.shiftKey;
        }
    }

    _setCursorByClick(mouseX) {
        const da = this.renderProps.displayArea;
        if (!da) return;

        HCW.ctx.font = GS.FONTS.MONO_DISPLAY;
        const metrics = HCW.ctx.measureText(this._shown(this.value));
        let textStartX;

        if (metrics.width > da.w - 10) {
            textStartX = (da.x + da.w - 10) - metrics.width;
        } else {
            textStartX = da.x + 10;
        }

        let newCursorPos = this.value.length;

        for (let i = 0; i < this.value.length; i++) {
            const prefix = this._shown(this.value.slice(0, i + 1));
            const charRightEdge = textStartX + HCW.ctx.measureText(prefix).width;

            if (mouseX <= charRightEdge) {
                newCursorPos = i + 1;
                break;
            }
        }

        if (mouseX < textStartX) {
            newCursorPos = 0;
        }

        this.cursorPos = newCursorPos;
    }

    _findHitButton(x, y) {
        return this.renderProps.buttons.find(b =>
            x >= b.x && x <= b.x + b.w &&
            y >= b.y && y <= b.y + b.h
        );
    }

    render(contextwindow) {
        const { x, y, sx, sy } = contextwindow;

        const ctx = HCW.ctx;
        if (!ctx) return;

        ctx.fillStyle = this.renderProps.colors.background;
        ctx.fillRect(x, y, sx, sy);

        ctx.fillStyle = GS.FIELDS.KEYBOARD.HEADER_BG;
        ctx.fillRect(x, y, sx, this.headerHeight);

        ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
        ctx.fillRect(x, y + this.headerHeight - 2, sx, 2);

        ctx.fillStyle = this.renderProps.colors.headerText;
        ctx.font = GS.FONTS.HEADER;
        ctx.textAlign = "center";
        this._drawTitle(ctx, this.getLabel(), x + sx / 2, y + 18, sx - 8);
        ctx.textAlign = "start";

        const displayY = y + this.headerHeight + 4;
        const daX = x + 6;
        const daW = sx - 12;
        const daH = this.displayHeight;

        ctx.fillStyle = this.renderProps.colors.displayBg;
        ctx.fillRect(daX, displayY, daW, daH);
        ctx.strokeStyle = GS.FIELDS.KEYBOARD.DISPLAY_BORDER;
        ctx.lineWidth = 1;
        ctx.strokeRect(daX, displayY, daW, daH);

        this.renderProps.displayArea = { x: daX, y: displayY, w: daW, h: daH };

        ctx.fillStyle = this.renderProps.colors.displayText;
        ctx.font = GS.FONTS.MONO_DISPLAY;
        ctx.textAlign = "left";

        const textToDraw = this._shown(this.value);
        const metrics = ctx.measureText(textToDraw);
        const textY = displayY + 28;
        let cursorX;

        if (this._allSelected) {
            const markW = Math.min(metrics.width, daW - 12);
            const markX = metrics.width > sx - 25 ? x + sx - 12 - markW : x + 12;
            ctx.fillStyle = GS.FIELDS.KEYBOARD.SELECTION_BG;
            ctx.fillRect(markX - 2, displayY + 6, markW + 4, daH - 12);
            ctx.fillStyle = this.renderProps.colors.displayText;
        }

        if (metrics.width > sx - 25) {
            ctx.textAlign = "right";
            const textX = x + sx - 12;
            ctx.fillText(textToDraw, textX, textY);

            const prefixWidth = ctx.measureText(textToDraw.slice(0, this.cursorPos)).width;
            cursorX = (textX - metrics.width) + prefixWidth;
        } else {
            ctx.textAlign = "left";
            const textX = x + 12;
            ctx.fillText(textToDraw, textX, textY);

            const prefixWidth = ctx.measureText(textToDraw.slice(0, this.cursorPos)).width;
            cursorX = textX + prefixWidth;
        }

        ctx.beginPath();
        ctx.moveTo(cursorX, textY - 18);
        ctx.lineTo(cursorX, textY + 4);
        ctx.strokeStyle = this.renderProps.colors.cursorColor;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = "start";

        const gridY = displayY + this.displayHeight + 8;
        const gridH = sy - (gridY - y) - 6;
        const gridW = sx - 12;
        const gridX = x + 6;

        const rows = this.keys.length;
        const rowH = (gridH - ((rows - 1) * this.gap)) / rows;

        this.renderProps.buttons = [];
        const enterRects = [];

        this.keys.forEach((rowKeys, rowIndex) => {
            const rowY = gridY + (rowIndex * (rowH + this.gap));
            const weightOf = (k) => k === 'ENTER' ? this._enterWeight(rowIndex) : this._keyWeight(k);
            const totalKeyWeight = rowKeys.reduce((sum, k) => sum + weightOf(k), 0);
            const unitW = (gridW - ((rowKeys.length - 1) * this.gap)) / totalKeyWeight;
            let currentX = gridX;

            rowKeys.forEach((keyRaw) => {
                const colW = unitW * weightOf(keyRaw);
                const rect = { key: keyRaw, x: currentX, y: rowY, w: colW, h: rowH };
                this.renderProps.buttons.push(rect);
                currentX += colW + this.gap;

                if (keyRaw === 'ENTER') { enterRects.push(rect); return; }
                this._drawKey(ctx, rect);
            });
        });

        if (enterRects.length) this._drawEnter(ctx, enterRects);
        if (enterRects.length === 2) {
            const [top, bottom] = enterRects;
            const gapTop = top.y + top.h;
            bottom.h += bottom.y - gapTop;
            bottom.y = gapTop;
        }
    }

    _keyColors(key) {
        const C = this.renderProps.colors;
        const pressed = this._pressedKey === key || (key.startsWith('SHIFT') && this._pressedKey && this._pressedKey.startsWith('SHIFT'));
        let bg = C.keyDefault;
        let border = GS.FIELDS.KEYBOARD.BORDER_DEFAULT;

        if (key === 'BACKSPACE' || key === 'CLEAR') {
            bg = pressed ? C.deleteKeyActive : C.deleteKey;
            border = GS.FIELDS.KEYBOARD.BORDER_DELETE;
        } else if (key === 'SHIFT' || key === 'SHIFT_R') {
            bg = pressed ? GS.FIELDS.KEYBOARD.SHIFT_KEY_LOCKED : (this.shiftActive ? C.shiftKeyActive : C.shiftKey);
        } else if (key === 'CAPS') {
            bg = pressed ? GS.FIELDS.KEYBOARD.SHIFT_KEY_LOCKED : (this.capsLock ? GS.FIELDS.KEYBOARD.SHIFT_KEY_LOCKED : C.shiftKey);
            if (this.capsLock) border = GS.PALETTE.ACCENT_GREEN;
        } else if (key === 'ALTGR') {
            bg = pressed ? GS.FIELDS.KEYBOARD.SHIFT_KEY_LOCKED : (this.altGrActive ? C.shiftKeyActive : C.shiftKey);
        } else if (key === 'LEFT' || key === 'RIGHT') {
            bg = pressed ? C.keyActive : C.shiftKey;
        } else if (pressed) {
            bg = C.keyActive;
        }
        return { bg, border };
    }

    _drawKey(ctx, r) {
        const key = r.key;
        const { bg, border } = this._keyColors(key);
        ctx.fillStyle = bg;
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = border;
        ctx.lineWidth = 1;
        ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);

        const special = HCWKeyboardField.SPECIAL_LABELS[key];
        const cx = r.x + r.w / 2, cy = r.y + r.h / 2 + 5;
        ctx.textAlign = 'center';

        if (special !== undefined || key === ':' || key === '@') {
            const label = special !== undefined ? special : key;
            ctx.fillStyle = this.renderProps.colors.keyText;
            ctx.font = label.length > 1 ? GS.FONTS.SMALL_BOLD : GS.FONTS.LABEL;
            ctx.fillText(this._fit(ctx, label, r.w - 2), cx, cy);
            ctx.textAlign = 'start';
            return;
        }

        const now = this._charFor(key);
        ctx.fillStyle = now ? this.renderProps.colors.keyText : GS.PALETTE.TEXT_SECONDARY;
        ctx.font = GS.FONTS.LABEL;
        ctx.fillText(now || key, cx, cy);

        /* On a small key the corner characters would sit on the main one. */
        if (r.w < 34 && r.h < 44) { ctx.textAlign = 'start'; return; }

        ctx.font = GS.FONTS.TINY_BOLD;
        const shifted = HCWKeyboardField.SHIFT_MAP[key];
        if (shifted && !this.altGrActive) {
            ctx.fillStyle = GS.PALETTE.TEXT_SECONDARY;
            ctx.textAlign = 'left';
            ctx.fillText(this.shiftActive ? key : shifted, r.x + 5, r.y + 13);
        }
        const alt = HCWKeyboardField.ALTGR_MAP[key];
        if (alt && !this.altGrActive) {
            ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
            ctx.textAlign = 'right';
            ctx.fillText(alt, r.x + r.w - 5, r.y + r.h - 6);
        }
        ctx.textAlign = 'start';
    }

    _drawEnter(ctx, rects) {
        const C = this.renderProps.colors;
        const pressed = this._pressedKey === 'ENTER';
        const [top, bottom] = rects;
        const right = top.x + top.w;

        ctx.beginPath();
        if (bottom) {
            ctx.moveTo(top.x, top.y);
            ctx.lineTo(right, top.y);
            ctx.lineTo(right, bottom.y + bottom.h);
            ctx.lineTo(bottom.x, bottom.y + bottom.h);
            ctx.lineTo(bottom.x, top.y + top.h);
            ctx.lineTo(top.x, top.y + top.h);
            ctx.closePath();
        } else {
            ctx.rect(top.x, top.y, top.w, top.h);
        }
        ctx.fillStyle = pressed ? C.specialKeyActive : C.specialKey;
        ctx.fill();
        ctx.strokeStyle = GS.PALETTE.ACCENT_GREEN;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = GS.PALETTE.ACCENT_GREEN;
        ctx.font = GS.FONTS.SMALL_BOLD;
        ctx.textAlign = 'center';
        const label = HCWKeyboardField.SPECIAL_LABELS.ENTER;
        ctx.fillText(ctx.measureText(label).width > top.w - 4 ? '↵' : label, top.x + top.w / 2, top.y + top.h / 2 + 5);
        ctx.textAlign = 'start';
    }
}