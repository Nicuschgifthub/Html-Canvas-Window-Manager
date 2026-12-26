class FGMAudioSync {
    static key = null;
    static bpm = null;
    static _run = null;
    static _factor = 1;
    static _sent = null;
    static _settled = false;
    static _unwatch = null;

    static get INTERVAL_MS() { return 20; }
    static get BASS_HZ() { return 150; }

    static isOn(key) {
        return this.key === key;
    }

    static async toggle(key) {
        const same = this.key === key;
        this.stop();
        if (!same) await this.start(key);
    }

    static async start(key) {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            return FGMPools._fail('Audio: the browser only allows it when the page is opened on localhost or with https');
        }
        this._follow(key);
        FGMMapping.refreshSpeed();
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        } catch (e) {
            this.stop();
            return FGMPools._fail(`Audio: ${e.name === 'NotAllowedError' ? 'the browser did not allow the input' : e.message}`);
        }
        if (this.key !== key || this._run) { stream.getTracks().forEach(t => t.stop()); return false; }

        const context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0;
        context.createMediaStreamSource(stream).connect(analyser);
        const bins = new Uint8Array(analyser.frequencyBinCount);
        const bass = Math.max(2, Math.ceil(this.BASS_HZ / (context.sampleRate / analyser.fftSize)));
        const detector = new BeatDetector();
        const timer = setInterval(() => {
            analyser.getByteFrequencyData(bins);
            let sum = 0;
            for (let i = 0; i < bass; i++) sum += bins[i];
            if (detector.feed(sum / bass / 255, performance.now())) this._beat(detector.bpm());
        }, this.INTERVAL_MS);
        this._run = { stream, context, timer };
        FGMMapping.refreshSpeed();
        return true;
    }

    static _beat(bpm) {
        if (bpm === null) return;
        this.bpm = bpm;
        const now = Speed.bpm(this.key);
        const wanted = bpm * this._factor;
        if (Math.abs(now - wanted) <= 0.4) return;
        this._sent = Math.round(Math.min(SpeedGroups.MAX_BPM, wanted) * 10) / 10;
        this._settled = false;
        Promise.resolve(Speed.set(this.key, this._sent)).catch(e => FGMMessages.failed(e, 'Audio'));
    }

    static _follow(key) {
        this.key = key;
        this._unwatch = Speed.on(() => this._followKeys(Speed.bpm(this.key)));
    }

    static _followKeys(now) {
        if (this._sent === null) return;
        if (Math.abs(now - this._sent) < 0.2) { this._settled = true; return; }
        const times = 2 ** Math.round(Math.log2(now / this._sent));
        if (!this._settled || times === 1 || !Number.isFinite(times) || Math.abs(now / this._sent / times - 1) > 0.01) return;
        this._factor = Math.max(1 / 16, Math.min(16, this._factor * times)) || 1;
        this._sent = now;
    }

    static stop() {
        this.key = null;
        this.bpm = null;
        this._factor = 1;
        this._sent = null;
        this._settled = false;
        if (this._unwatch) this._unwatch();
        this._unwatch = null;
        if (this._run) {
            clearInterval(this._run.timer);
            this._run.stream.getTracks().forEach(t => t.stop());
            this._run.context.close();
            this._run = null;
        }
        FGMMapping.refreshSpeed();
    }
}

globalThis.FGMAudioSync = FGMAudioSync;
