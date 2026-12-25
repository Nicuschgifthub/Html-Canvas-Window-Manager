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
