const RECENT_MS = 3000;

class SendStats {
    constructor(name) {
        this.name = name;
        this.packets = 0;
        this.errors = 0;
        this._failing = new Map();
    }

    get lastError() {
        const recent = [...this._failing.values()].filter(({ at }) => Date.now() - at < RECENT_MS);
        return recent.length ? recent[recent.length - 1].message : null;
    }

    sent(ip, err) {
        if (!err) {
            this.packets++;
            this._failing.delete(ip);
            return;
        }
        this.errors++;
        if (this._failing.get(ip)?.message !== err.message) console.error(`[${this.name}] send to ${ip} failed:`, err.message);
        this._failing.set(ip, { message: err.message, at: Date.now() });
    }
}

module.exports = SendStats;
