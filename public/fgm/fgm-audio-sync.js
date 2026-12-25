/*
 * FGMAudioSync: listens to the microphone / line input of this browser and sets
 * the tempo of a speed group to the beat of the music. Only the BPM leaves the
 * browser, never the sound. Browsers give the input only to pages on localhost or https.
 */

class FGMAudioSync {
    static key = null;
    static bpm = null;
    static _run = null;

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
        this.key = key;
        FGMMapping.refreshSpeed();
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        } catch (e) {
            this.key = null;
            FGMMapping.refreshSpeed();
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
        if (Math.abs(Speed.bpm(this.key) - bpm) > 0.4) Promise.resolve(Speed.set(this.key, bpm)).catch(e => console.warn('Audio:', e.message));
    }

    static stop() {
        this.key = null;
        this.bpm = null;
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
