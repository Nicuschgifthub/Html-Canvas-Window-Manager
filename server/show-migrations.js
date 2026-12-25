class ShowMigrations {
    static get STEPS() {
        return {
            2: ShowMigrations._withoutDrawingData
        };
    }

    static formatOf(show) {
        return Number(show?.version?.format) || 1;
    }

    static run(show) {
        const from = ShowMigrations.formatOf(show);
        if (from > ShowDefaults.FORMAT) throw new Error(`This show was saved with a newer version of the console (format ${from}, this one knows ${ShowDefaults.FORMAT})`);
        for (let format = from + 1; format <= ShowDefaults.FORMAT; format++) ShowMigrations.STEPS[format](show);
        show.version = { ...(show.version || {}), format: ShowDefaults.FORMAT };
        return from;
    }

    static _windows(show) {
        return Object.values(show.pages?.content || {}).flatMap(list => (Array.isArray(list) ? list : []));
    }

    static _withoutDrawingData(show) {
        ShowMigrations._windows(show).forEach(win => {
            ['touchzones', 'boundingbox', 'contextwindow', 'hidden', 'temp'].forEach(k => delete win[k]);
            const field = win.contextfield;
            if (!field) return;
            Object.keys(field).filter(k => k.startsWith('_')).forEach(k => delete field[k]);
            ['renderProps', 'tag', 'iconCache', 'wheelData', 'presets'].forEach(k => delete field[k]);
            if (field.className === 'HCWSettingsField' && !field.panel) { delete field.schema; field.panel = 'show'; }
        });
    }
}

module.exports = ShowMigrations;
