/**
 * OutputRouting — where each patch universe goes, for Art-Net and sACN.
 * Shared by the console server (what is sent) and the webpage (what the
 * Output & Network window shows), so both always agree.
 *
 * Settings (show file settings.artnet / settings.sacn):
 *
 *   default   ip + universeStart (+ sACN mode) — every patch universe n goes to
 *             start + n - 1. Used for universes no enabled route covers, and
 *             only while `unrouted` is true.
 *   routes    [{ id, enabled, from, count, start, ip, mode? }]
 *             patch universes from … from+count-1  →  start … start+count-1
 *             Art-Net: start = port-address, ip = broadcast or unicast target
 *             sACN:    start = sACN universe, mode = multicast | unicast (ip)
 *             Routes may overlap: a universe covered by two routes is sent twice
 *             (e.g. to two nodes by unicast).
 */
class OutputRouting {

    static get ARTNET_PORT() { return 6454; }

    static isBroadcast(ip) {
        return /\.255$/.test(String(ip || ''));
    }

    static validIp(ip) {
        const s = String(ip || '').trim();
        return /^(\d{1,3}\.){3}\d{1,3}$/.test(s) && s.split('.').every(n => Number(n) <= 255);
    }

    static sacnMulticast(universe) {
        return `239.255.${(universe >> 8) & 0xff}.${universe & 0xff}`;
    }

    /** Clean a route list from a remote (server side). */
    static cleanRoutes(routes, protocol) {
        if (!Array.isArray(routes)) return [];
        const max = protocol === 'sacn' ? 63999 : 0x7fff;
        const min = protocol === 'sacn' ? 1 : 0;
        return routes.slice(0, 256).map((r, i) => {
            r = r || {};
            const from = Math.max(1, Math.min(32768, Math.round(Number(r.from) || 1)));
            const count = Math.max(1, Math.min(512, Math.round(Number(r.count) || 1)));
            const start = Math.max(min, Math.min(max - count + 1, Math.round(Number(r.start) || min)));
            const out = {
                id: String(r.id || `r${Date.now().toString(36)}${i}`).slice(0, 40),
                enabled: r.enabled !== false,
                from, count, start,
                ip: OutputRouting.validIp(r.ip) ? String(r.ip).trim() : ''
            };
            if (protocol === 'sacn') out.mode = r.mode === 'unicast' ? 'unicast' : 'multicast';
            else if (!out.ip) out.ip = '255.255.255.255';
            return out;
        });
    }

    static _covering(routes, u) {
        return (routes || []).filter(r => r.enabled !== false && u >= r.from && u < r.from + r.count);
    }

    /** Art-Net packets for patch universe u: [{ portAddress, ip, port, route }] */
    static artnetDestinations(u, artnet) {
        const port = Number(artnet.port) || OutputRouting.ARTNET_PORT;
        const routes = OutputRouting._covering(artnet.routes, u);
        const out = routes.map(r => ({ portAddress: r.start + (u - r.from), ip: r.ip || '255.255.255.255', port, route: r.id }));
        if (!routes.length && artnet.unrouted !== false) {
            out.push({ portAddress: (u - 1) + (Number(artnet.universeStart) || 0), ip: artnet.ip, port, route: null });
        }
        return out.filter(d => d.portAddress >= 0 && d.portAddress <= 0x7fff && d.ip);
    }

    /** sACN packets for patch universe u: [{ universe, ip, multicast, route }] */
    static sacnDestinations(u, sacn) {
        const dest = (universe, mode, ip, route) => {
            const multicast = mode !== 'unicast';
            return { universe, ip: multicast ? OutputRouting.sacnMulticast(universe) : ip, multicast, route };
        };
        const routes = OutputRouting._covering(sacn.routes, u);
        const out = routes.map(r => dest(r.start + (u - r.from), r.mode, r.ip, r.id));
        if (!routes.length && sacn.unrouted !== false) {
            out.push(dest((u - 1) + (Number(sacn.universeStart) || 1), sacn.mode, sacn.ip, null));
        }
        return out.filter(d => d.universe >= 1 && d.universe <= 63999 && d.ip);
    }

    /**
     * Patch universes (n ≥ 1) that would be sent to `address` of `protocol`
     * and reach a node at nodeIp: [{ u, route }] — reverse of the destinations.
     */
    static receivedBy(protocol, address, nodeIp, artnet, sacn) {
        const settings = protocol === 'sacn' ? sacn : artnet;
        if (!settings) return [];
        const reaches = protocol === 'sacn'
            ? (mode, ip) => mode !== 'unicast' || ip === nodeIp
            : (mode, ip) => ip === nodeIp || OutputRouting.isBroadcast(ip);
        const found = [];
        const routes = (settings.routes || []).filter(r => r.enabled !== false);
        routes.forEach(r => {
            const u = r.from + (address - r.start);
            if (address >= r.start && address < r.start + r.count && reaches(r.mode, r.ip)) found.push({ u, route: r.id });
        });
        if (settings.unrouted !== false) {
            const start = protocol === 'sacn' ? (Number(settings.universeStart) || 1) : (Number(settings.universeStart) || 0);
            const u = address - start + 1;
            const covered = u >= 1 && OutputRouting._covering(settings.routes, u).length > 0;
            if (u >= 1 && !covered && reaches(settings.mode, settings.ip)) found.push({ u, route: null });
        }
        return found;
    }
}

globalThis.OutputRouting = OutputRouting;
if (typeof module !== 'undefined') module.exports = OutputRouting;
