/*
 * FGMEvents: connects canvas events (background clicks, box drags, window
 * changes, field actions) to the FGM logic, e.g. creating windows, cancelling
 * armed actions and sending field actions as commands.
 */

class FGMEvents {
    static backgroundClicked(data) {
        console.log("BG click");

        if (typeof FGMPools !== 'undefined' && FGMPools.armed) FGMPools.disarm();

        if (GlobalInterrupter.hasEventWaiting(GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED)) {
            GlobalInterrupter.resolveEvent(GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED, data);
            console.log(`%c Interrupted >> Action "${GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED}" handled by waiter.`, 'color: #ffcc00; font-style: italic;');
            return;
        }
    }

    static backgroundBoxDrag(data) {
        console.log("BG Box Drag");

        if (GlobalInterrupter.hasEventWaiting(GLOBAL_TYPES.ACTIONS.BACKGROUND_DRAG)) {
            GlobalInterrupter.resolveEvent(GLOBAL_TYPES.ACTIONS.BACKGROUND_DRAG, data);
            console.log(`%c Interrupted >> Action "${GLOBAL_TYPES.ACTIONS.BACKGROUND_DRAG}" handled by waiter.`, 'color: #ffcc00; font-style: italic;');
            return;
        }

        FGMWindowManager.createNewWindowByUserInput(data);
    }

    static onRenderUpdate() {
    }

    static onWindowChange(type, data = {}) {
        console.log(type, data);
    }

    static onAction(type, data = {}) {
        console.log("Action");

        if (GlobalInterrupter.hasEventWaiting(type)) {
            GlobalInterrupter.resolveEvent(type, data);
            console.log(`%c Interrupted >> Action "${type}" handled by waiter.`, 'color: #ffcc00; font-style: italic;');
            return;
        }

        if (type == GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED) {
            FGMWindowSettings.windowEdgeClicked(data.window);
            return;
        }

        if (!data.fieldClass) {
            console.warn("Event Action without fieldClass:", type, data);
            return;
        }

        if (data.fieldClass.panel) {
            FGMPanels.pressed(data.fieldClass, type, data);
            return;
        }

        if (type === GLOBAL_TYPES.ACTIONS.FADER_BUTTON) {
            FGMMapping.faderButton(data.fieldClass, data.key, data.down);
            return;
        }

        if (type === GLOBAL_TYPES.ACTIONS.PRESET_HOLD) {
            const { _poolSlot: slot, _pageChangeTo: page } = data.presetData;
            ConsoleLink.command(slot ? `Pool ${slot.pool} ${Number(slot.slot)} edit` : `Page ${Number(page)} label`);
            return;
        }

        const SHEET = GLOBAL_TYPES.ACTIONS.FIXTURE_SHEET_UPDATES;
        if (type === SHEET.CELL_PRESS || type === SHEET.HEADER_PRESS || type === SHEET.FILTER_PRESS) {
            FGMFixtureSheet.pressed(data.fieldClass, type, data);
            return;
        }

        const field = data.fieldClass;
        const keyword = field.getKeyword();
        const location = field.getLocationId();

        let commandString = "";

        switch (type) {
            case GLOBAL_TYPES.ACTIONS.FADER_VALUE_UPDATE:
                commandString = `${keyword} ${location} At byte ${data.byte}`;
                break;

            case GLOBAL_TYPES.ACTIONS.ENCODER_VALUE_UPDATE:
                commandString = `${keyword} ${location} At outer ${data.outer.byte} inner ${data.inner.byte}`;
                break;

            case GLOBAL_TYPES.ACTIONS.PRESET_PRESS:
                const childKw = field.address.childKeyword || 'Preset';
                commandString = `${keyword} ${location} ${childKw} ${data.preset.getId()}`;
                break;

            case GLOBAL_TYPES.ACTIONS.COLOR_FIELD_UPDATE:
                const c = data.colors;
                commandString = `${keyword} ${location} At r ${c.r} g ${c.g} b ${c.b} w ${c.white || 0} a ${c.amber || 0} u ${c.uv || 0}`;
                break;

            case GLOBAL_TYPES.ACTIONS.KEYBOARD_UPDATES.ENTER_PRESSED:
                commandString = `${keyword} ${location} Enter '${data.value}'`;
                break;

            case GLOBAL_TYPES.ACTIONS.NUMPAD_UPDATES.ENTER_PRESSED:
                commandString = `${keyword} ${location} Enter '${data.value}'`;
                break;

            case GLOBAL_TYPES.ACTIONS.TABLE_UPDATES.CELL_PRESS:
                commandString = `${keyword} ${location} Press Row ${data.rowIndex} Index ${data.colIndex} Value '${data.value}'`;
                break;

            case GLOBAL_TYPES.ACTIONS.TABLE_UPDATES.CELL_DELETE:
                commandString = `${keyword} ${location} Delete Row ${data.rowIndex}`;
                break;

            case GLOBAL_TYPES.ACTIONS.TABLE_UPDATES.CELL_ADD:
                commandString = `${keyword} ${location} Add`;
                break;

            case GLOBAL_TYPES.ACTIONS.SEARCH_UPDATES.RESULT_PRESS:
                commandString = `${keyword} ${location} Load Result '${data.name}'`;
                break;

            case GLOBAL_TYPES.ACTIONS.SEARCH_UPDATES.SEARCH_BAR_PRESS:
                commandString = `${keyword} ${location} Focus '${data.searchValue}'`;
                break;

            case GLOBAL_TYPES.ACTIONS.CUSTOM_ENCODER_VALUE_UPDATE:
                commandString = `${keyword} ${location} At outer ${data.outer.byte} inner ${data.inner.byte}`;
                break;

            case GLOBAL_TYPES.ACTIONS.XY_PAD_UPDATE:
                commandString = `${keyword} ${location} At pan ${data.panDMX} tilt ${data.tiltDMX}`;
                break;

            case GLOBAL_TYPES.ACTIONS.FIXTURE_SHEET_UPDATES.ROW_PRESS:
                commandString = `${keyword} ${location} Press Row ${data.rowId}`;
                break;

            case 'ACTION_SEQUENCE_EDITOR_UPDATE':
                commandString = `${keyword} ${location} Update`;
                break;

            case GLOBAL_TYPES.ACTIONS.KEYBOARD_UPDATES.KEY_PRESSED:
            case GLOBAL_TYPES.ACTIONS.NUMPAD_UPDATES.KEY_PRESSED:
                break;

            default:
                commandString = `[UNMAPPED] ${keyword} ${location} Action: ${type}`;
                console.log("Raw Data:", data);
                break;
        }

        commandString += ` <UserAction>`;

        if (commandString) {
            console.log(`%c CMD >> ${commandString}`, 'background: #222; color: #bada55; font-size: 12px; padding: 2px 5px; border-radius: 2px;');
        }

        FGMCommandEngine.command(commandString);
    }
}