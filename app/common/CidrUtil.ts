import { BlockList, isIP } from 'node:net';

const CIDR_PREFIX_RE = /^\d{1,3}$/;

const IPV4_MAPPED_IPV6 = new BlockList();
IPV4_MAPPED_IPV6.addSubnet('::ffff:0:0', 96, 'ipv6');

export interface CidrEntry {
  address: string;
  family: 'ipv4' | 'ipv6';
  prefix: number;
}

/** True for an IPv6 address that carries an IPv4 one, in any notation (e.g. `::ffff:10.0.0.1`, `::ffff:a00:1`). */
export function isIpv4MappedIpv6(address: string): boolean {
  return isIP(address) === 6 && IPV4_MAPPED_IPV6.check(address, 'ipv6');
}

/**
 * Parse a bare IP address or a CIDR range (e.g. `10.0.0.1`, `10.0.0.0/8`, `fd00::/8`).
 * Returns undefined for anything else, including an empty or out-of-range prefix and
 * IPv4-mapped IPv6 addresses: IPv4 clients are only matched against plain IPv4 entries.
 */
export function parseCidr(entry: string): CidrEntry | undefined {
  const [address, prefix, ...rest] = entry.split('/');
  const version = isIP(address);
  if (!version || rest.length > 0 || isIpv4MappedIpv6(address)) return;
  const maxPrefix = version === 6 ? 128 : 32;
  const family = version === 6 ? 'ipv6' : 'ipv4';
  if (prefix === undefined) return { address, family, prefix: maxPrefix };
  if (!CIDR_PREFIX_RE.test(prefix) || Number(prefix) > maxPrefix) return;
  return { address, family, prefix: Number(prefix) };
}
