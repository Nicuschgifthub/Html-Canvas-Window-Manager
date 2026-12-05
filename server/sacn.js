/*
 * SACNSender: one UDP socket sending sACN (E1.31) data packets via multicast or
 * unicast.
 */

const dgram = require('dgram');
const crypto = require('crypto');
const os = require('os');

const SACN_PORT = 5568;
const HEADER = 126;
const OPT_TERMINATED = 0x40;

class SACNSender {
    constructor() {
        this.socket = null;
        this.stats = { packets: 0, errors: 0, lastError: null };
        this.cid = crypto.createHash('md5').update(`vt-dmx-console:${os.hostname()}`).digest();
        this._sequence = new Map();
        this._announced = new Set();
        this._open();
    }

    _open() {
        const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
        sock.on('error', (err) => console.error('[sACN] UDP socket error:', err));
        sock.bind(0, () => {
            try { sock.setMulticastTTL(8); } catch (e) {   }
            this.socket = sock;
            console.log(`[sACN] UDP socket bound to port ${sock.address().port}`);
        });
    }

    static multicastAddress(universe) {
        return `239.255.${(universe >> 8) & 0xff}.${universe & 0xff}`;
    }

    static buildPacket({ cid, sourceName, priority, sequence, universe, data, options = 0 }) {
        const slots = 512;
        const packet = Buffer.alloc(HEADER + slots);
        const fl = (len) => 0x7000 | (len & 0x0fff);

        packet.writeUInt16BE(0x0010, 0);
        packet.writeUInt16BE(0x0000, 2);
        packet.write('ASC-E1.17\0\0\0', 4, 'ascii');
        packet.writeUInt16BE(fl(packet.length - 16), 16);
        packet.writeUInt32BE(0x00000004, 18);
        cid.copy(packet, 22, 0, 16);

        packet.writeUInt16BE(fl(packet.length - 38), 38);
        packet.writeUInt32BE(0x00000002, 40);
        packet.write(String(sourceName || 'VT DMX Console').slice(0, 63), 44, 'utf8');
        packet[108] = Math.max(0, Math.min(200, Number(priority) || 100));
        packet.writeUInt16BE(0, 109);
        packet[111] = sequence & 0xff;
        packet[112] = options;
        packet.writeUInt16BE(universe, 113);

        packet.writeUInt16BE(fl(packet.length - 115), 115);
        packet[117] = 0x02;
        packet[118] = 0xa1;
        packet.writeUInt16BE(0x0000, 119);
        packet.writeUInt16BE(0x0001, 121);
        packet.writeUInt16BE(slots + 1, 123);
        packet[125] = 0x00;
        if (data) packet.set(data.subarray(0, slots), HEADER);
        return packet;
    }

    _send(dest, data, settings, options = 0) {
        const sacnUniverse = dest.universe, ip = dest.ip;
        if (!this.socket || !ip || sacnUniverse < 1 || sacnUniverse > 63999) return;

        const seqKey = `${ip}/${sacnUniverse}`;
        const sequence = ((this._sequence.get(seqKey) || 0) + 1) & 0xff;
        this._sequence.set(seqKey, sequence);
        const packet = SACNSender.buildPacket({
            cid: this.cid, sourceName: settings.sourceName, priority: settings.priority,
            sequence, universe: sacnUniverse, data, options
        });

        const key = `${ip}/${sacnUniverse}`;
        if (!options && !this._announced.has(key)) {
            this._announced.add(key);
            console.log(`[sACN] sending universe ${sacnUniverse} to ${ip}:${SACN_PORT} (priority ${packet[108]})`);
        }

        this.socket.send(packet, 0, packet.length, SACN_PORT, ip, (err) => {
            if (err) {
                this.stats.errors++;
                if (this.stats.lastError !== err.message) console.error(`[sACN] send to ${ip} failed:`, err.message);
                this.stats.lastError = err.message;
            } else {
                this.stats.packets++;
            }
        });
    }

    send(dest, data, settings) {
        this._send(dest, data, settings);
    }

    terminate(dests, settings) {
        dests.forEach(dest => {
            for (let i = 0; i < 3; i++) this._send(dest, null, settings, OPT_TERMINATED);
            this._announced.delete(`${dest.ip}/${dest.universe}`);
        });
    }
}

module.exports = SACNSender;
