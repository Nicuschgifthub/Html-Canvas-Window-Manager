class Clock {
    static _last = 0;
    static _ahead = 0;

    static now() {
        const time = Date.now();
        if (time < Clock._last) Clock._ahead += Clock._last - time;
        Clock._last = time;
        return time + Clock._ahead;
    }

    static reset() {
        Clock._last = 0;
        Clock._ahead = 0;
    }
}

module.exports = Clock;
