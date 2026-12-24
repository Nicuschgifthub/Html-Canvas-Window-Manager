/*
 * Loads the shared modules from public/ into the Node process as globals (the
 * same classes the webpage uses) and exports them.
 */

globalThis.CONSOLE_AUTHORITY = true;

require('../public/global-types.js');
require('../public/fixture/gdtf-xml.js');
require('../public/fixture/gdtf-parser.js');
require('../public/fixture/virtual-dimmer.js');
require('../public/fixture/fixture-patch.js');
require('../public/fixture/fixture-patch-manager.js');
require('../public/programmer/programmer.js');
require('../public/programmer/effect-curve.js');
require('../public/programmer/fixture-grid.js');
require('../public/programmer/effects.js');
require('../public/core/show-defaults.js');
require('../public/core/output-routing.js');
require('../public/core/remote-api.js');
require('../public/core/masters-core.js');
require('../public/core/pools-core.js');
require('../public/core/sequences-core.js');
require('../public/core/mapping-core.js');

module.exports = {
    GDTFParser: globalThis.GDTFParser,
    VirtualDimmer: globalThis.VirtualDimmer,
    FixturePatch: globalThis.FixturePatch,
    PatchManager: globalThis.PatchManager,
    Programmer: globalThis.Programmer,
    EffectCurve: globalThis.EffectCurve,
    FixtureGrid: globalThis.FixtureGrid,
    Effects: globalThis.Effects,
    ShowDefaults: globalThis.ShowDefaults,
    OutputRouting: globalThis.OutputRouting,
    REMOTE_API: globalThis.REMOTE_API,
    Masters: globalThis.Masters,
    Pools: globalThis.Pools,
    Sequences: globalThis.Sequences,
    Mapping: globalThis.Mapping
};
