/*
 * KYEFixtureSheet: executes "FixtureSheet <location> Press Row <fid>" commands,
 * which toggle a fixture in the selection.
 */

class KYEFixtureSheet {
    static command(params) {
        if (!params || !params.locationId) return;

        if (params.subKeyword && params.subKeyword.toLowerCase() === 'row' && params.subId !== undefined) {
            const fid = Number(params.subId);
            if (!isNaN(fid)) ConsoleLink.command(`Select toggle ${fid}`);
        }
    }
}

globalThis.KYEFixtureSheet = KYEFixtureSheet;
