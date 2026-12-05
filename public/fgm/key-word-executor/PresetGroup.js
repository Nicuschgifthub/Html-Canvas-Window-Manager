/*
 * KYEPresetGroup: executes "PresetGroup" commands. Dispatches a pressed preset
 * button to its function (pages, show actions, pools, generated mapping keys,
 * unassigned group setup).
 */

class KYEPresetGroup {
    static command(params) {
        switch (params.subKeyword) {
            case 'Preset':
                this.findPresetFunctionAndExecute(params);
                break;

            default:
                break;
        }
    }

    static findPresetFunctionAndExecute(params) {
        if (!params || !params.locationId) return;
        const presetGroup = params.originContext;
        if (!presetGroup) return;
        const preset = Array.isArray(presetGroup.presets)
            ? (presetGroup.presets.find(p => String(p.getId()) === String(params.subId)) || presetGroup.getPresetByIndex(params.subId))
            : null;
        if (!preset) return;
        const presetData = typeof preset.getData === 'function' ? preset.getData() : null;
        if (!presetData) return;

        Object.keys(presetData).forEach(functionName => {
            const thisFunctionData = presetData[functionName];
            const targetFunctions = this.presetFunctions();

            if (targetFunctions[functionName]) {
                targetFunctions[functionName]({ presetGroup, preset, presetData, thisFunctionData });
            } else {
                console.error(`Function ${functionName} not found in presetFunctions`);
            }
        });
    }

    static presetFunctions() {
        return {
            _pageChangeTo(data) {
                const { presetGroup, preset, presetData, thisFunctionData } = data;
                if (Pools.armed && Pools.armed.action === 'label') {
                    ConsoleLink.command(`Page ${Number(thisFunctionData)}`);
                    return;
                }
                presetGroup.updateAllPresets({ color: null });
                preset.setColor(GS.FIELDS.PRESETS.HIGHLIGHT_COLOR);
                FGMShowHandler.setPageCursor(thisFunctionData);
            },
            _downloadShowFile() { FGMShowLoader.open(); },
            _openShowPanel() { FGMShowLoader.open(); },
            _openShowfileSettings(data) {
                if (typeof FGMWindowSettings !== 'undefined' && typeof FGMWindowSettings.openAndAwaitShowSettings === 'function') {
                    FGMWindowSettings.openAndAwaitShowSettings();
                }
            },

            _presetNumber() { },

            _fixtureSelect(data) { FGMMapping.presetFunction('_fixtureSelect', data); },
            _programmerKey(data) { FGMMapping.presetFunction('_programmerKey', data); },
            _channelSet(data) { FGMMapping.presetFunction('_channelSet', data); },
            _poolSlot(data) { FGMPools.slotPressed(data.thisFunctionData); },
            _setupAssign(data) { FGMMapping.setupPressed(data.presetGroup, data.thisFunctionData); },

            _openPatch() { FGMPatchPanel.open(); },
            _openAssignments() { FGMAssignPanel.open(); },
            _openFixtureLibrary() { FGMLibraryPanel.open(); },
            _openOutput() { FGMNetwork.open('artnet'); },
            _openNodes() { FGMNetwork.open('nodes'); },
            _openEffects() { FGMEffectEngine.openModal(); }
        };
    }
}

globalThis.KYEPresetGroup = KYEPresetGroup;