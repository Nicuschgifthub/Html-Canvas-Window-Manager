const dgram = require('dgram');

class OscIn {
    constructor(onMessage) {
        this.onMessage = onMessage;
        this.socket = null;
        this.port = null;
        this.error = null;
    }

    listen(port) {
        if (this.port === port) return;
        this.close();
        if (!port) return;
        this.port = port;
        const sock = dgram.createSocket({ type: 'udp4' });
        this.socket = sock;
        sock.on('error', (e) => {
            this.error = e.code === 'EADDRINUSE' ? `port ${port} is used by another program` : e.message;
            console.warn(`[OSC] ${this.error}`);
            if (this.socket === sock) this.socket = null;
            sock.close();
        });
        sock.on('message', (data) => {
            let messages = [];
            try { messages = OscIn.parse(data); } catch (e) { return; }
            messages.forEach(m => this.onMessage(m));
        });
        sock.bind(port, () => { this.error = null; console.log(`[OSC] listening on port ${port}`); });
    }

    close() {
        if (this.socket) this.socket.close();
        this.socket = null;
        this.port = null;
        this.error = null;
    }

    static parse(buf) {
        if (buf.toString('latin1', 0, 8) === '#bundle\0') {
            const out = [];
            for (let at = 16; at + 4 <= buf.length;) {
                const size = buf.readUInt32BE(at);
                at += 4;
                if (size < 4 || at + size > buf.length) break;
                try { out.push(...OscIn.parse(buf.subarray(at, at + size))); } catch (e) { }
                at += size;
            }
            return out;
        }
        let at = 0;
        const text = () => {
            const end = buf.indexOf(0, at);
            if (end < 0) throw new Error('text without an end');
            const s = buf.toString('utf8', at, end);
            at = (end + 4) & ~3;
            return s;
        };
        const address = text();
        if (!address.startsWith('/')) throw new Error('no OSC address');
        const types = at < buf.length ? text() : ',';
        const args = [];
        for (const t of types.slice(1)) {
            switch (t) {
                case 'i': args.push(buf.readInt32BE(at)); at += 4; break;
                case 'f': args.push(buf.readFloatBE(at)); at += 4; break;
                case 'd': args.push(buf.readDoubleBE(at)); at += 8; break;
                case 'h': args.push(Number(buf.readBigInt64BE(at))); at += 8; break;
                case 's': case 'S': args.push(text()); break;
                case 'T': args.push(1); break;
                case 'F': args.push(0); break;
                case 'N': args.push(null); break;
                case 'I': case '[': case ']': break;
                case 'r': case 'c': case 'm': args.push(null); at += 4; break;
                case 't': args.push(null); at += 8; break;
                case 'b': args.push(null); at += 4 + ((buf.readUInt32BE(at) + 3) & ~3); break;
                default: throw new Error(`type ${t}`);
            }
        }
        return [{ address, args }];
    }
}

module.exports = OscIn;
