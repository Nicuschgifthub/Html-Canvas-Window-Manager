class FGMWindowManager {
    static buildDefaultSetup(onlyReturnWindows = false) {
        const windows = [this._getPageMenu(), this._getSettingsMenu()];

        if (onlyReturnWindows) return windows;
        this._setupWindows(windows);
    }

    static _setupWindows(windows) {
        HCWDB.addWindows(windows);
    }

    static _getPageMenu(returnContextOnly = false) {
        return FGMBuildStructs.build('window-page-menu');
    }

    static _getSettingsMenu(returnContextOnly = false) {
        return FGMBuildStructs.build('window-config-menu');
    }

    static buildWindowAddMenu() {
        return FGMBuildStructs.build('window-add-menu');
    }

    static getNewContext(type, windowId, locationId) {
        let newContext = null;

        let windowBuildValues = {
            sx: GLOBAL_CORE.DEFS.WINDOW.SIZE.MIN_SIZEXY,
            sy: GLOBAL_CORE.DEFS.WINDOW.SIZE.MIN_SIZEXY,
            minSizeX: GLOBAL_CORE.DEFS.WINDOW.SIZE.MIN_SIZEXY,
            minSizeY: GLOBAL_CORE.DEFS.WINDOW.SIZE.MIN_SIZEXY
        }

        const table = (panel) => {
            Object.assign(windowBuildValues, { sx: 700, sy: 400, minSizeX: 300, minSizeY: 200 });
            return new HCWTableField(FGMPanels.LABELS[panel]).setPanel(panel).setLocationId(locationId);
        };

        const contexts = {
            fader() {
                return new HCWFaderField(`Fader ${locationId}`).setFloat(0).setLocationId(locationId);
            },
            xyPad() {
                windowBuildValues.sx = 400;
                windowBuildValues.sy = 300;
                windowBuildValues.minSizeX = 400;
                windowBuildValues.minSizeY = 300;
                return new HCWXYPadField(`Pan/Tilt ${locationId}`).setLocationId(locationId);
            },
            viewer3D() {
                windowBuildValues.sx = 450;
                windowBuildValues.sy = 380;
                windowBuildValues.minSizeX = 300;
                windowBuildValues.minSizeY = 250;
                return new HCW3DViewerField(`3D View ${locationId}`).setLocationId(locationId);
            },
            encoder() {
                return new HCWEncoderField(`Encoder ${locationId}`).setFloats(0, 0).setLocationId(locationId);
            },
            customEncoder() {
                windowBuildValues.sx = 200;
                windowBuildValues.sy = 200;
                windowBuildValues.minSizeX = 150;
                windowBuildValues.minSizeY = 150;
                return new HCWCustomEncoderField(`Wheel ${locationId}`).setLocationId(locationId);
            },
            panelPatch() { return table('patch'); },
            panelAssign() { return table('assign'); },
            panelTypes() { return table('types'); },
            panelInputs() { return table('inputs'); },
            panelUniverse() {
                const field = table('universe');
                field.panelOptions = { universe: 1 };
                return field;
            },
            panelShow() {
                Object.assign(windowBuildValues, { sx: 400, sy: 400, minSizeX: 300, minSizeY: 200 });
                const field = new HCWSettingsField(FGMPanels.LABELS.show).setLocationId(locationId);
                field.panel = 'show';
                return field;
            },
            network() {
                Object.assign(windowBuildValues, { sx: 900, sy: 500, minSizeX: 600, minSizeY: 300 });
                return new HCWNetworkField('Output & Network').setLocationId(locationId);
            },
            sequenceEditor() {
                windowBuildValues.sx = 700;
                windowBuildValues.sy = 400;
                windowBuildValues.minSizeX = 400;
                windowBuildValues.minSizeY = 200;
                return new HCWSequenceEditorField('Sequence').setLocationId(locationId);
            },
            colorMap() {
                windowBuildValues.sx = 400;
                windowBuildValues.sy = 400;
                windowBuildValues.minSizeX = 400;
                windowBuildValues.minSizeY = 400;
                return new HCWColorMapField(`ColorMap ${locationId}`).setLocationId(locationId);
            },
            presetGroup() {
                const field = new HCWPresetField(`Presets ${locationId}`).setLocationId(locationId);
                FGMMapping._buildSetupPresets(field);
                return field;
            },
            fixtureSheet() {
                windowBuildValues.sx = 600;
                windowBuildValues.sy = 300;
                windowBuildValues.minSizeX = 300;
                windowBuildValues.minSizeY = 200;
                const sheet = new HCWFixtureSheetField(`Fixture Sheet ${locationId}`).setLocationId(locationId);
                FGMFixtureSheet.refreshField(sheet);
                return sheet;
            },
            fixtureViewer() {
                windowBuildValues.sx = 800;
                windowBuildValues.sy = 400;
                windowBuildValues.minSizeX = 300;
                windowBuildValues.minSizeY = 300;
                return new HCWFixtureViewerField('Fixture Viewer').setLocationId(locationId);
            },
            effectEngine() {
                windowBuildValues.sx = 900;
                windowBuildValues.sy = 520;
                windowBuildValues.minSizeX = 640;
                windowBuildValues.minSizeY = 400;
                return new HCWEffectEngineField('Effect Engine').setLocationId(locationId);
            },
            commandLine() {
                windowBuildValues.sx = 600;
                windowBuildValues.sy = 400;
                windowBuildValues.minSizeX = 200;
                windowBuildValues.minSizeY = 100;
                return new HCWCommandLineField('Command Line').setLocationId(locationId);
            },
            pageMenu() {
                return FGMWindowManager._getPageMenu();
            },
            settingsMenu() {
                return FGMWindowManager._getSettingsMenu();
            }
        }

        newContext = contexts[type]();

        if (newContext.type && newContext.type == GLOBAL_TYPES.WINDOW.TYPE) {
            return newContext;
        }

        return new HCWWindow({ x: 0, y: 0, sx: windowBuildValues.sx, sy: windowBuildValues.sy })
            .setMinSizes(GLOBAL_CORE.DEFS.WINDOW.SIZE.MIN_SIZEXY, GLOBAL_CORE.DEFS.WINDOW.SIZE.MIN_SIZEXY)
            .setMinSizes(windowBuildValues.minSizeX, windowBuildValues.minSizeY)
            .setId(windowId)
            .setContextField(newContext);
    }

    static async _askWindowType(data) {
        const { x, y, sx, sy } = HCWGridSnap.snapBox(data);
        const menuWindow = this.buildWindowAddMenu().setPosition(x, y).setSize(sx, sy);

        FGMShowHandler.setPageEmpty();
        HCWDB.addWindowAndResolveCollisions(menuWindow);
        try {
            while (true) {
                const { GlobalActionType, resolvedAction } = await GlobalInterrupter.waitForSome(
                    GLOBAL_TYPES.ACTIONS.PRESET_PRESS,
                    GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED,
                    GLOBAL_TYPES.ACTIONS.BACKGROUND_DRAG,
                    GLOBAL_TYPES.ACTIONS.WINDOW.CLICKED
                );
                if (GlobalActionType === GLOBAL_TYPES.ACTIONS.BACKGROUND_DRAG) return { again: resolvedAction };
                if (GlobalActionType !== GLOBAL_TYPES.ACTIONS.PRESET_PRESS) return {};
                const type = resolvedAction.presetData?._contextAdd;
                if (type) return { type, box: { x, y, sx, sy } };
                FGMEvents.onAction(GlobalActionType, resolvedAction);
            }
        } finally {
            HCWDB.removeWindowByWindowId(menuWindow.getId());
        }
    }

    static async createNewWindowByUserInput(data) {
        try {
            let answer = { again: data };
            while (answer.again) answer = await this._askWindowType(answer.again);
            if (answer.type) this._addWindow(answer.type, answer.box);
        } finally {
            FGMShowHandler.setPageCursor();
        }
    }

    static _addWindow(type, { x, y, sx, sy }) {
        const page = FGMShowHandler.getPageCursor();
        const newWindow = this.getNewContext(type, HCWDB.generateNextWindowId(), HCWDB.generateNextLocationId());

        const old = HCWDB.getWindowById(newWindow.getId());
        if (old) {
            if (old.getPageId() !== newWindow.getPageId() || old.getPageId() !== page) FGMMessages.say(`${old.getContextField().getLabel()} moved here from ${FGMShowHandler.pageName(old.getPageId())}`);
            HCWDB.removeWindowByWindowId(old.getId());
        }

        if (newWindow.getPageId() !== GLOBAL_CORE.DEFS.PAGES.SHOW_ALWAYS) newWindow.setPageId(page);
        newWindow.setPosition(x, y).setSize(sx, sy);
        HCWGridSnap.snapWindow(newWindow);
        HCWDB.addWindows([newWindow]);
        FGMShowHandler.setPageCursor();
        HCWWindow.resolveCollisions(newWindow);
    }
}
