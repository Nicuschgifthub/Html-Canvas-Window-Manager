/**
 * Webpage start. This page is a remote of the console server: it builds the
 * canvas and the menus, then connects. Everything else (patch, programmer,
 * pools, effects, the window layout of the show) arrives from the server as
 * its full state and is drawn from there (ConsoleLink).
 */
const start = () => {
    FGMShowHandler = new FGMShowFile();
    // shown until the server's layout arrives (and kept for a show without windows)
    FGMWindowManager.buildDefaultSetup();
    FGMShowHandler.setPageCursor();

    FGMMapping.init();
    FGMFixtureSheet.init();
    FGMPools.init();
    FGMEffectEngine.init();
    FGMSequences.init();
    FGMFixtureViewer.init();

    DMXOutput.start();               // connects ConsoleLink
    FGMShowHandler.startLayoutSync();
}

// start once every FGM script is loaded (a fixed timeout raced slow loads)
(FGMLoadFiles.ready || Promise.resolve())
    .then(start)
    .catch(e => console.error('Page start failed:', e));
