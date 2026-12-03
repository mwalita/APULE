/**
 * Makes the APULE Server reachable as "apule-server.local" on the office network, whatever its IP address is.
 *
 * Windows 10/11 (and macOS, Linux, phones) resolve *.local names by asking the network over multicast DNS.
 * We answer those questions for our fixed name with this computer's current address, so clients never
 * need to know the IP, and a new IP from the router does not break anything. No router or DNS server setup needed.
 */
import makeMdns from 'multicast-dns';
import { networkInterfaces } from 'node:os';
import { SERVER_HOSTNAME } from '../shared/api.ts';

interface Iface {
  address: string;
  netmask: string;
}

const toInt = (ip: string) => ip.split('.').reduce((a, o) => ((a << 8) | Number(o)) >>> 0, 0);

function ipv4Interfaces(): Iface[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a): a is NonNullable<typeof a> => !!a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .map((a) => ({ address: a.address, netmask: a.netmask }));
}

/** Prefer the address on the same subnet as whoever asked (e.g. the Wi-Fi adapter, not a VPN or Ethernet one). */
export function addressesFor(asker: string, ifaces = ipv4Interfaces()): string[] {
  const same = ifaces.filter((i) => (toInt(i.address) & toInt(i.netmask)) === (toInt(asker) & toInt(i.netmask)));
  return (same.length ? same : ifaces).map((i) => i.address);
}

export function startNameResponder(name = SERVER_HOSTNAME): () => void {
  const mdns = makeMdns();
  const lower = name.toLowerCase();
  mdns.on('query', (query, rinfo) => {
    const wantsA = query.questions.some((q) => q.name.toLowerCase() === lower && (q.type === 'A' || (q.type as string) === 'ANY'));
    if (!wantsA) return;
    const answers = addressesFor(rinfo.address).map((ip) => ({ name, type: 'A' as const, ttl: 120, flush: true, data: ip }));
    if (answers.length) mdns.respond({ answers });
  });
  mdns.on('error', (err) => console.error('mDNS name responder error', err));
  return () => mdns.destroy();
}
