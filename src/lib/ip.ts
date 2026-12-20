const IPV4_RE =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

export function isIpv4(value: string): boolean {
  return IPV4_RE.test(value.trim());
}

export function ipv4ToInt(ip: string): number | null {
  if (!isIpv4(ip)) return null;
  return ip.split(".").reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

export function intToIpv4(value: number): string {
  return [
    (value >>> 24) & 255,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255,
  ].join(".");
}

export function cidrDesdeIpMascara(ip: string, mask?: string): string | null {
  if (!isIpv4(ip) || !mask || !isIpv4(mask)) return null;
  const ipInt = ipv4ToInt(ip);
  const maskInt = ipv4ToInt(mask);
  if (ipInt === null || maskInt === null) return null;
  let prefix = 0;
  let seenZero = false;
  for (let bit = 31; bit >= 0; bit -= 1) {
    const on = ((maskInt >>> bit) & 1) === 1;
    if (on && seenZero) return null;
    if (on) prefix += 1;
    else seenZero = true;
  }
  const network = (ipInt & maskInt) >>> 0;
  return `${intToIpv4(network)}/${prefix}`;
}

export function ipv4EnCidr(ip: string, cidr: string): boolean {
  const parsed = parseCidr(cidr);
  const ipInt = ipv4ToInt(ip);
  if (!parsed || ipInt === null) return false;
  const mask = parsed.prefix === 0 ? 0 : (0xffffffff << (32 - parsed.prefix)) >>> 0;
  return ((ipInt & mask) >>> 0) === parsed.network;
}

export function parseCidr(input: string): { base: string; prefix: number; network: number; size: number } | null {
  const trimmed = input.trim();
  const match = trimmed.match(/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/);
  if (!match) return null;
  const ip = match[1];
  const prefix = Number(match[2]);
  if (!isIpv4(ip) || prefix < 0 || prefix > 32) return null;
  const ipInt = ipv4ToInt(ip);
  if (ipInt === null) return null;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (ipInt & mask) >>> 0;
  const size = 2 ** (32 - prefix);
  return { base: intToIpv4(network), prefix, network, size };
}

export function expandCidr(input: string, maxHosts = 256): string[] {
  const parsed = parseCidr(input);
  if (!parsed) return [];
  if (parsed.size > maxHosts + 2 && parsed.prefix < 32) {
    throw new Error(
      `El rango ${input} tiene ${parsed.size} direcciones. El máximo permitido es /${32 - Math.log2(maxHosts)} (${maxHosts} hosts útiles).`,
    );
  }
  if (parsed.prefix === 32) return [parsed.base];
  if (parsed.prefix === 31) {
    return [intToIpv4(parsed.network), intToIpv4(parsed.network + 1)];
  }
  const hosts: string[] = [];
  const first = parsed.network + 1;
  const last = parsed.network + parsed.size - 2;
  for (let current = first; current <= last; current += 1) {
    hosts.push(intToIpv4(current >>> 0));
    if (hosts.length >= maxHosts) break;
  }
  return hosts;
}

function inRange(ipInt: number, cidr: string): boolean {
  const parsed = parseCidr(cidr);
  if (!parsed) return false;
  const mask = parsed.prefix === 0 ? 0 : (0xffffffff << (32 - parsed.prefix)) >>> 0;
  return ((ipInt & mask) >>> 0) === parsed.network;
}

export function isPrivateOrReservedIpv4(ip: string): boolean {
  const ipInt = ipv4ToInt(ip);
  if (ipInt === null) return true;
  const reserved = [
    "0.0.0.0/8",
    "10.0.0.0/8",
    "100.64.0.0/10",
    "127.0.0.0/8",
    "169.254.0.0/16",
    "172.16.0.0/12",
    "192.0.0.0/24",
    "192.0.2.0/24",
    "192.168.0.0/16",
    "198.18.0.0/15",
    "198.51.100.0/24",
    "203.0.113.0/24",
    "224.0.0.0/4",
    "240.0.0.0/4",
  ];
  return reserved.some((cidr) => inRange(ipInt, cidr));
}

export function isCgnat(ip: string): boolean {
  const ipInt = ipv4ToInt(ip);
  if (ipInt === null) return false;
  return inRange(ipInt, "100.64.0.0/10");
}

export function isRfc1918(ip: string): boolean {
  const ipInt = ipv4ToInt(ip);
  if (ipInt === null) return false;
  return (
    inRange(ipInt, "10.0.0.0/8") ||
    inRange(ipInt, "172.16.0.0/12") ||
    inRange(ipInt, "192.168.0.0/16")
  );
}

export function classifyAddress(ip: string): "rfc1918" | "cgnat" | "loopback" | "linklocal" | "publica" | "reservada" {
  if (!isIpv4(ip)) return "reservada";
  if (ip.startsWith("127.")) return "loopback";
  if (ip.startsWith("169.254.")) return "linklocal";
  if (isCgnat(ip)) return "cgnat";
  if (isRfc1918(ip)) return "rfc1918";
  if (isPrivateOrReservedIpv4(ip)) return "reservada";
  return "publica";
}

export function ipv4DesdeLookup(address: string): string | null {
  const value = address.trim().toLowerCase();
  if (isIpv4(value)) return value;
  const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  return mapped && isIpv4(mapped[1]) ? mapped[1] : null;
}

export function isLikelyHostname(value: string): boolean {
  const host = value.trim().toLowerCase();
  if (!host || host.length > 253) return false;
  if (isIpv4(host)) return true;
  if (host === "localhost") return false;
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return false;
  return /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/i.test(host);
}

export function normalizeTarget(raw: string): string {
  let value = raw.trim().replace(/^https?:\/\//i, "");
  value = value.split("/")[0] ?? "";
  value = value.split("?")[0] ?? "";
  value = value.split("#")[0] ?? "";
  const at = value.lastIndexOf("@");
  if (at >= 0) value = value.slice(at + 1);
  return value.replace(/:\d+$/, "").replace(/\.$/, "");
}

export const CLARO_ROUTER_PRESETS = [
  { ip: "192.168.0.1", label: "ONT / router 192.168.0.1" },
  { ip: "192.168.1.1", label: "Router 192.168.1.1" },
  { ip: "192.168.100.1", label: "ONT 192.168.100.1" },
  { ip: "192.168.18.1", label: "Router Claro 192.168.18.1" },
];

export const CIDR_PRESETS = [
  "192.168.0.0/24",
  "192.168.1.0/24",
  "192.168.100.0/24",
  "192.168.18.0/24",
  "10.0.0.0/24",
  "100.64.0.0/24",
];

export const CDN_PRESETS = [
  { host: "www.cloudflare.com", label: "CDN Cloudflare" },
  { host: "aws.amazon.com", label: "CDN CloudFront (AWS)" },
  { host: "www.fastly.com", label: "CDN Fastly" },
  { host: "www.akamai.com", label: "CDN Akamai" },
  { host: "vercel.com", label: "CDN Vercel" },
];

export const PUBLIC_PRESETS = [
  { host: "8.8.8.8", label: "DNS Google 8.8.8.8" },
  { host: "1.1.1.1", label: "DNS Cloudflare 1.1.1.1" },
  { host: "9.9.9.9", label: "DNS Quad9 9.9.9.9" },
  { host: "www.claro.com.pe", label: "Portal Claro Perú" },
  { host: "www.claro.com.ar", label: "Portal Claro Argentina" },
  { host: "www.claro.com.co", label: "Portal Claro Colombia" },
];
