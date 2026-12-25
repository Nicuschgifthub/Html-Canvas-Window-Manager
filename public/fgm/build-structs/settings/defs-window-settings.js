/*
 * Registers the "window-settings" builder: the settings menu shown when a
 * window is edited (label, location, colours, function/assignment and field
 * specific options for faders, encoders, colour maps, fixture sheet, …).
 */

_DEFS_STORE.add('window-settings', (input) => {
    const { targetContext, targetWindow } = input;
    const isMenu = targetContext.getLocationId().startsWith('0');
    const currentType = targetContext ? targetContext.getType() : '';

    const rawDefinitions = [
        {
            label: "Label",
            _onlyIf: () => !targetContext.panel,
            getValue: () => targetContext.getLabel(),
            getKeyboardValue: () => targetContext.getLabel(),
            setterFunction: (value) => targetContext.setUserLabel(value.trim()),
            isReadOnly: false,
            setterValueVerify: (newValue) => {
                const val = newValue.trim();
                if (val.length === 0) return { valid: false, infoText: "Label cannot be empty" };
                if (val.length > 20) return { valid: false, infoText: "Label cannot be longer than 20 chars" };
                return { valid: true, infoText: "" };
            }
        },
        {
            label: "Location ID",
            getValue: () => targetContext.getLocationId(),
            getKeyboardValue: () => targetContext.getLocationId(),
            setterFunction: (value) => {
                const old = targetContext.getLocationId();
                const assignment = FGMMapping.get(old);
                if (!FGMShowHandler.usedOnOtherScreen(old)) FGMMapping.moveLocation(old, value);
                else if (assignment) FGMMapping.set(value, JSON.parse(JSON.stringify(assignment)));
                targetContext.setLocationId(value);
                FGMMapping.refreshField(targetContext, true);
            },
            isReadOnly: isMenu,
            setterValueVerify: (newValue) => {
                const val = newValue.toString().trim();
                const pattern = /^[1-9]\.\d{3}$/;
                if (!pattern.test(val)) return { valid: false, infoText: "Format Error: Use X.XXX" };
                const exists = HCWDB.getContextFieldByLocationId(val);
                if (exists && exists !== targetContext) return { valid: false, infoText: `ID ${val} used by "${exists.getLabel()}"` };
                if (!exists && FGMShowHandler.usedLocationIds().has(val)) return { valid: false, infoText: `ID ${val} is used in another layout` };
                return { valid: true, infoText: "" };
            }
        },
        {
            label: "Page",
            getValue: () => FGMShowHandler.pageName(targetWindow.getPageId()),
            onPress: () => FGMWindowSettings.moveToPage(targetWindow)
        },
        {
            label: "Copy to page …",
            _onlyIf: () => !isMenu,
            getValue: () => (FGMWindowSettings._copied ? `✓ ${FGMShowHandler.pageName(FGMWindowSettings._copied.page)}` : 'choose'),
            onPress: () => FGMWindowSettings.copyToPage(targetWindow)
        },
        {
            label: "Function",
            _onlyIf: () => FGMMapping.isAssignable(targetContext),
            getValue: () => FGMMapping.describe(FGMMapping.get(targetContext.getLocationId())),
            onPress: () => FGMAssignPanel.chooseFor(targetContext)
        },
        {
            label: "Columns",
            _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.FIXTURE_SHEET,
            getValue: () => FGMFixtureSheet.describeGroups(targetContext),
            onPress: () => FGMFixtureSheet.chooseGroups(targetContext)
        },
        {
            label: "Values",
            _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.FIXTURE_SHEET,
            getValue: () => (FGMFixtureSheet.DISPLAY_MODES.find(m => m.value === (targetContext.getSheetOptions().display || 'auto')) || {}).label,
            onPress: () => FGMFixtureSheet.chooseDisplay(targetContext)
        },
        {
            label: "Lights",
            _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.FIXTURE_SHEET,
            getValue: () => FGMFixtureSheet.filterOf(targetContext).label,
            onPress: () => FGMFixtureSheet.nextFilter(targetContext)
        },
        {
            label: "Children",
            _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.FIXTURE_SHEET,
            _onlyIf: () => FGMFixtureSheet.hasChildren(),
            getValue: () => (targetContext.getSheetOptions().children ? 'Shown (101.1, 101.2 …)' : 'Hidden'),
            onPress: () => FGMFixtureSheet.toggleChildren(targetContext)
        },
        {
            label: "Update rate",
            _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.VIEWER_3D,
            getValue: () => FGMStageView.rateText(targetContext.updateRate),
            onPress: () => FGMStageView.chooseRate(targetContext)
        },
        {
            label: "Fader Value",
            _isNumeric: true,
            _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.FADER,
            getValue: () => targetContext.getDMX(),
            setterFunction: (v) => targetContext.setDMX(v)
        },
        {
            label: "Outer Value (V1)",
            _isNumeric: true,
            _forContextTypeOnly: [GLOBAL_TYPES.CONTEXT_FIELDS.ENCODER, GLOBAL_TYPES.CONTEXT_FIELDS.CUSTOM_WHEEL_ENCODER],
            getValue: () => targetContext.getV1_DMX(),
            setterFunction: (v) => targetContext.setDMX(v, targetContext.getV2_DMX())
        },
        {
            label: "Inner Value (V2)",
            _isNumeric: true,
            _forContextTypeOnly: [GLOBAL_TYPES.CONTEXT_FIELDS.ENCODER, GLOBAL_TYPES.CONTEXT_FIELDS.CUSTOM_WHEEL_ENCODER],
            getValue: () => targetContext.getV2_DMX(),
            setterFunction: (v) => targetContext.setDMX(targetContext.getV1_DMX(), v)
        },
        { label: "Hue", _isNumeric: true, _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.COLOR_MAP_INPUT, getValue: () => targetContext.getH_DMX(), setterFunction: (v) => { targetContext.setH_DMX(v); targetContext._trigger(); } },
        { label: "Saturation", _isNumeric: true, _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.COLOR_MAP_INPUT, getValue: () => targetContext.getS_DMX(), setterFunction: (v) => { targetContext.setS_DMX(v); targetContext._trigger(); } },
        { label: "Brightness (V)", _isNumeric: true, _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.COLOR_MAP_INPUT, getValue: () => targetContext.getV_DMX(), setterFunction: (v) => { targetContext.setV_DMX(v); targetContext._trigger(); } },
        { label: "Red", _isNumeric: true, _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.COLOR_MAP_INPUT, getValue: () => targetContext.getColors().r, setterFunction: (v) => { targetContext.setColor({ r: v }); targetContext._trigger(); } },
        { label: "Green", _isNumeric: true, _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.COLOR_MAP_INPUT, getValue: () => targetContext.getColors().g, setterFunction: (v) => { targetContext.setColor({ g: v }); targetContext._trigger(); } },
        { label: "Blue", _isNumeric: true, _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.COLOR_MAP_INPUT, getValue: () => targetContext.getColors().b, setterFunction: (v) => { targetContext.setColor({ b: v }); targetContext._trigger(); } },
        { label: "White LED", _isNumeric: true, _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.COLOR_MAP_INPUT, getValue: () => targetContext.getColors().white, setterFunction: (v) => { targetContext.setColor({ white: v }); targetContext._trigger(); } },
        { label: "Amber LED", _isNumeric: true, _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.COLOR_MAP_INPUT, getValue: () => targetContext.getColors().amber, setterFunction: (v) => { targetContext.setColor({ amber: v }); targetContext._trigger(); } },
        { label: "UV LED", _isNumeric: true, _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.COLOR_MAP_INPUT, getValue: () => targetContext.getColors().uv, setterFunction: (v) => { targetContext.setColor({ uv: v }); targetContext._trigger(); } },
        {
            label: "Pan Value (DMX)",
            _isNumeric: true,
            _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.XY_PAD,
            getValue: () => targetContext.getPanDMX(),
            setterFunction: (v) => {
                const normPan = Math.max(0, Math.min(255, parseFloat(v) || 0)) / 255;
                targetContext.setPanTilt(normPan, targetContext.tilt);
            }
        },
        {
            label: "Tilt Value (DMX)",
            _isNumeric: true,
            _forContextTypeOnly: GLOBAL_TYPES.CONTEXT_FIELDS.XY_PAD,
            getValue: () => targetContext.getTiltDMX(),
            setterFunction: (v) => {
                const normTilt = Math.max(0, Math.min(255, parseFloat(v) || 0)) / 255;
                targetContext.setPanTilt(targetContext.pan, normTilt);
            }
        },
        {
            label: "Type",
            getValue: () => currentType,
            getKeyboardValue: () => currentType,
            isReadOnly: true
        }
    ];

    return rawDefinitions;
});
