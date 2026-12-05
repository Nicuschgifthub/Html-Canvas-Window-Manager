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
        this.shiftMode = 'off';

        this.headerHeight = 30;
        this.displayHeight = 40;
        this.gap = 4;

        this.keys = [
            ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'ß'],
            ['Q', 'W', 'E', 'R', 'T', 'Z', 'U', 'I', 'O', 'P', 'Ü'],
            ['CAPS', 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'Ö', 'Ä'],
            ['SHIFT', 'Y', 'X', 'C', 'V', 'B', 'N', 'M', ',', '.', ':', '-'],
            ['DELETE', '<=', 'SPACE', '<', '>', 'ENTER']
        ];

        this.physicalShiftDown = false;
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
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.KEYBOARD;
    }

    setTextColor(color = GS.FIELDS.KEYBOARD.DISPLAY_TEXT) {
        this.renderProps.colors.displayText = color;
        return this;
    }

    get isUpperCase() {
        if (this.shiftMode === 'lock') return !this.physicalShiftDown;
        return this.shiftMode === 'once' || this.physicalShiftDown;
    }

    _keyWeight(key) {
        return {
            SPACE: 3, DELETE: 1.5, ENTER: 1.5, SHIFT: 1.5, CAPS: 1.5, '<': 0.7, '>': 0.7
        }[key] || 1;
    }

    _syncCapsLock(capsLock) {
        if (capsLock === true) this.shiftMode = 'lock';
        else if (capsLock === false && this.shiftMode === 'lock') this.shiftMode = 'off';
    }

    _insert(char) {
        this.value = this.value.slice(0, this.cursorPos) + char + this.value.slice(this.cursorPos);
        this.cursorPos += char.length;
    }

    setValue(val) {
        this.value = String(val);
        this.cursorPos = this.value.length;
        this.updateFrame();
        return this;
    }

    _handleInput(key, physical = null) {
        const KBD_ACTIONS = GLOBAL_TYPES.ACTIONS.KEYBOARD_UPDATES;
        let actionTriggered = KBD_ACTIONS.KEY_PRESSED;

        if (key === 'ENTER' || key === 'Enter') {
            actionTriggered = KBD_ACTIONS.ENTER_PRESSED;
        } else if (key === '<=' || key === 'Backspace') {
            actionTriggered = KBD_ACTIONS.BACKSPACE_PRESSED;
            if (this.cursorPos > 0) {
                this.value = this.value.slice(0, this.cursorPos - 1) + this.value.slice(this.cursorPos);
                this.cursorPos--;
            }
        } else if (key === 'DELETE') {
            actionTriggered = KBD_ACTIONS.DELETE_ALL_PRESSED;
            this.value = "";
            this.cursorPos = 0;
        } else if (key === 'Delete' || key === 'entf') {
            if (this.cursorPos < this.value.length) {
                this.value = this.value.slice(0, this.cursorPos) + this.value.slice(this.cursorPos + 1);
            }
        } else if (key === 'SPACE' || key === ' ') {
            actionTriggered = KBD_ACTIONS.SPACE_PRESSED;
            this.value = this.value.slice(0, this.cursorPos) + " " + this.value.slice(this.cursorPos);
            this.cursorPos++;
        } else if (key === 'SHIFT') {
            this.shiftMode = this.shiftMode === 'off' ? 'once' : 'off';
        } else if (key === 'CAPS') {
            this.shiftMode = this.shiftMode === 'lock' ? 'off' : 'lock';
        } else if (key === 'Shift' || key === 'CapsLock') {
            return;
        } else if (key === 'ArrowLeft' || key === '<') {
            actionTriggered = KBD_ACTIONS.ARROW_LEFT_PRESSED;
            this.cursorPos = Math.max(0, this.cursorPos - 1);
        } else if (key === 'ArrowRight' || key === '>') {
            actionTriggered = KBD_ACTIONS.ARROW_RIGHT_PRESSED;
            this.cursorPos = Math.min(this.value.length, this.cursorPos + 1);
        } else if (key.length === 1) {
            if (physical && (physical.ctrlKey || physical.metaKey)) return;
            let char = key;
            if (physical) {
                if (this.shiftMode === 'once') char = char.toUpperCase();
            } else {
                char = this.isUpperCase ? char.toUpperCase() : char.toLowerCase();
            }
            this._insert(char);
            if (this.shiftMode === 'once') this.shiftMode = 'off';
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
            if (interaction.key === 'CapsLock') {
                if (!this._capsKeyDown) this.shiftMode = this.shiftMode === 'lock' ? 'off' : 'lock';
                this._capsKeyDown = true;
            } else this._syncCapsLock(interaction.capsLock);
            this._handleInput(interaction.key, interaction);
        } else if (interaction.type === 'keyup') {
            if (interaction.key === 'CapsLock') {
                if (interaction.capsLock === false || !this._capsKeyDown) this._syncCapsLock(interaction.capsLock);
                this._capsKeyDown = false;
            }
            if (interaction.key === 'Shift') this.physicalShiftDown = false;
            else if (interaction.shiftKey !== undefined) this.physicalShiftDown = !!interaction.shiftKey;
        }
    }

    _setCursorByClick(mouseX) {
        const da = this.renderProps.displayArea;
        if (!da) return;

        HCW.ctx.font = GS.FONTS.MONO_DISPLAY;
        const metrics = HCW.ctx.measureText(this.value);
        let textStartX;

        if (metrics.width > da.w - 10) {
            textStartX = (da.x + da.w - 10) - metrics.width;
        } else {
            textStartX = da.x + 10;
        }

        let newCursorPos = this.value.length;

        for (let i = 0; i < this.value.length; i++) {
            const prefix = this.value.slice(0, i + 1);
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
        ctx.fillText(this.getLabel(), x + (sx / 2), y + 18);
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

        let textToDraw = this.value;
        const metrics = ctx.measureText(textToDraw);
        const textY = displayY + 28;
        let cursorX;

        if (metrics.width > sx - 25) {
            ctx.textAlign = "right";
            const textX = x + sx - 12;
            ctx.fillText(textToDraw, textX, textY);

            const prefixWidth = ctx.measureText(this.value.slice(0, this.cursorPos)).width;
            cursorX = (textX - metrics.width) + prefixWidth;
        } else {
            ctx.textAlign = "left";
            const textX = x + 12;
            ctx.fillText(textToDraw, textX, textY);

            const prefixWidth = ctx.measureText(this.value.slice(0, this.cursorPos)).width;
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

        this.keys.forEach((rowKeys, rowIndex) => {
            const rowY = gridY + (rowIndex * (rowH + this.gap));

            const totalKeyWeight = rowKeys.reduce((sum, k) => sum + this._keyWeight(k), 0);

            const unitW = (gridW - ((rowKeys.length - 1) * this.gap)) / totalKeyWeight;
            let currentX = gridX;

            rowKeys.forEach((keyRaw) => {
                const colW = unitW * this._keyWeight(keyRaw);

                let displayLabel = keyRaw;
                if (!this.isUpperCase && keyRaw.length === 1) {
                    displayLabel = keyRaw.toLowerCase();
                }

                let bg = this.renderProps.colors.keyDefault;
                let borderColor = GS.FIELDS.KEYBOARD.BORDER_DEFAULT;

                if (keyRaw === 'ENTER') {
                    bg = this.renderProps.colors.specialKey;
                    borderColor = GS.PALETTE.ACCENT_GREEN;
                } else if (keyRaw === 'DELETE' || keyRaw === '<=') {
                    bg = this.renderProps.colors.deleteKey;
                    borderColor = GS.FIELDS.KEYBOARD.BORDER_DELETE;
                } else if (keyRaw === 'SHIFT') {
                    bg = (this.shiftMode === 'once' || this.physicalShiftDown) ? this.renderProps.colors.shiftKeyActive : this.renderProps.colors.shiftKey;
                } else if (keyRaw === 'CAPS') {
                    bg = this.shiftMode === 'lock' ? GS.FIELDS.KEYBOARD.SHIFT_KEY_LOCKED : this.renderProps.colors.shiftKey;
                    if (this.shiftMode === 'lock') borderColor = GS.PALETTE.ACCENT_GREEN;
                }

                if (this._pressedKey === keyRaw) {
                    if (keyRaw === 'ENTER') bg = this.renderProps.colors.specialKeyActive;
                    else if (keyRaw === 'DELETE' || keyRaw === '<=') bg = this.renderProps.colors.deleteKeyActive;
                    else if (keyRaw === 'SHIFT' || keyRaw === 'CAPS') bg = GS.FIELDS.KEYBOARD.SHIFT_KEY_LOCKED;
                    else bg = this.renderProps.colors.keyActive;
                }

                ctx.fillStyle = bg;
                ctx.fillRect(currentX, rowY, colW, rowH);

                ctx.strokeStyle = borderColor;
                ctx.lineWidth = 1;
                ctx.strokeRect(currentX + 0.5, rowY + 0.5, colW - 1, rowH - 1);

                ctx.fillStyle = (keyRaw === 'ENTER') ? GS.PALETTE.ACCENT_GREEN : this.renderProps.colors.keyText;
                ctx.font = (displayLabel.length > 1) ? GS.FONTS.SMALL_BOLD : GS.FONTS.LABEL;
                ctx.textAlign = "center";
                ctx.fillText(displayLabel, currentX + (colW / 2), rowY + (rowH / 2) + 5);
                ctx.textAlign = "start";

                this.renderProps.buttons.push({
                    key: keyRaw,
                    x: currentX,
                    y: rowY,
                    w: colW,
                    h: rowH
                });

                currentX += colW + this.gap;
            });
        });
    }
}