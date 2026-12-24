/*
 * REMOTE_API: list of the methods a remote (webpage) is allowed to call on the
 * console server. ConsoleLink replaces exactly these methods on the webpage
 * with server calls.
 */

const REMOTE_API = {
    PatchManager: ['addType', 'removeType', 'patch', 'updateFixture', 'removeFixture', 'clearPatch'],
    Programmer: [
        'select', 'toggle', 'selectAll', 'clearSelection', 'step',
        'setAttribute', 'setAttributePhysical', 'nudgeAttribute', 'setChannelSet',
        'clearAttribute', 'clearFixtures', 'clear', 'applyEntries',
        'setHighlight', 'toggleHighlight'
    ],
    Effects: ['create', 'update', 'setFixtures', 'remove', 'toggle', 'releaseAll', 'stopAll', 'applyToSelection'],
    FixtureGrid: ['move', 'moveGroup', 'arrange'],
    Mapping: ['set', 'moveLocation', 'remove'],
    Pools: [
        'setLabel', 'arm', 'disarm', 'slotPressed', 'store',
        'setPresetValue', 'removePresetValue', 'presetToGlobal', 'presetToSelective', 'addPresetFixtures'
    ],
    Sequences: ['create', 'remove', 'update', 'storeCue', 'updateCue', 'removeCue', 'removeLink', 'removeValues', 'removeEffect'],
    ArtNetNodes: ['list', 'poll', 'setNames', 'setPortAddress', 'command', 'locate', 'ipQuery', 'ipProgram'],
    Console: ['run'],
    Show: ['setLayout', 'setArtnet', 'setSacn', 'setSettings', 'setName', 'setPageName', 'info', 'list', 'save', 'saveAs', 'newShow', 'open', 'remove', 'upload', 'export']
};

globalThis.REMOTE_API = REMOTE_API;
if (typeof module !== 'undefined') module.exports = REMOTE_API;
