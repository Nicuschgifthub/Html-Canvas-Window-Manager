class FixtureLibrary {
    static async listServerFiles() {
        try {
            const res = await fetch('/api/gdtf');
            if (!res.ok) return [];
            const data = await res.json();
            return Array.isArray(data.files) ? data.files : [];
        } catch (e) {
            console.warn('FixtureLibrary: server library not available:', e.message);
            return [];
        }
    }

    static async loadServerFile(fileName) {
        const res = await fetch(`/api/gdtf/${encodeURIComponent(fileName)}`);
        if (!res.ok) throw new Error(`Could not download ${fileName} (${res.status})`);
        const buffer = await res.arrayBuffer();
        return GDTFParser.loadFromFile(buffer, { fileName });
    }

    static async importServerFile(fileName) {
        return PatchManager.addType(await this.loadServerFile(fileName));
    }

    static async importFiles(files) {
        const done = [], failed = [];
        for (const file of files) {
            try { done.push(PatchManager.getType(await this.importFile(file))?.name || file.name); }
            catch (e) { failed.push(`${file.name} not imported: ${e.message || e}`); }
        }
        const good = done.length > 1 ? `${done.length} fixture types imported` : done.length ? `${done[0]} imported` : '';
        FGMMessages.say([good, ...failed].filter(Boolean).join(' · '), { ok: !failed.length });
    }

    static async importFile(file) {
        const type = await GDTFParser.loadFromFile(file, { fileName: file.name });
        const key = await PatchManager.addType(type);
        console.log(`%c 📁 Fixture type added: ${type.manufacturer} ${type.name} → "${key}"`,
            'background:#1a3322; color:#00ff95; font-size:11px; padding:2px 6px; border-radius:3px;');
        return key;
    }

    static prettyFileName(fileName) {
        let name = fileName.replace(/\.gdtf$/i, '');
        try { name = decodeURIComponent(name); } catch (e) { }
        const parts = name.split('@').map(p => p.replace(/_/g, ' ').trim());
        return parts.length >= 2 ? `${parts[0]} · ${parts[1]}` : parts[0];
    }

    static loadedKeyForFile(fileName) {
        const hit = PatchManager.getTypes().find(({ type }) => type.source && type.source.fileName === fileName);
        return hit ? hit.key : null;
    }
}

globalThis.FixtureLibrary = FixtureLibrary;
