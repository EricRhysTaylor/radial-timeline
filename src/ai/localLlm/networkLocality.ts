/*
 * Radial Timeline (tm) Plugin for Obsidian
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * Whether a Local server address stays on the author's computer or local
 * network.
 *
 * Local servers are reached over plain http on purpose (Ollama and LM Studio
 * serve nothing else). The transport sends plain http without asking only to
 * this computer (isLoopbackUrl). A server elsewhere on the network over plain
 * http needs the author's opt-in (Allow unencrypted connections), because the
 * manuscript text in each request crosses the network unencrypted. Settings
 * warns as well when such an address leaves the local network entirely.
 *
 * Local or private: `localhost` and `*.localhost`, `*.local` (mDNS), the
 * unspecified addresses 0.0.0.0 and :: (which reach this computer), IPv4 loopback
 * 127.0.0.0/8, private 10/8, 172.16/12, 192.168/16 and link-local 169.254/16,
 * and IPv6 loopback ::1, unique-local fc00::/7 and link-local fe80::/10,
 * including IPv4 addresses written as IPv4-mapped IPv6. Any other name is
 * treated as off-network: a name could resolve anywhere, and this check does
 * no lookups.
 */

function ipv4Octets(host: string): number[] | null {
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return null;
    const octets = host.split('.').map(Number);
    return octets.every(octet => octet <= 255) ? octets : null;
}

function isLocalIpv4([a, b]: number[]): boolean {
    return a === 127
        || a === 10
        || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && b === 168)
        || (a === 169 && b === 254)
        || (a === 0 && b === 0);
}

/** Expands an IPv6 address (no brackets, no zone) to its eight 16-bit groups. */
function ipv6Groups(host: string): number[] | null {
    if (!host.includes(':')) return null;
    let text = host;
    // A trailing dotted IPv4 (`::ffff:10.0.0.1`) becomes its two hex groups.
    const dotted = text.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (dotted) {
        const octets = ipv4Octets(dotted[2]);
        if (!octets) return null;
        text = `${dotted[1]}${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
    }
    const halves = text.split('::');
    if (halves.length > 2) return null;
    const parse = (part: string): number[] | null => {
        if (part === '') return [];
        const groups = part.split(':');
        if (!groups.every(group => /^[0-9a-f]{1,4}$/i.test(group))) return null;
        return groups.map(group => parseInt(group, 16));
    };
    const head = parse(halves[0]);
    const tail = halves.length === 2 ? parse(halves[1]) : [];
    if (!head || !tail) return null;
    if (halves.length === 1) return head.length === 8 ? head : null;
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    return [...head, ...new Array<number>(missing).fill(0), ...tail];
}

function isLocalIpv6(groups: number[]): boolean {
    const leadingZero = groups.slice(0, 5).every(group => group === 0);
    if (leadingZero && groups[5] === 0 && groups[6] === 0 && (groups[7] === 1 || groups[7] === 0)) return true; // ::1 and ::
    if (leadingZero && groups[5] === 0xffff) {
        return isLocalIpv4([groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff]);
    }
    return (groups[0] & 0xfe00) === 0xfc00 || (groups[0] & 0xffc0) === 0xfe80;
}

/** The URL's host, lower-case, without IPv6 brackets, zone or trailing dot; null when it does not parse. */
function hostOf(url: string): string | null {
    let hostname: string;
    try {
        hostname = new URL(url.trim()).hostname.toLowerCase();
    } catch { // SAFE: a URL that does not parse has no host; callers treat null as not local
        return null;
    }
    const host = hostname.replace(/^\[|\]$/g, '').replace(/%.*$/, '').replace(/\.$/, '');
    return host || null;
}

/**
 * True when the URL's host is this computer by name or address: `localhost`
 * and `*.localhost`, IPv4 127.0.0.0/8 (also written as IPv4-mapped IPv6),
 * IPv6 ::1, and the unspecified addresses 0.0.0.0 and ::, which connect to
 * this computer (an Ollama set up with OLLAMA_HOST=0.0.0.0 is often entered
 * that way). No lookups: every other name could resolve anywhere.
 */
export function isLoopbackUrl(url: string): boolean {
    const host = hostOf(url);
    if (!host) return false;
    if (host === 'localhost' || host.endsWith('.localhost')) return true;
    const octets = ipv4Octets(host);
    if (octets) return octets[0] === 127 || octets.every(octet => octet === 0);
    const groups = ipv6Groups(host);
    if (!groups || !groups.slice(0, 5).every(group => group === 0)) return false;
    if (groups[5] === 0 && groups[6] === 0 && (groups[7] === 1 || groups[7] === 0)) return true; // ::1 and ::
    return groups[5] === 0xffff && (groups[6] >> 8) === 127;
}

/**
 * True for a plain-http address that is not this computer: the transport
 * sends to it only when the author has turned on Allow unencrypted
 * connections for the Local server.
 */
export function isUnencryptedNetworkUrl(url: string): boolean {
    let protocol: string;
    try {
        protocol = new URL(url.trim()).protocol;
    } catch {
        return false;
    }
    return protocol === 'http:' && !isLoopbackUrl(url);
}

/** True when the URL's host is this computer or a private or link-local network address. */
export function isLocalOrPrivateHost(url: string): boolean {
    const host = hostOf(url);
    if (!host) return false;
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
    const octets = ipv4Octets(host);
    if (octets) return isLocalIpv4(octets);
    const groups = ipv6Groups(host);
    return groups ? isLocalIpv6(groups) : false;
}

/** True for a plain-http address that leaves the computer and local network. */
export function isUnencryptedOffNetworkUrl(url: string): boolean {
    let protocol: string;
    try {
        protocol = new URL(url.trim()).protocol;
    } catch {
        return false;
    }
    return protocol === 'http:' && !isLocalOrPrivateHost(url);
}
