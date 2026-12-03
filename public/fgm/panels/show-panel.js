/**
 * Show panel — the show files on the console server (./shows).
 *
 * The running show is saved automatically on the server a moment after every
 * change; "Save" writes it right now. Opening / New / Upload switch every
 * connected remote to that show. Delete moves a show file to ./shows/.trash
 * (the open show cannot be deleted).
 */
class FGMShowPanel {
    static _message = null;

    /** DD:MM:YYYY HH:MM (24 h) */
    static _time(ms) {
        if (!ms) return '—';
        const d = new Date(ms);
        const p = (n) => String(n).padStart(2, '0');
        return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }

    static async open() {
        while (true) {
            const connected = ConsoleLink.connected;
            // autosaves are not broadcast — ask for the current save time
            const info = (connected ? await ConsoleLink.Show.info().catch(() => null) : null) || ConsoleLink.file || {};
            const rows = [
                { label: 'Show', value: info.name || FGMShowHandler.getName(), edit: () => this.rename() },
                { label: 'File on the server', value: connected ? `shows/${info.fileName || '—'}` : '⚠ not connected' },
                { label: 'Saved', value: info.savedAt ? `${this._time(info.savedAt)} (saves automatically)` : 'saves automatically' },
                { label: '💾 Save now', value: '', edit: () => this.save() },
                { label: '💾 Save as …', value: 'new name, new file', edit: () => this.saveAs() },
                { label: '📂 Open …', value: 'a show on the server', edit: () => this.openFromServer() },
                { label: '✚ New show', value: 'empty show', edit: () => this.newShow() },
                { label: '🗑 Delete …', value: 'a show on the server', edit: () => this.deleteFromServer() },
                { label: '⬇ Download', value: 'show file to this computer', edit: () => FGMShowHandler.exportShowToFile() },
                { label: '⬆ Upload', value: 'drop a show .json on the window', edit: () => this.pickFile() }
            ];

            const title = 'Show' + (this._message ? `  ·  ${this._message}` : '');
            this._message = null;
            const { window } = FGMModal.openTable({
                title,
                headers: ['', ''],
                rows: rows.map(r => [r.label, r.value])
            });

            const action = await FGMModal.nextTableAction();
            if (action.type === 'close') { FGMModal.close(window); return; }
            if (action.type !== 'cell') continue;
            const row = rows[action.rowIndex];
            if (!row || !row.edit) continue;
            try {
                await row.edit();
            } catch (e) {
                console.error('Show panel:', e);
                this._message = `⚠ ${e.message}`;
            }
        }
    }

    static async rename() {
        const v = await FGMModal.input({
            label: 'Show name',
            initial: FGMShowHandler.getName(),
            verify: (val) => String(val).trim() ? { valid: true, infoText: '' } : { valid: false, infoText: 'Empty' }
        });
        if (v !== null) await ConsoleLink.Show.setName(String(v).trim());
    }

    static async save() {
        const info = await ConsoleLink.Show.save();
        this._message = `✓ saved as shows/${info.fileName}`;
    }

    static async saveAs() {
        const v = await FGMModal.input({
            label: 'Save the show as',
            initial: FGMShowHandler.getName(),
            verify: (val) => String(val).trim() ? { valid: true, infoText: '' } : { valid: false, infoText: 'Empty' }
        });
        if (v === null) return;
        const info = await ConsoleLink.Show.saveAs(String(v).trim());
        this._message = `✓ saved as shows/${info.fileName}`;
    }

    static async openFromServer() {
        const files = await ConsoleLink.Show.list();
        if (!files.length) { this._message = 'no shows in ./shows yet'; return; }
        const fileName = await FGMModal.choose({
            title: 'Open a show — every connected remote switches to it',
            options: files.map(f => ({
                label: `${f.name}   ·   ${this._time(f.modified)}${f.current ? '   (open)' : ''}`,
                value: f.fileName,
                color: f.current ? GS.MENU_BUTTONS.CREATE : undefined,
                selected: f.current
            }))
        });
        if (!fileName) return;
        // the running show is saved before it is replaced
        await ConsoleLink.Show.save();
        const info = await ConsoleLink.Show.open(fileName);
        this._message = `✓ opened ${info.name}`;
    }

    static async deleteFromServer() {
        const files = (await ConsoleLink.Show.list()).filter(f => !f.current);
        if (!files.length) { this._message = 'no other shows to delete (the open show cannot be deleted)'; return; }
        const fileName = await FGMModal.choose({
            title: 'Delete a show (the open show is not listed)',
            options: files.map(f => ({
                label: `${f.name}   ·   ${this._time(f.modified)}`,
                value: f.fileName
            }))
        });
        if (!fileName) return;
        const file = files.find(f => f.fileName === fileName);
        const sure = await FGMModal.choose({
            title: `Delete "${file.name}" (shows/${fileName})?`,
            options: [
                { label: '🗑 Delete', value: 'yes', color: GS.MENU_BUTTONS.BACK },
                { label: 'Cancel', value: 'no' }
            ]
        });
        if (sure !== 'yes') return;
        await ConsoleLink.Show.remove(fileName);
        this._message = `✓ deleted ${file.name} (moved to shows/.trash)`;
    }

    static async newShow() {
        const name = await FGMModal.input({
            label: 'Name of the new show (the current one stays saved)',
            initial: 'New Show',
            verify: (val) => String(val).trim() ? { valid: true, infoText: '' } : { valid: false, infoText: 'Empty' }
        });
        if (name === null) return;
        await ConsoleLink.Show.save();
        const info = await ConsoleLink.Show.newShow(String(name).trim());
        this._message = `✓ new show ${info.name}`;
    }

    /** File picker for a show .json from this computer. */
    static pickFile() {
        return new Promise((resolve) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.json,application/json';
            input.onchange = async () => {
                const file = input.files && input.files[0];
                if (!file) return resolve();
                try {
                    const info = await FGMShowHandler.importShowFromFile(file);
                    this._message = `✓ loaded ${info.name}`;
                } catch (e) {
                    this._message = `⚠ ${e.message}`;
                }
                resolve();
            };
            input.click();
            // no reliable "cancelled" event — the panel just stays open
            setTimeout(resolve, 0);
        });
    }
}

globalThis.FGMShowPanel = FGMShowPanel;
