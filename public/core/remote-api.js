const REMOTE_API = {
    PatchManager: ['addType', 'removeType', 'patch', 'updateFixture', 'removeFixture', 'clearPatch'],
    PatchTools: ['change', 'swapType', 'copyData', 'clone', 'renumber', 'setStage', 'setPlaces', 'lineUp', 'importRig'],
    Programmer: [
        'select', 'toggle', 'selectAll', 'clearSelection', 'step',
        'setAttribute', 'setAttributePhysical', 'setAttributeRaw', 'setPhysicals', 'nudgeAttribute', 'setChannelSet', 'chooseAttribute',
        'clearAttribute', 'clearFixtures', 'clear', 'applyEntries',
        'setHighlight', 'toggleHighlight', 'setIsolate', 'toggleIsolate', 'setBlind', 'selectPattern', 'stepAll', 'clearFeature', 'knockOut'
    ],
    Effects: ['create', 'update', 'setFixtures', 'remove', 'toggle', 'releaseAll', 'stopAll', 'applyToSelection', 'createPhaser', 'addProgrammerStep', 'setSteps', 'copyCurve'],
    Speed: ['set', 'tap', 'scale'],
    FixtureGrid: ['move', 'moveGroup', 'arrange'],
    Mapping: ['set', 'moveLocation', 'remove'],
    Pools: [
        'setLabel', 'setColor', 'setStoreOptions', 'setUniversal', 'arm', 'disarm', 'slotPressed', 'store',
        'setPresetValue', 'removePresetValue', 'presetToGlobal', 'presetToSelective', 'addPresetFixtures'
    ],
    Sequences: ['create', 'remove', 'update', 'storeCue', 'updateCue', 'removeCue', 'copyCues', 'moveCues', 'removeLink', 'removeValues', 'removeEffect'],
    Scenery: ['add', 'change', 'copy', 'remove'],
    Park: ['hold', 'release'],
    ArtNetNodes: ['list', 'poll', 'setNames', 'setPortAddress', 'command', 'locate', 'ipQuery', 'ipProgram'],
    Inputs: ['list', 'assign', 'clearRecent'],
    Console: ['run'],
    Show: ['changeWindows', 'removeWindow', 'addLayout', 'removeLayout', 'setGrid', 'setArtnet', 'setSacn', 'setInput', 'setSettings', 'setDescription', 'setName', 'setPageName', 'info', 'list', 'save', 'saveAs', 'newShow', 'open', 'remove', 'upload', 'export']
};

globalThis.REMOTE_API = REMOTE_API;
if (typeof module !== 'undefined') module.exports = REMOTE_API;
