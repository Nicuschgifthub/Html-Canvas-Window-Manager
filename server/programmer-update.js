class ProgrammerUpdate {
    static run() {
        const entries = Pools.entriesFor(null);
        if (!entries.length) return { error: Programmer.hasValues() ? 'Update: the store options leave nothing to update' : 'Update: the programmer is empty' };

        const lost = Programmer.blind?.lost;
        if (lost) return { error: `Update: cue ${lost.no} of sequence ${lost.slot}, which you changed in Blind, was deleted. Use Store or leave Blind` };
        const blind = Programmer.blindCue;
        const shown = Playback.snapshotValues();
        const presets = new Map(), cues = new Map(), done = [];
        const add = (map, key, about, entry) => { if (!map.has(key)) map.set(key, { ...about, entries: [] }); map.get(key).entries.push(entry); };
        entries.forEach(e => {
            const key = `${e.fid}\t${e.channelKey}`;
            const from = Playback.sourceOf(key, shown.get(key)?.[5]);
            if (!from && !blind) return;
            done.push(e);
            if (!from) { add(cues, `${blind.slot}\t${blind.no}`, { slot: blind.slot, no: blind.no }, e); return; }
            const { link, fx, cueNo } = from.entry;
            const recalled = e.src && Pools.getSlot(e.src.pool, e.src.slot)?.values ? e.src : null;
            if (recalled && link && recalled.pool === link.pool && recalled.slot === link.slot) return;
            if (fx || recalled || !link || !link.live) {
                const no = fx ? from.no : cueNo;
                add(cues, `${from.slot}\t${no}`, { slot: from.slot, no }, e);
            } else add(presets, `${link.pool}\t${link.slot}`, link, e);
        });
        if (!done.length) return { error: 'Update: no running cue has these values, use Store' };

        const notes = [];
        presets.forEach(({ pool, slot, entries: list }) => {
            Pools.updateValues(pool, slot, list);
            const used = Sequences.cuesWith(pool, slot);
            notes.push(`${Pools.getType(pool).short} ${slot} "${Pools.getSlot(pool, slot).name}"${used > 1 ? ` (used in ${used} cues)` : ''}`);
        });
        cues.forEach(({ slot, no, entries: list }) => {
            Sequences.mergeValues(slot, no, list);
            notes.push(`Seq ${slot} cue ${no}`);
        });
        Programmer.dropChannels(done);

        const left = entries.length - done.length;
        return { message: `${notes.length ? `Updated ${notes.join(', ')}` : 'Nothing was different'}${left ? ` · ${left} value${left === 1 ? ' is' : 's are'} in no running cue, use Store` : ''}` };
    }
}

globalThis.ProgrammerUpdate = ProgrammerUpdate;
module.exports = ProgrammerUpdate;
