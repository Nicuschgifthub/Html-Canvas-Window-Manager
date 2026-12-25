/*
 * FGMLoadFiles: loads all FGM scripts (build structs, managers, panels, input
 * devices, key word executors) in order. FGMLoadFiles.ready resolves when
 * everything is loaded.
 */

class FGMLoadFiles {
    static files() {
        return [
            '/fgm/build-structs/defs-store.js',
            '/fgm/build-structs/settings/defs-window-settings.js',
            '/fgm/build-structs/windows/config-menu-window.js',
            '/fgm/build-structs/windows/page-menu-window.js',
            '/fgm/build-structs/windows/add-window-menu.js',
            '/fgm/build-structs/fgm-build-structs.js',
            '/fgm/fgm-command-engine.js',
            '/fgm/fgm-context-class-helper.js',
            '/fgm/fgm-show-file.js',
            '/fgm/fgm-event-bridge.js',
            '/fgm/fgm-window-manager.js',
            '/fgm/fgm-window-settings.js',
            '/fgm/fgm-modal.js',
            '/fgm/fgm-mapping.js',
            '/fgm/fgm-pools.js',
            '/fgm/fgm-audio-sync.js',
            '/fgm/fgm-fixture-sheet.js',
            '/fgm/fgm-effect-engine.js',
            '/fgm/fgm-sequences.js',
            '/fgm/fgm-command-line.js',
            '/fgm/fgm-preset-editor.js',
            '/fgm/fgm-fixture-viewer.js',
            '/fgm/fgm-stage-view.js',
            '/fgm/fgm-stage-edit.js',
            '/fgm/fgm-stage-parts.js',
            '/fgm/fgm-stage-tools.js',
            '/fgm/fgm-stage-lens.js',
            '/fgm/fgm-stage-canvas.js',
            '/fgm/fgm-stage-gl.js',
            '/fgm/fgm-network.js',
            '/fgm/fgm-show-loader.js',
            '/fgm/panels/patch-panel.js',
            '/fgm/panels/mvr-import.js',
            '/fgm/panels/assign-panel.js',
            '/fgm/panels/library-panel.js',
            '/fgm/panels/output-panel.js',
            '/fgm/fgm-midi.js',
            '/fgm/panels/show-settings-panel.js',
            '/fgm/panels/inputs-panel.js',
            '/fgm/panels/fgm-panels.js',
            'fgm/input-device-interactions/fgm-keyboard-interaction.js',
            'fgm/input-device-interactions/fgm-presetGroup-interaction.js',
            'fgm/key-word-executor/PresetGroup.js',
            'fgm/key-word-executor/Fader.js',
            'fgm/key-word-executor/Encoder.js',
            'fgm/key-word-executor/CustomEncoder.js',
            'fgm/key-word-executor/ColorMap.js',
            'fgm/key-word-executor/Table.js',
            'fgm/key-word-executor/XYPad.js',
            'fgm/key-word-executor/FixtureSheet.js',
        ]
    }

    static async _loadFiles() {
        for (const file of this.files()) {
            await this._loadScript(file);
        }
    }

    static _loadScript(src) {
        return new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = src;
            script.type = "text/javascript";
            script.async = false;

            script.onload = () => {
                console.log(`FGM Script loaded: ${src}`);
                resolve();
            }

            script.onerror = () => {
                console.error(`Failed to load script: ${src}`);
                reject(new Error(`Failed to load script: ${src}`));
            }

            document.head.appendChild(script);
        });
    }
}

FGMLoadFiles.ready = FGMLoadFiles._loadFiles();