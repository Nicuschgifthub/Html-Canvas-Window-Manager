/*
 * Webpage start. Builds the canvas and menus once all FGM scripts are loaded,
 * then connects to the console server via ConsoleLink.
 */

const start = async () => {
    FGMShowHandler = new FGMShowFile();
    FGMWindowManager.buildDefaultSetup();
    FGMShowHandler.setPageCursor();

    FGMMapping.init();
    FGMFixtureSheet.init();
    FGMPools.init();
    FGMEffectEngine.init();
    FGMSequences.init();
    FGMFixtureViewer.init();
    FGMStageView.init();
    FGMNetwork.init();
    FGMPanels.init();
    FGMMidi.init();

    /* The show comes at once when we connect, everything it needs has to be there. */
    await FGMShowHandler.getHCWClass().ready;
    DMXOutput.start();
    FGMShowHandler.startLayoutSync();
}

(FGMLoadFiles.ready || Promise.resolve())
    .then(start)
    .catch(e => console.error('Page start failed:', e));
