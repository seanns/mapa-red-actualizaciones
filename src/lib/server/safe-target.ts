import dns from "node:dns/promises";
import net from "node:net";
import { ipv4DesdeLookup, isIpv4, isLikelyHostname, isPrivateOrReservedIpv4, normalizeTarget } from "../ip";

export interface ResolvedTarget {
  input: string;
  hostname: string;
  addresses: string[];
  publicAddresses: string[];
}

const BLOCKED_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "instance-data",
]);

export function clientIpFromHeaders(headers: Headers): string | undefined {
  const candidates = [
    headers.get("cf-connecting-ip"),
    headers.get("x-real-ip"),
    headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
    headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim(),
  ];
  return candidates.find((value) => Boolean(value)) ?? undefined;
}

export async function resolvePublicTarget(raw: string): Promise<ResolvedTarget> {
  const hostname = normalizeTarget(raw).toLowerCase();
  if (!hostname) throw new Error("Indique un host o una IP.");
  if (BLOCKED_HOSTS.has(hostname) || hostname.endsWith(".localhost") || hostname.endsWith(".local")) {
    throw new Error("Ese nombre está bloqueado para sondas del backend.");
  }
  if (/^\d+$/.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) {
    throw new Error("Host o IP no válidos.");
  }
  if (!isLikelyHostname(hostname) && !isIpv4(hostname)) {
    throw new Error("Host o IP no válidos.");
  }

  let addresses: string[] = [];
  if (isIpv4(hostname)) {
    addresses = [hostname];
  } else if (net.isIP(hostname) === 6) {
    throw new Error("Las sondas del backend de esta versión aceptan IPv4 o nombres DNS.");
  } else {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    addresses = records.map((r) => ipv4DesdeLookup(r.address)).filter((ip): ip is string => Boolean(ip));
  }

  if (!addresses.length) throw new Error("No se resolvió ninguna dirección IPv4.");

  const publicAddresses = addresses.filter((ip) => isIpv4(ip) && !isPrivateOrReservedIpv4(ip));
  if (!publicAddresses.length) {
    throw new Error(
      "El backend solo sondea destinos públicos. Las redes locales, CGNAT y direcciones reservadas deben medirse desde el navegador (HTTP) o con el agente local (ICMP/ARP).",
    );
  }

  return { input: raw, hostname, addresses, publicAddresses };
}

const hits = new Map<string, number[]>();
const MAX_RATE_KEYS = 200;

export function rateLimit(key: string, limit = 40, windowMs = 60_000): boolean {
  const now = Date.now();
  if (hits.size > MAX_RATE_KEYS) {
    for (const [stored, stamps] of hits) {
      const live = stamps.filter((ts) => now - ts < windowMs);
      if (!live.length) hits.delete(stored);
      else hits.set(stored, live);
    }
  }
  const list = (hits.get(key) ?? []).filter((ts) => now - ts < windowMs);
  if (list.length >= limit) {
    hits.set(key, list);
    return false;
  }
  list.push(now);
  hits.set(key, list);
  return true;
}
