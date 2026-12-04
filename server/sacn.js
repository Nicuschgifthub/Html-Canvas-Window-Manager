/**
 * sACN (ANSI E1.31) sender — one UDP socket, E1.31 data packets.
 *
 * Multicast: sACN universe n goes to 239.255.<n >> 8>.<n & 255>:5568, every
 * receiver on the network that listens to that universe picks it up.
 * Unicast: to one IP. Which universe goes where (default + routes) is decided
 * by OutputRouting.sacnDestinations.
 *
 * The CID (the source's identity) is derived from the host name, so receivers
 * see the same source after a restart. Universes that stop being sent (output
 * off, universe start / target changed) get three "stream terminated" packets
 * so receivers drop this source right away instead of waiting for the timeout.
 */
const dgram = require('dgram');
const crypto = require('crypto');
const os = require('os');

const SACN_PORT = 5568;
const HEADER = 126;           // bytes before the DMX slots
const OPT_TERMINATED = 0x40;

class SACNSender {
    constructor() {
        this.socket = null;
        this.stats = { packets: 0, errors: 0, lastError: null };
        this.cid = crypto.createHash('md5').update(`vt-dmx-console:${os.hostname()}`).digest(); // 16 bytes
        this._sequence = new Map();   // sACN universe → sequence number
        this._announced = new Set();
        this._open();
    }

    _open() {
        const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
        sock.on('error', (err) => console.error('[sACN] UDP socket error:', err));
        sock.bind(0, () => {
            try { sock.setMulticastTTL(8); } catch (e) { /* not fatal */ }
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

        // root layer
        packet.writeUInt16BE(0x0010, 0);                 // preamble size
        packet.writeUInt16BE(0x0000, 2);                 // postamble size
        packet.write('ASC-E1.17\0\0\0', 4, 'ascii');     // ACN packet identifier
        packet.writeUInt16BE(fl(packet.length - 16), 16);
        packet.writeUInt32BE(0x00000004, 18);            // VECTOR_ROOT_E131_DATA
        cid.copy(packet, 22, 0, 16);

        // framing layer
        packet.writeUInt16BE(fl(packet.length - 38), 38);
        packet.writeUInt32BE(0x00000002, 40);            // VECTOR_E131_DATA_PACKET
        packet.write(String(sourceName || 'VT DMX Console').slice(0, 63), 44, 'utf8'); // 64 bytes, null padded
        packet[108] = Math.max(0, Math.min(200, Number(priority) || 100));
        packet.writeUInt16BE(0, 109);                    // sync address: none
        packet[111] = sequence & 0xff;
        packet[112] = options;
        packet.writeUInt16BE(universe, 113);

        // DMP layer
        packet.writeUInt16BE(fl(packet.length - 115), 115);
        packet[117] = 0x02;                              // VECTOR_DMP_SET_PROPERTY
        packet[118] = 0xa1;                              // address type & data type
        packet.writeUInt16BE(0x0000, 119);               // first property address
        packet.writeUInt16BE(0x0001, 121);               // address increment
        packet.writeUInt16BE(slots + 1, 123);            // property value count (start code + slots)
        packet[125] = 0x00;                              // DMX start code
        if (data) packet.set(data.subarray(0, slots), HEADER);
        return packet;
    }

    /** dest: { universe, ip } (OutputRouting.sacnDestinations), settings: { priority, sourceName } */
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

    /** Tell receivers these streams stop (3 packets each, as E1.31 asks). dests: [{ universe, ip }] */
    terminate(dests, settings) {
        dests.forEach(dest => {
            for (let i = 0; i < 3; i++) this._send(dest, null, settings, OPT_TERMINATED);
            this._announced.delete(`${dest.ip}/${dest.universe}`);
        });
    }
}

module.exports = SACNSender;
