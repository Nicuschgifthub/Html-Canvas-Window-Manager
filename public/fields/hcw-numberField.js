/*
 * HCWNumberField: on-screen numeric keypad field with display box and cursor.
 */

class HCWNumberField extends HCWBaseField {
    constructor(label = 'Numpad') {
        super(label);
        this.className = 'HCWNumberField';
        this._insertClassKeyword();

        this.type = 'numpad';

        this.value = "";
        this.cursorPos = 0;

        this.headerHeight = 30;
        this.displayHeight = 40;
        this.gap = 4;

        /* Set when the numpad asks for a value instead of the keyboard (FGMKeyboardInteraction). */
        this.asKeyboard = false;
        this.anyText = false;
        this.allSelected = false;
        this.keys = HCWNumberField.LAYOUTS.number;

        this.physicalShiftDown = false;

        this.renderProps = {
            colors: {
                background: GS.FIELDS.NUMBER_KEYPAD.BACKGROUND,
                headerText: GS.FIELDS.NUMBER_KEYPAD.HEADER_TEXT,
                displayBg: GS.FIELDS.NUMBER_KEYPAD.DISPLAY_BG,
                displayText: GS.FIELDS.NUMBER_KEYPAD.DISPLAY_TEXT,
                cursorColor: GS.FIELDS.NUMBER_KEYPAD.CURSOR_COLOR,
                keyDefault: GS.FIELDS.NUMBER_KEYPAD.KEY_DEFAULT,
                keyActive: GS.FIELDS.NUMBER_KEYPAD.KEY_ACTIVE,
                keyText: GS.FIELDS.NUMBER_KEYPAD.KEY_TEXT,
                enterKey: GS.FIELDS.NUMBER_KEYPAD.ENTER_KEY,
                enterKeyActive: GS.FIELDS.NUMBER_KEYPAD.ENTER_KEY_ACTIVE
            },
            startX: null,
            startY: null,
            endX: null,
            endY: null,
            buttons: [],
            displayArea: null
        };

        this._pressedKey = null;
    }

    static get LAYOUTS() {
        const digits = [['7', '8', '9'], ['4', '5', '6'], ['1', '2', '3']];
        return {
            number: [...digits, ['.', '0', '-'], ['<=', 'C', 'ENTER'], ['<', '>']],
            lights: [...digits, ['+', '0', '-'], ['THRU'], ['<=', 'C', 'ENTER'], ['<', '>']],
            times: [...digits, ['.', '0', 'THRU'], ['<=', 'C', 'ENTER'], ['<', '>']]
        };
    }

    getType() {
        return GLOBAL_TYPES.CONTEXT_FIELDS.NUMBER_KEYPAD;
    }

    setKeys(layout) {
        this.keys = HCWNumberField.LAYOUTS[layout] || HCWNumberField.LAYOUTS.number;
        this.anyText = layout === 'lights' || layout === 'times';
        this.asKeyboard = true;
        return this;
    }

    /* The next key replaces the whole value. */
    selectAll() {
        this.allSelected = this.value.length > 0;
        return this;
    }

    setTextColor(color) {
        this.renderProps.colors.displayText = color;
        this.updateFrame();
        return this;
    }

    setValue(val) {
        this.value = String(val);
        this.cursorPos = this.value.length;
        this.updateFrame();
        return this;
    }

    _handleInput(key) {
        const K = GLOBAL_TYPES.ACTIONS.KEYBOARD_UPDATES;
        const NUM_ACTIONS = this.asKeyboard ? {
            KEY_PRESSED: K.KEY_PRESSED, ENTER_PRESSED: K.ENTER_PRESSED, CLEAR_PRESSED: K.DELETE_ALL_PRESSED,
            BACKSPACE_PRESSED: K.BACKSPACE_PRESSED, ARROW_LEFT_PRESSED: K.ARROW_LEFT_PRESSED, ARROW_RIGHT_PRESSED: K.ARROW_RIGHT_PRESSED
        } : GLOBAL_TYPES.ACTIONS.NUMPAD_UPDATES;
        const char = key === 'THRU' ? ' Thru ' : key === ',' && !this.anyText ? '.' : key;
        const types = key === 'THRU' || /^[0-9.-]$/.test(char) || (this.anyText && key.length === 1 && !['<', '>', 'C'].includes(key));
        const moves = { ArrowLeft: 0, '<': 0, ArrowRight: this.value.length, '>': this.value.length }[key];
        if (this.allSelected && (types || moves !== undefined || ['C', '<=', 'Backspace', 'Delete'].includes(key))) {
            this.allSelected = false;
            if (moves === undefined) this.value = '';
            this.cursorPos = moves === undefined ? 0 : moves;
        }
        let actionTriggered = NUM_ACTIONS.KEY_PRESSED;

        if (key === 'ENTER' || key === 'Enter') {
            actionTriggered = NUM_ACTIONS.ENTER_PRESSED;
        } else if (key === 'C') {
            actionTriggered = NUM_ACTIONS.CLEAR_PRESSED;
            this.value = "";
            this.cursorPos = 0;
        } else if (key === '<=' || key === 'Backspace') {
            actionTriggered = NUM_ACTIONS.BACKSPACE_PRESSED;
            if (this.cursorPos > 0) {
                this.value = this.value.slice(0, this.cursorPos - 1) + this.value.slice(this.cursorPos);
                this.cursorPos--;
            }
        } else if (key === 'ArrowLeft' || key === '<') {
            actionTriggered = NUM_ACTIONS.ARROW_LEFT_PRESSED;
            this.cursorPos = Math.max(0, this.cursorPos - 1);
        } else if (key === 'ArrowRight' || key === '>') {
            actionTriggered = NUM_ACTIONS.ARROW_RIGHT_PRESSED;
            this.cursorPos = Math.min(this.value.length, this.cursorPos + 1);
        } else if (types) {
            this.value = this.value.slice(0, this.cursorPos) + char + this.value.slice(this.cursorPos);
            this.cursorPos += char.length;
        }

        this.emitAction(actionTriggered, {
            key: key,
            value: this.value,
            cursorPos: this.cursorPos
        });

        this.updateFrame();
    }

    _interaction(interaction) {
        if (interaction.type === 'mousedown') {
            const { mouseX, mouseY } = interaction;
            this._potentialClick = true;
            this._clickStartY = mouseY;

            const da = this.renderProps.displayArea;
            if (da && mouseX >= da.x && mouseX <= da.x + da.w && mouseY >= da.y && mouseY <= da.y + da.h) {
                this.allSelected = false;
                this._setCursorByClick(mouseX);
                this.updateFrame();
                return;
            }

            const hit = this._findHitButton(mouseX, mouseY);
            if (hit) {
                this._pressedKey = hit.key;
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
            this._handleInput(interaction.key);
        }
    }

    _setCursorByClick(mouseX) {
        const da = this.renderProps.displayArea;
        if (!da) return;

        HCW.ctx.font = GS.FONTS.MONO_DISPLAY;
        const metrics = HCW.ctx.measureText(this.value);
        const textX = da.x + da.w - 15;
        const textStartX = textX - metrics.width;

        let newCursorPos = this.value.length;
        for (let i = 0; i < this.value.length; i++) {
            const prefix = this.value.slice(0, i + 1);
            const charRightEdge = textStartX + HCW.ctx.measureText(prefix).width;
            if (mouseX <= charRightEdge) {
                newCursorPos = i + 1;
                break;
            }
        }

        if (mouseX < textStartX) newCursorPos = 0;
        this.cursorPos = newCursorPos;
    }

    _findHitButton(x, y) {
        return this.renderProps.buttons.find(b =>
            x >= b.x && x <= b.x + b.w &&
            y >= b.y && y <= b.y + b.h
        );
    }

    render(contextwindow) {
        const ctx = HCW.ctx;
        if (!ctx) return;

        const { x, y, sx, sy } = contextwindow;

        ctx.fillStyle = this.renderProps.colors.background;
        ctx.fillRect(x, y, sx, sy);

        ctx.fillStyle = GS.FIELDS.NUMBER_KEYPAD.HEADER_BG;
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
        ctx.strokeStyle = GS.FIELDS.NUMBER_KEYPAD.DISPLAY_BORDER;
        ctx.lineWidth = 1;
        ctx.strokeRect(daX, displayY, daW, daH);

        this.renderProps.displayArea = { x: daX, y: displayY, w: daW, h: daH };

        ctx.fillStyle = this.renderProps.colors.displayText;
        ctx.font = GS.FONTS.MONO_DISPLAY;
        ctx.textAlign = "right";

        const textX = x + sx - 15;
        const textY = displayY + 28;
        if (this.allSelected) {
            const w = Math.min(daW - 10, ctx.measureText(this.value).width);
            ctx.fillStyle = GS.PALETTE.KEY_SPECIAL;
            ctx.fillRect(textX - w - 3, displayY + 6, w + 6, daH - 12);
            ctx.fillStyle = this.renderProps.colors.displayText;
        }
        ctx.fillText(this.value, textX, textY);

        const fullTextWidth = ctx.measureText(this.value).width;
        const prefixWidth = ctx.measureText(this.value.slice(0, this.cursorPos)).width;
        const cursorX = (textX - fullTextWidth) + prefixWidth;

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
            const cols = rowKeys.length;
            const colW = (gridW - ((cols - 1) * this.gap)) / cols;

            rowKeys.forEach((key, colIndex) => {
                const btnX = gridX + (colIndex * (colW + this.gap));
                let bg = (key === 'ENTER') ? this.renderProps.colors.enterKey : this.renderProps.colors.keyDefault;
                let borderColor = GS.FIELDS.NUMBER_KEYPAD.BORDER_DEFAULT;

                if (key === 'ENTER' || key === 'Please') {
                    bg = this.renderProps.colors.enterKey;
                    borderColor = GS.PALETTE.ACCENT_GREEN;
                } else if (key === 'CLR' || key === '<=') {
                    bg = GS.PALETTE.KEY_DELETE;
                    borderColor = GS.FIELDS.NUMBER_KEYPAD.BORDER_DELETE;
                }

                if (this._pressedKey === key) {
                    bg = (key === 'ENTER') ? this.renderProps.colors.enterKeyActive : this.renderProps.colors.keyActive;
                }

                ctx.fillStyle = bg;
                ctx.fillRect(btnX, rowY, colW, rowH);

                ctx.strokeStyle = borderColor;
                ctx.lineWidth = 1;
                ctx.strokeRect(btnX + 0.5, rowY + 0.5, colW - 1, rowH - 1);

                ctx.fillStyle = (key === 'ENTER') ? GS.PALETTE.ACCENT_GREEN : this.renderProps.colors.keyText;
                ctx.font = (key === 'ENTER') ? GS.FONTS.TITLE : GS.FONTS.HEADER;
                ctx.textAlign = "center";
                ctx.fillText({ '<=': '⌫', '<': '←', '>': '→' }[key] || key, btnX + (colW / 2), rowY + (rowH / 2) + 6);

                this.renderProps.buttons.push({ key, x: btnX, y: rowY, w: colW, h: rowH });
            });
        });
    }
}