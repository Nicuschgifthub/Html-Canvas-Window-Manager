/*
 * Registers the "window-config-menu" builder: the buttons of the config menu
 * window (patch, assign, library, output, show …).
 */

_DEFS_STORE.add('window-config-menu', () => {
    const settingsMenu = new HCWPresetField("Config")
        .setLocationId(GC.CONTEXT_FIELDS.SETTINGS_MENU.LOCATION_ID)
        .addPresets(
            new HCWPreset().setLabel("Patch").setDefaultColor(GS.FIELDS.PRESETS.DEFAULT_COLOR).setData({ _openPatch: {} }),
            new HCWPreset().setLabel("Assign").setDefaultColor(GS.FIELDS.PRESETS.DEFAULT_COLOR).setData({ _openAssignments: {} }),
            new HCWPreset().setLabel("Fixture Types").setDefaultColor(GS.FIELDS.PRESETS.DEFAULT_COLOR).setData({ _openFixtureLibrary: {} }),
            new HCWPreset().setLabel("Effects").setDefaultColor(GS.FIELDS.PRESETS.DEFAULT_COLOR).setData({ _openEffects: {} }),
            new HCWPreset().setLabel("Output").setDefaultColor(GS.FIELDS.PRESETS.DEFAULT_COLOR).setData({ _openOutput: {} }),
            new HCWPreset().setLabel("Nodes").setDefaultColor(GS.FIELDS.PRESETS.DEFAULT_COLOR).setData({ _openNodes: {} }),
            new HCWPreset().setLabel("Inputs").setDefaultColor(GS.FIELDS.PRESETS.DEFAULT_COLOR).setData({ _openInputs: {} }),
            new HCWPreset().setLabel("Show").setDefaultColor(GS.FIELDS.PRESETS.DEFAULT_COLOR).setData({ _openShowPanel: {} }),
            new HCWPreset().setLabel("Show Settings").setDefaultColor(GS.FIELDS.PRESETS.DEFAULT_COLOR).setData({ _openShowSettings: {} }),
        );

    return new HCWWindow({ x: 100, y: 0, sx: 400, sy: 300 })
        .setPageId(GC.CONTEXT_FIELDS.SETTINGS_MENU.PAGE)
        .setMinSizes(GLOBAL_CORE.DEFS.WINDOW.SIZE.MIN_SIZEXY, GLOBAL_CORE.DEFS.WINDOW.SIZE.MIN_SIZEXY)
        .setId(GLOBAL_CORE.CONTEXT_FIELDS.SETTINGS_MENU.ID)
        .setContextField(settingsMenu);
});