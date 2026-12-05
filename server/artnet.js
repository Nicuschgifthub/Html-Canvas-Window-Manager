/*
 * ArtNetSender: one UDP socket sending ArtDmx packets from port 6454, also
 * receiving replies for node discovery.
 */

const dgram = require('dgram');

const ARTNET_PORT = 6454;

class ArtNetSender {
    constructor() {
        this.socket = null;
        this.boundPort = null;
        this.stats = { packets: 0, errors: 0, lastError: null };
        this._sequence = new Map();
        this._announced = new Set();
        this.onPacket = null;
        this._open(ARTNET_PORT);
    }

    _open(port) {
        const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
        sock.once('error', (err) => {
            if (port !== 0) {
                console.warn(`[Art-Net] Cannot bind UDP ${port} (${err.code}) — sending from a random port, some nodes ignore that`);
                sock.close();
                this._open(0);
            } else {
                console.error('[Art-Net] UDP socket error:', err);
            }
        });
        sock.bind(port, () => {
            sock.setBroadcast(true);
            sock.on('error', (err) => console.error('[Art-Net] UDP socket error:', err));
            sock.on('message', (msg, rinfo) => { if (this.onPacket) this.onPacket(msg, rinfo); });
            this.boundPort = sock.address().port;
            console.log(`[Art-Net] UDP socket bound to port ${this.boundPort}`);
            this.socket = sock;
        });
    }

    static buildArtDmx(portAddress, data, sequence = 0) {
        const length = Math.max(2, data.length + (data.length % 2));
        const packet = Buffer.alloc(18 + length);
        packet.write('Art-Net', 0, 'ascii');
        packet[7] = 0;
        packet[8] = 0x00; packet[9] = 0x50;
        packet[10] = 0; packet[11] = 14;
        packet[12] = sequence & 0xff;
        packet[13] = 0;
        packet[14] = portAddress & 0xff;
        packet[15] = (portAddress >> 8) & 0x7f;
        packet[16] = (length >> 8) & 0xff;
        packet[17] = length & 0xff;
        packet.set(data.subarray(0, length), 18);
        return packet;
    }

    sendTo(portAddress, data, ip, port = ARTNET_PORT, universe = null) {
        if (!this.socket || !ip) return;
        if (portAddress < 0 || portAddress > 0x7fff) return;

        const key = `${ip}/${portAddress}`;
        const sequence = ((this._sequence.get(key) || 0) % 255) + 1;
        this._sequence.set(key, sequence);
        const packet = ArtNetSender.buildArtDmx(portAddress, data, sequence);
        port = Number(port) || ARTNET_PORT;

        const target = `${ip}:${port}/${portAddress}`;
        if (!this._announced.has(target)) {
            this._announced.add(target);
            console.log(`[Art-Net] sending${universe ? ` universe ${universe}` : ''} to ${ip}:${port} (port-address ${portAddress})`);
        }

        this.socket.send(packet, 0, packet.length, port, ip, (err) => {
            if (err) {
                this.stats.errors++;
                if (this.stats.lastError !== err.message) console.error(`[Art-Net] send to ${ip} failed:`, err.message);
                this.stats.lastError = err.message;
            } else {
                this.stats.packets++;
            }
        });
    }
}

module.exports = ArtNetSender;
