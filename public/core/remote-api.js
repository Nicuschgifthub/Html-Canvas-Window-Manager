/**
 * REMOTE_API — the methods a remote (webpage) may run on the console server.
 *
 * On the webpage, ConsoleLink replaces exactly these methods on the local
 * copies (PatchManager, Programmer, Effects, …) with calls to the server, so
 * UI code keeps calling e.g. `Programmer.select([101])` and the server does
 * it. The server only accepts calls listed here.
 *
 * Every call returns a Promise on the webpage. It resolves after the server's
 * state update has been applied, so the local copies are already up to date.
 *
 * Control surface input (faders, keys, pool taps …) is not in here — it is
 * sent as command lines (see server/command-engine.js).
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
    Pools: ['setLabel', 'arm', 'disarm', 'slotPressed'],
    // cue list editing — playback (Go / Back / …) is sent as command lines ("Seq 1 Go")
    Sequences: ['create', 'remove', 'update', 'storeCue', 'updateCue', 'removeCue', 'removeLink', 'removeValues'],
    // Art-Net node discovery + configuration (server/artnet-nodes.js) — no local copy, ConsoleLink.ArtNetNodes.*
    ArtNetNodes: ['list', 'poll', 'setNames', 'setPortAddress', 'command', 'locate', 'ipQuery', 'ipProgram'],
    // the show file itself (server/show-api.js)
    Show: ['setLayout', 'setArtnet', 'setSacn', 'setSettings', 'setName', 'setPageName', 'info', 'list', 'save', 'saveAs', 'newShow', 'open', 'remove', 'upload', 'export']
};

globalThis.REMOTE_API = REMOTE_API;
if (typeof module !== 'undefined') module.exports = REMOTE_API;
