/**
 * FGMShowLoader — controller of the show loader window (HCWShowField).
 *
 * The show files live on the console server (./shows). The running show is
 * only written when Save is pressed (no autosave); changes since then show as
 * "unsaved changes". Open / New / Upload switch every connected remote to that
 * show — with unsaved changes they first ask: save, don't save or cancel.
 * Delete moves a file to ./shows/.trash (the open show cannot be deleted).
 *
 *   FGMShowLoader.open()
 */
class FGMShowLoader {

    static get MODAL() { return { ID: 1016, LOCATION_ID: '0.016' }; }
    static get CLOSE_EVENT() { return 'ACTION_SHOW_LOADER_CLOSE'; }
    static get REFRESH_MS() { return 3000; }

    static _state = { info: null, files: [], error: null };

    static _field() {
        const win = HCWDB.getWindowById(this.MODAL.ID);
        return win ? { win, field: win.getContextField() } : null;
    }

    static async open() {
        const existing = this._field();
        if (existing) { FGMModal.showOnly(existing.win); return; }

        const field = new HCWShowField('Show').setLocationId(this.MODAL.LOCATION_ID);
        field.modal = true;

        const { x, y, sx, sy } = FGMModal._focusRect();
        const win = new HCWWindow()
            .setTouchZoneColor(GLOBAL_STYLES.FIELDS_GLOBAL.TEMP_TOUCH_ZONE_COLOR)
            .setPosition(x, y)
            .setSize(sx, sy)
            .setContextField(field)
            .setPageId(GLOBAL_CORE.DEFS.PAGES.EMPTY)
            .setId(this.MODAL.ID);

        FGMShowHandler.setPageEmpty();
        HCWDB.addWindows([win]);
        win.setHidden(false);

        // live: the save time / file list every few seconds, and whenever the server sends a show
        let alive = true;
        const refresh = async () => {
            await this._load();
            if (alive) field.setData(this._collect());
        };
        const unsubscribe = ConsoleLink.on((event, msg) => {
            if (event === 'full' || event === 'connection') refresh();
            else if (event === 'state' && msg && msg.file && alive) field.setData(this._collect());   // saved / unsaved
        });
        const timer = setInterval(refresh, this.REFRESH_MS);
        field.setData(this._collect());
        refresh();

        try {
            while (true) {
                const { GlobalActionType } = await GlobalInterrupter.waitForSome(
                    GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED,
                    this.CLOSE_EVENT
                );
                if (GlobalActionType === GLOBAL_TYPES.ACTIONS.BACKGROUND_CLICKED) {
                    if (field._sub) continue;                  // keyboard open
                    if (field.cancelDialog()) continue;        // tap outside a dialog = Cancel
                }
                break;
            }
        } finally {
            alive = false;
            clearInterval(timer);
            unsubscribe();
            field.cancelDialog();
            FGMModal.close(win);
        }
    }

    static async _load() {
        if (!ConsoleLink.connected) { this._state = { ...this._state, error: null }; return; }
        try {
            const [info, files] = await Promise.all([ConsoleLink.Show.info(), ConsoleLink.Show.list()]);
            this._state = { info, files: files || [], error: null };
        } catch (e) {
            this._state = { ...this._state, error: e.message };
        }
    }

    static _collect() {
        const s = this._state;
        return {
            connected: !!ConsoleLink.connected,
            // ConsoleLink.file is pushed by the server on every change of saved / unsaved — the newest
            info: { name: FGMShowHandler.getName(), ...(s.info || {}), ...(ConsoleLink.file || {}) },
            files: s.files || [],
            error: s.error
        };
    }

    // ── sub dialogs (keyboard) ───────────────────────────────────────────

    static async _sub(field, fn) {
        field._sub = true;
        try {
            return await fn();
        } finally {
            setTimeout(() => { field._sub = false; }, 0);
            const open = this._field();
            if (open) FGMModal.showOnly(open.win);
        }
    }

    static _name(field, label, initial) {
        return this._sub(field, () => FGMModal.input({
            label, initial,
            verify: (v) => String(v).trim() && String(v).trim().length <= 80
                ? { valid: true, infoText: '' } : { valid: false, infoText: '1 – 80 characters' }
        })).then(v => v === null || v === undefined ? null : String(v).trim());
    }

    /** File picker for a show .json from this computer → File or null. */
    static _pickFile() {
        return new Promise((resolve) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.json,application/json';
            input.onchange = () => resolve((input.files && input.files[0]) || null);
            input.addEventListener('cancel', () => resolve(null));
            input.click();
        });
    }

    /**
     * Before the running show is replaced: confirm — and with unsaved changes,
     * ask whether to save them first. Resolves true to go on.
     */
    static async _leaveCurrent(field, { title, text, yes }) {
        const info = await ConsoleLink.Show.info().catch(() => ConsoleLink.file || {});
        const cur = FGMShowHandler.getName();
        if (!info || !info.dirty) return field.confirm({ title, text, yes });
        const pick = await field.choose({
            title,
            text: `${text}\n"${cur}" has unsaved changes.`,
            options: [
                { label: `Save "${cur}", then ${yes.toLowerCase()}`, value: 'save', active: true },
                { label: "Don't save — the changes are lost", value: 'discard' }
            ]
        });
        if (!pick) return false;
        if (pick === 'save') await ConsoleLink.Show.save();
        return true;
    }

    // ── what the field reports ───────────────────────────────────────────

    static async handle(field, intent, data = {}) {
        try {
            await this._handle(field, intent, data);
        } catch (e) {
            console.error(`Show ${intent}:`, e);
            field.flash(`⚠ ${e.message || e}`);
        }
        await this._load();
        field.setData(this._collect());
        // a show switch re-applies the layout: keep the loader in front
        const open = this._field();
        if (open && intent !== 'close') FGMModal.showOnly(open.win);
    }

    static async _handle(field, intent, data) {
        const Show = ConsoleLink.Show;
        const file = data.fileName ? (this._state.files || []).find(f => f.fileName === data.fileName) : null;

        switch (intent) {
            case 'close':
                GlobalInterrupter.resolveEvent(this.CLOSE_EVENT, {});
                return;
            case 'page':
            case 'refresh':
                return;

            case 'rename': {
                const name = await this._name(field, 'Show name', FGMShowHandler.getName());
                if (!name) return;
                await Show.setName(name);
                field.flash(`✓ renamed to ${name}`, 2500);
                return;
            }
            case 'save': {
                const info = await Show.save();
                field.flash(`✓ saved as shows/${info.fileName}`, 2500);
                return;
            }
            case 'save-as': {
                const name = await this._name(field, 'Save the show as (new name, new file)', FGMShowHandler.getName());
                if (!name) return;
                const info = await Show.saveAs(name);
                field.flash(`✓ saved as shows/${info.fileName}`, 3000);
                return;
            }
            case 'new': {
                const name = await this._name(field, 'Name of the new show', 'New Show');
                if (!name) return;
                const go = await this._leaveCurrent(field, {
                    title: `New show "${name}"`,
                    text: 'Every connected remote switches to the new, empty show.',
                    yes: 'Create'
                });
                if (!go) return;
                const info = await Show.newShow(name);
                field.flash(`✓ new show ${info.name}`, 3000);
                return;
            }
            case 'open': {
                if (!file) throw new Error('Show file not found');
                if (file.current) return;
                const go = await this._leaveCurrent(field, {
                    title: `Open "${file.name}"?`,
                    text: `Every connected remote switches to "${file.name}".`,
                    yes: 'Open'
                });
                if (!go) return;
                const info = await Show.open(file.fileName);
                field.flash(`✓ opened ${info.name}`, 3000);
                return;
            }
            case 'delete': {
                if (!file) throw new Error('Show file not found');
                if (file.current) throw new Error('The open show cannot be deleted');
                const sure = await field.confirm({
                    title: `Delete "${file.name}"?`,
                    text: `shows/${file.fileName} is moved to shows/.trash on the server.`,
                    yes: 'Delete', danger: true
                });
                if (!sure) return;
                await Show.remove(file.fileName);
                field.flash(`✓ deleted ${file.name}`, 3000);
                return;
            }
            case 'download':
                await FGMShowHandler.exportShowToFile();
                return;
            case 'upload': {
                const picked = await this._pickFile();
                if (!picked) return;
                const go = await this._leaveCurrent(field, {
                    title: `Upload ${picked.name}?`,
                    text: 'Every connected remote switches to the uploaded show.',
                    yes: 'Open'
                });
                if (!go) return;
                const info = await FGMShowHandler.importShowFromFile(picked);
                field.flash(`✓ loaded ${info?.name || picked.name}`, 3000);
                return;
            }
        }
    }
}

globalThis.FGMShowLoader = FGMShowLoader;
