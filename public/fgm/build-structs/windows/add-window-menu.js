/*
 * Registers the "window-add-menu" builder: the preset buttons offered when the
 * user adds a new window (one per available window/field type).
 */

_DEFS_STORE.add('window-add-menu', () => {
    const windowTypes = [
        { label: "Fader", key: "fader" },
        { label: "Encoder", key: "encoder" },
        { label: "Pan / Tilt Pad", key: "xyPad" },
        { label: "Gobo / Color Wheel", key: "customEncoder" },
        { label: "Color Picker", key: "colorMap" },
        { label: "Presets", key: "presetGroup" },
        { label: "Sequence", key: "sequenceEditor" },
        { label: "Fixture Sheet", key: "fixtureSheet" },
        { label: "Fixture Viewer", key: "fixtureViewer" },
        { label: "Effect Engine", key: "effectEngine" },
        { label: "Command Line", key: "commandLine" },
        { label: "3D Stage View", key: "viewer3D" },
        { label: "Patch", key: "panelPatch" },
        { label: "Assignments", key: "panelAssign" },
        { label: "Fixture Types", key: "panelTypes" },
        { label: "DMX Universe", key: "panelUniverse" },
        { label: "Output & Network", key: "network" },
        { label: "Inputs (MIDI, OSC …)", key: "panelInputs" },
        { label: "Show Settings", key: "panelShow" },
        { label: "Page Menu", key: "pageMenu" },
        { label: "Config Menu", key: "settingsMenu" }
    ];

    const windowMenu = new HCWPresetField("Add Window")
        .setLocationId(GC.CONTEXT_FIELDS.ADD_WINDOW_MENU.LOCATION_ID)
        .addPresets(
            ...windowTypes.map(type =>
                new HCWPreset()
                    .setLabel(type.label)
                    .setDefaultColor(type.internalOnly ? GS.FIELDS.PRESETS.GRAY : GS.FIELDS.PRESETS.DEFAULT_COLOR)
                    .setData({ _contextAdd: type.key })
            )
        );

    return new HCWWindow({ x: 100, y: 0, sx: 400, sy: 500 })
        .setTouchZoneColor(GLOBAL_STYLES.FIELDS_GLOBAL.TEMP_TOUCH_ZONE_COLOR)
        .setPageId(GLOBAL_CORE.DEFS.PAGES.EMPTY)
        .setMinSizes(GLOBAL_CORE.DEFS.WINDOW.SIZE.MIN_SIZEXY, GLOBAL_CORE.DEFS.WINDOW.SIZE.MIN_SIZEXY)
        .setId(GC.CONTEXT_FIELDS.ADD_WINDOW_MENU.ID)
        .setContextField(windowMenu);
});