import { isIP } from 'node:net';
import dns from 'node:dns';

/** True if the IP is loopback, private, link-local, CGNAT, multicast, reserved, or unspecified. */
export function isBlockedIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 192 && b === 0)
      || (a === 198 && (b === 18 || b === 19))
    );
  }
  if (v === 6) {
    const l = ip.toLowerCase();
    const mapped = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isBlockedIp(mapped[1]);
    return l === '::' || l === '::1' || l.startsWith('fc') || l.startsWith('fd')
      || l.startsWith('fe8') || l.startsWith('fe9') || l.startsWith('fea') || l.startsWith('feb')
      || l.startsWith('ff') || l.startsWith('::ffff:');
  }
  return true; // not an IP: treat as blocked when used where an IP is required
}

export class BlockedDestinationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedDestinationError';
  }
}

/** Validates scheme and literal-host. DNS results are validated by guardedLookup at connect time. */
export function assertUrlAllowed(raw: string, allowPrivate = false): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new BlockedDestinationError(`Invalid URL: ${raw}`); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new BlockedDestinationError(`Only http/https allowed, got ${u.protocol}`);
  }
  if (allowPrivate) return u;
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new BlockedDestinationError(`Blocked host: ${host}`);
  }
  if (isIP(host) && isBlockedIp(host)) throw new BlockedDestinationError(`Blocked IP: ${host}`);
  return u;
}

/**
 * dns.lookup replacement used by http(s).request, so the IP actually connected to is the one checked
 * (defeats DNS rebinding between validation and connection).
 */
export function guardedLookup(allowPrivate: boolean): typeof dns.lookup {
  return ((hostname: string, options: any, callback: any) => {
    const cb = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'function' ? {} : options;
    dns.lookup(hostname, { ...opts, all: true }, (err, addrs) => {
      if (err) return cb(err);
      const list = addrs as unknown as dns.LookupAddress[];
      if (!allowPrivate) {
        const bad = list.find((a) => isBlockedIp(a.address));
        if (bad) return cb(new BlockedDestinationError(`${hostname} resolves to blocked address ${bad.address}`));
      }
      if (opts.all) return cb(null, list);
      return cb(null, list[0].address, list[0].family);
    });
  }) as unknown as typeof dns.lookup;
}
