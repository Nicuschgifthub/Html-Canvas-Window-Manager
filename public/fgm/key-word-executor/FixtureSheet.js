/*
 * KYEFixtureSheet: executes "FixtureSheet <location> Press Row <fid>" commands,
 * which toggle a fixture (101) or one of its children (101.3) in the selection.
 */

class KYEFixtureSheet {
    static command(params) {
        if (!params || !params.locationId) return;

        if (params.subKeyword && params.subKeyword.toLowerCase() === 'row' && params.subId !== undefined) {
            const ref = FixturePatch.cleanRef(params.subId);
            if (ref !== null) ConsoleLink.command(`Select toggle ${ref}`);
        }
    }
}

globalThis.KYEFixtureSheet = KYEFixtureSheet;
