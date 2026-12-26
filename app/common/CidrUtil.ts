import { isIP } from 'node:net';

const CIDR_PREFIX_RE = /^\d{1,3}$/;

export interface CidrEntry {
  address: string;
  family: 'ipv4' | 'ipv6';
  prefix: number;
}

/**
 * Parse a bare IP address or a CIDR range (e.g. `10.0.0.1`, `10.0.0.0/8`, `fd00::/8`).
 * Returns undefined for anything else, including an empty or out-of-range prefix.
 */
export function parseCidr(entry: string): CidrEntry | undefined {
  const [address, prefix, ...rest] = entry.split('/');
  const version = isIP(address);
  if (!version || rest.length > 0) return;
  const maxPrefix = version === 6 ? 128 : 32;
  const family = version === 6 ? 'ipv6' : 'ipv4';
  if (prefix === undefined) return { address, family, prefix: maxPrefix };
  if (!CIDR_PREFIX_RE.test(prefix) || Number(prefix) > maxPrefix) return;
  return { address, family, prefix: Number(prefix) };
}
