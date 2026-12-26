const start = async () => {
    FGMShowHandler = new FGMShowFile();
    FGMWindowManager.buildDefaultSetup();
    FGMShowHandler.setPageCursor();

    FGMMessages.init();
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

    await FGMShowHandler.getHCWClass().ready;
    DMXOutput.start();
    FGMShowHandler.startLayoutSync();
}

(FGMLoadFiles.ready || Promise.resolve())
    .then(start)
    .catch(e => console.error('Page start failed:', e));
