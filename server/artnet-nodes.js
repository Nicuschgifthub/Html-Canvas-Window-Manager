/**
 * ArtNetNodes — finds the Art-Net nodes on the network and configures them.
 *
 * Discovery: ArtPoll goes to the directed broadcast of every IPv4 interface
 * every POLL_MS; every node answers with one ArtPollReply per bind index (a
 * node with 2 DMX ports often reports them as bind index 1 and 2, up to 4
 * ports each). The replies are kept per node (IP + MAC) with its ports.
 *
 * Configuration (unicast to the node, it answers with a new ArtPollReply):
 *   ArtAddress   short / long name, Net + Sub-Net + Universe of a port
 *                (= the 15-bit port-address), plus one command per packet:
 *                locate LED, merge HTP / LTP, Art-Net / sACN, direction,
 *                fail-safe, output style, RDM, cancel merge, clear output
 *   ArtIpProg    query or set IP, subnet mask, gateway, DHCP — the reply
 *                (ArtIpProgReply) is kept as node.ipProg
 *
 * Uses the ArtNetSender's socket: nodes answer to port 6454, so discovery only
 * works when that socket got 6454 (another lighting app on this computer can
 * hold it).
 */
const os = require('os');

const ARTNET_PORT = 6454;
const POLL_MS = 3000;
const OFFLINE_MS = 10000;     // no reply for this long → offline (kept in the list)
const FORGET_MS = 5 * 60000;  // … and gone after this

const OP = { POLL: 0x2000, POLL_REPLY: 0x2100, ADDRESS: 0x6000, IP_PROG: 0xf800, IP_PROG_REPLY: 0xf900 };

/** ArtAddress commands. Port specific ones get the port index (0..3) added. */
const CMD = {
    none: 0x00, cancelMerge: 0x01, ledNormal: 0x02, ledMute: 0x03, ledLocate: 0x04, resetRx: 0x05,
    failHold: 0x08, failZero: 0x09, failFull: 0x0a, failScene: 0x0b, failRecord: 0x0c,
    mergeLtp: 0x10, directionOutput: 0x20, directionInput: 0x30, mergeHtp: 0x50,
    artnet: 0x60, sacn: 0x70, clearOutput: 0x90, styleDelta: 0xa0, styleConstant: 0xb0,
    rdmEnable: 0xc0, rdmDisable: 0xd0
};
const PORT_CMDS = new Set(['mergeLtp', 'directionOutput', 'directionInput', 'mergeHtp', 'artnet', 'sacn', 'clearOutput', 'styleDelta', 'styleConstant', 'rdmEnable', 'rdmDisable']);

const FAILSAFE = ['hold', 'zero', 'full', 'scene'];

class ArtNetNodes {
    /** @param {ArtNetSender} sender  owns the UDP socket */
    constructor(sender) {
        this.sender = sender;
        this.binds = new Map();      // `${ip}|${bindIndex}` → parsed ArtPollReply
        this.ipProg = new Map();     // ip → last ArtIpProgReply
        this.lastPoll = 0;
        this.onChange = null;
        sender.onPacket = (msg, rinfo) => this._receive(msg, rinfo);
        this._timer = setInterval(() => this.poll(), POLL_MS);
        setTimeout(() => this.poll(), 500);
    }

    // ── packets ──────────────────────────────────────────────────────────

    static header(opCode, length) {
        const p = Buffer.alloc(length);
        p.write('Art-Net', 0, 'ascii');
        p.writeUInt16LE(opCode, 8);
        p[10] = 0; p[11] = 14;                           // protocol version 14
        return p;
    }

    static buildPoll() {
        const p = ArtNetNodes.header(OP.POLL, 14);
        p[12] = 0x02;                                    // send ArtPollReply when something changes
        return p;
    }

    /**
     * changes: { bindIndex, shortName?, longName?, port?: 0..3, portAddress?, input?: bool, command? }
     * Every field left out is sent as "no change".
     */
    static buildAddress(changes) {
        const p = ArtNetNodes.header(OP.ADDRESS, 107);
        p[12] = 0x7f;                                    // NetSwitch: no change
        p[13] = Number(changes.bindIndex) || 0;
        if (changes.shortName != null) p.write(String(changes.shortName).slice(0, 17), 14, 'latin1');
        if (changes.longName != null) p.write(String(changes.longName).slice(0, 63), 32, 'latin1');
        for (let i = 0; i < 4; i++) { p[96 + i] = 0x7f; p[100 + i] = 0x7f; }   // SwIn / SwOut: no change
        p[104] = 0x7f;                                   // SubSwitch: no change
        p[105] = 0xff;                                   // AcnPriority: no change
        if (changes.portAddress != null) {
            const pa = Number(changes.portAddress) & 0x7fff;
            const port = Number(changes.port) || 0;
            p[12] = 0x80 | (pa >> 8);
            p[104] = 0x80 | ((pa >> 4) & 0x0f);
            p[(changes.input ? 96 : 100) + port] = 0x80 | (pa & 0x0f);
        }
        if (changes.command) {
            const base = CMD[changes.command];
            p[106] = PORT_CMDS.has(changes.command) ? base + (Number(changes.port) || 0) : base;
        }
        return p;
    }

    /** { ip?, mask?, gateway?, dhcp?, reset? } — nothing set = only ask for the current values */
    static buildIpProg(prog = {}) {
        const p = ArtNetNodes.header(OP.IP_PROG, 34);
        let cmd = 0;
        const put = (offset, ip) => String(ip).split('.').forEach((n, i) => { p[offset + i] = Number(n) & 0xff; });
        if (prog.dhcp) cmd |= 0x40;
        if (prog.reset) cmd |= 0x08;
        if (prog.ip) { cmd |= 0x04; put(16, prog.ip); }
        if (prog.mask) { cmd |= 0x02; put(20, prog.mask); }
        if (prog.gateway) { cmd |= 0x10; put(26, prog.gateway); }
        if (cmd) cmd |= 0x80;                            // enable programming
        p[14] = cmd;
        return p;
    }

    static _str(buf, from, to) {
        const s = buf.toString('latin1', from, to);
        const end = s.indexOf('\0');
        return (end < 0 ? s : s.slice(0, end)).trim();
    }

    static _ip(buf, at) {
        return [buf[at], buf[at + 1], buf[at + 2], buf[at + 3]].join('.');
    }

    static parsePollReply(m) {
        const status1 = m[23], status2 = m.length > 212 ? m[212] : 0, status3 = m.length > 217 ? m[217] : 0;
        const net = m[18] & 0x7f, sub = m[19] & 0x0f;
        const numPorts = Math.min(4, m.readUInt16BE(172));
        const ports = [];
        for (let i = 0; i < numPorts; i++) {
            const type = m[174 + i];
            const goodIn = m[178 + i], goodOut = m[182 + i];
            const goodOutB = m.length > 216 ? m[213 + i] : 0;
            const canOut = !!(type & 0x80), canIn = !!(type & 0x40);
            const swIn = m[186 + i] & 0x0f, swOut = m[190 + i] & 0x0f;
            ports.push({
                index: i,
                canOutput: canOut, canInput: canIn,
                protocol: ['DMX512', 'MIDI', 'Avab', 'Colortran CMX', 'ADB 62.5', 'Art-Net', 'DALI'][type & 0x3f] || `type ${type & 0x3f}`,
                outputAddress: (net << 8) | (sub << 4) | swOut,
                inputAddress: (net << 8) | (sub << 4) | swIn,
                output: {
                    data: !!(goodOut & 0x80), merging: !!(goodOut & 0x08), shortCircuit: !!(goodOut & 0x04),
                    ltp: !!(goodOut & 0x02), sacn: !!(goodOut & 0x01),
                    rdmDisabled: !!(goodOutB & 0x80), continuous: !!(goodOutB & 0x40)
                },
                input: { data: !!(goodIn & 0x80), disabled: !!(goodIn & 0x08), errors: !!(goodIn & 0x04) }
            });
        }
        return {
            ip: ArtNetNodes._ip(m, 10),
            bindIp: m.length > 210 ? ArtNetNodes._ip(m, 207) : null,
            bindIndex: m.length > 211 ? m[211] : 0,
            firmware: `${m[16]}.${m[17]}`,
            oem: m.readUInt16BE(20).toString(16).padStart(4, '0'),
            esta: m.readUInt16LE(24).toString(16).padStart(4, '0'),
            net, sub,
            shortName: ArtNetNodes._str(m, 26, 44),
            longName: ArtNetNodes._str(m, 44, 108),
            report: ArtNetNodes._str(m, 108, 172),
            style: m[200],
            mac: [...m.subarray(201, 207)].map(b => b.toString(16).padStart(2, '0')).join(':'),
            indicator: ['unknown', 'locate', 'mute', 'normal'][(status1 >> 6) & 3],
            programmedBy: ['unknown', 'front panel', 'network / web', 'not used'][(status1 >> 4) & 3],
            caps: {
                webConfig: !!(status2 & 0x01), dhcpActive: !!(status2 & 0x02), dhcpCapable: !!(status2 & 0x04),
                bits15: !!(status2 & 0x08), sacnSwitch: !!(status2 & 0x10), styleSwitch: !!(status2 & 0x40),
                rdmSwitch: !!(status2 & 0x80), failsafe: !!(status3 & 0x20), directionSwitch: !!(status3 & 0x08)
            },
            failsafe: FAILSAFE[(status3 >> 6) & 3],
            ports
        };
    }

    // ── network ──────────────────────────────────────────────────────────

    /** Directed broadcast address of every IPv4 interface (192.168.2.255 …). */
    static broadcasts() {
        const out = new Set();
        Object.values(os.networkInterfaces()).flat().forEach(a => {
            if (!a || a.internal || (a.family !== 'IPv4' && a.family !== 4)) return;
            const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
            out.add(ip.map((n, i) => (n & mask[i]) | (~mask[i] & 255)).join('.'));
        });
        return [...out];
    }

    static localAddresses() {
        return Object.values(os.networkInterfaces()).flat()
            .filter(a => a && !a.internal && (a.family === 'IPv4' || a.family === 4))
            .map(a => `${a.address}/${a.netmask}`);
    }

    _sendTo(ip, packet) {
        const sock = this.sender.socket;
        if (!sock) throw new Error('Art-Net socket not open yet');
        sock.send(packet, 0, packet.length, ARTNET_PORT, ip, (err) => {
            if (err) console.error(`[Art-Net nodes] send to ${ip} failed:`, err.message);
        });
    }

    poll() {
        if (!this.sender.socket) return false;
        this.lastPoll = Date.now();
        const p = ArtNetNodes.buildPoll();
        ArtNetNodes.broadcasts().forEach(ip => this._sendTo(ip, p));
        this._expire();
        return true;
    }

    _expire() {
        const now = Date.now();
        let changed = false;
        this.binds.forEach((b, key) => { if (now - b.seenAt > FORGET_MS) { this.binds.delete(key); changed = true; } });
        if (changed) this._changed();
    }

    _receive(m, rinfo) {
        if (m.length < 12 || m.toString('ascii', 0, 8) !== 'Art-Net\0') return;
        const op = m.readUInt16LE(8);
        if (op === OP.POLL_REPLY && m.length >= 207) {
            const reply = ArtNetNodes.parsePollReply(m);
            reply.from = rinfo.address;
            reply.seenAt = Date.now();
            const key = `${reply.ip}|${reply.bindIndex}`;
            const before = this.binds.get(key);
            this.binds.set(key, reply);
            if (!before || JSON.stringify({ ...before, seenAt: 0 }) !== JSON.stringify({ ...reply, seenAt: 0 })) this._changed();
        } else if (op === OP.IP_PROG_REPLY && m.length >= 27) {
            this.ipProg.set(rinfo.address, {
                ip: ArtNetNodes._ip(m, 16), mask: ArtNetNodes._ip(m, 20),
                gateway: m.length >= 32 ? ArtNetNodes._ip(m, 28) : null,
                dhcp: !!(m[26] & 0x40), at: Date.now()
            });
            this._changed();
        }
    }

    _changed() {
        if (typeof this.onChange === 'function') this.onChange();
    }

    // ── API for the remotes (REMOTE_API.ArtNetNodes) ─────────────────────

    /** Nodes grouped by IP + MAC, each with its ports in bind order. */
    list() {
        const now = Date.now();
        const nodes = new Map();
        [...this.binds.values()].sort((a, b) => a.bindIndex - b.bindIndex).forEach(b => {
            const key = `${b.ip}|${b.mac}`;
            if (!nodes.has(key)) {
                nodes.set(key, {
                    id: key, ip: b.ip, mac: b.mac, longName: b.longName, firmware: b.firmware,
                    oem: b.oem, esta: b.esta, report: b.report, indicator: b.indicator,
                    programmedBy: b.programmedBy, caps: b.caps, failsafe: b.failsafe,
                    seenAgo: now - b.seenAt, ipProg: this.ipProg.get(b.ip) || null, ports: []
                });
            }
            const n = nodes.get(key);
            n.seenAgo = Math.min(n.seenAgo, now - b.seenAt);
            if (b.indicator === 'locate') n.indicator = 'locate';
            b.ports.forEach(p => n.ports.push({ ...p, bindIndex: b.bindIndex, shortName: b.shortName, net: b.net, sub: b.sub, failsafe: b.failsafe }));
        });
        const out = [...nodes.values()].map(n => ({ ...n, online: n.seenAgo < OFFLINE_MS }));
        out.sort((a, b) => a.ip.split('.').map(Number).reduce((x, v) => x * 256 + v, 0) - b.ip.split('.').map(Number).reduce((x, v) => x * 256 + v, 0));
        return {
            nodes: out,
            sourcePort: this.sender.boundPort,
            interfaces: ArtNetNodes.localAddresses(),
            lastPollAgo: now - this.lastPoll
        };
    }

    _bindsOf(ip) {
        return [...this.binds.values()].filter(b => b.ip === ip);
    }

    _checkIp(ip) {
        if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(String(ip)) || String(ip).split('.').some(n => Number(n) > 255)) throw new Error(`Invalid IP "${ip}"`);
        return String(ip);
    }

    /** Ask the node again right away (after a change). */
    _refresh(ip) {
        setTimeout(() => { if (this.sender.socket) this._sendTo(ip, ArtNetNodes.buildPoll()); }, 250);
    }

    /** Long name goes to every bind index of the node, short name to the given one. */
    setNames(ip, bindIndex, { shortName = null, longName = null } = {}) {
        ip = this._checkIp(ip);
        if (shortName != null) this._sendTo(ip, ArtNetNodes.buildAddress({ bindIndex, shortName: String(shortName) || ' ' }));
        if (longName != null) {
            const binds = this._bindsOf(ip).map(b => b.bindIndex);
            (binds.length ? binds : [bindIndex]).forEach(bi => this._sendTo(ip, ArtNetNodes.buildAddress({ bindIndex: bi, longName: String(longName) || ' ' })));
        }
        this._refresh(ip);
        return true;
    }

    /** Port-address (0..32767) of one port. Net + Sub-Net are shared by the ports of the bind index. */
    setPortAddress(ip, bindIndex, port, portAddress, input = false) {
        ip = this._checkIp(ip);
        const pa = Number(portAddress);
        if (!Number.isInteger(pa) || pa < 0 || pa > 0x7fff) throw new Error('Port-address 0 – 32767');
        this._sendTo(ip, ArtNetNodes.buildAddress({ bindIndex, port, portAddress: pa, input: !!input }));
        this._refresh(ip);
        return true;
    }

    /** One ArtAddress command (see CMD); port-specific ones need `port`. */
    command(ip, bindIndex, command, port = 0) {
        ip = this._checkIp(ip);
        if (!(command in CMD)) throw new Error(`Unknown command "${command}"`);
        this._sendTo(ip, ArtNetNodes.buildAddress({ bindIndex, port, command }));
        this._refresh(ip);
        return true;
    }

    /** Locate on / off — the LED of every bind index of the node. */
    locate(ip, on) {
        ip = this._checkIp(ip);
        const binds = this._bindsOf(ip).map(b => b.bindIndex);
        (binds.length ? binds : [0]).forEach(bi => this._sendTo(ip, ArtNetNodes.buildAddress({ bindIndex: bi, command: on ? 'ledLocate' : 'ledNormal' })));
        this._refresh(ip);
        return true;
    }

    ipQuery(ip) {
        this._sendTo(this._checkIp(ip), ArtNetNodes.buildIpProg());
        return true;
    }

    /** prog: { ip?, mask?, gateway?, dhcp?, reset? } — the node may reboot and come back on the new IP. */
    ipProgram(ip, prog = {}) {
        ip = this._checkIp(ip);
        const clean = {};
        ['ip', 'mask', 'gateway'].forEach(k => { if (prog[k]) clean[k] = this._checkIp(prog[k]); });
        if (prog.dhcp) clean.dhcp = true;
        if (prog.reset) clean.reset = true;
        if (!Object.keys(clean).length) throw new Error('Nothing to program');
        this._sendTo(ip, ArtNetNodes.buildIpProg(clean));
        setTimeout(() => this.poll(), 1500);
        return true;
    }
}

module.exports = ArtNetNodes;
