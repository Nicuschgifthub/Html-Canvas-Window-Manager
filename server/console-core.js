/**
 * Loads the console's shared modules from public/ into this Node process as
 * globals — the same classes the webpage runs, in the same order as
 * index.html. Here they are the real thing (CONSOLE_AUTHORITY); on the webpage
 * they are copies kept up to date by the server.
 *
 * FGMShowHandler (the show file holder the modules read from) is set by
 * ConsoleServer to its ShowStore before anything touches the show.
 */
globalThis.CONSOLE_AUTHORITY = true;

require('../public/global-types.js');
require('../public/fixture/gdtf-xml.js');
require('../public/fixture/gdtf-parser.js');
require('../public/fixture/fixture-patch.js');
require('../public/fixture/fixture-patch-manager.js');
require('../public/programmer/programmer.js');
require('../public/programmer/effect-curve.js');
require('../public/programmer/fixture-grid.js');
require('../public/programmer/effects.js');
require('../public/core/show-defaults.js');
require('../public/core/output-routing.js');
require('../public/core/remote-api.js');
require('../public/core/pools-core.js');
require('../public/core/sequences-core.js');
require('../public/core/mapping-core.js');

module.exports = {
    GDTFParser: globalThis.GDTFParser,
    FixturePatch: globalThis.FixturePatch,
    PatchManager: globalThis.PatchManager,
    Programmer: globalThis.Programmer,
    EffectCurve: globalThis.EffectCurve,
    FixtureGrid: globalThis.FixtureGrid,
    Effects: globalThis.Effects,
    ShowDefaults: globalThis.ShowDefaults,
    OutputRouting: globalThis.OutputRouting,
    REMOTE_API: globalThis.REMOTE_API,
    Pools: globalThis.Pools,
    Sequences: globalThis.Sequences,
    Mapping: globalThis.Mapping
};
