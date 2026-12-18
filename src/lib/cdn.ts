import type { CdnDetection, CdnEvidence } from "./types";

export type { CdnDetection, CdnEvidence };

export interface CdnInput {
  headers?: Record<string, string | string[] | undefined | null>;
  cnames?: string[];
  asn?: string | number | null;
  org?: string | null;
}

interface Hit {
  provider: string;
  badge: string;
  weight: number;
  evidence: CdnEvidence;
  pop?: string;
}

const NONE: CdnDetection = {
  detected: false,
  provider: null,
  label: "Sin CDN detectado",
  badge: null,
  confidence: "ninguna",
  evidence: [],
};

function headersOf(input: CdnInput): Map<string, string> {
  const map = new Map<string, string>();
  for (const [key, raw] of Object.entries(input.headers ?? {})) {
    if (raw == null) continue;
    const value = (Array.isArray(raw) ? raw.join(", ") : String(raw)).trim();
    if (!value) continue;
    map.set(key.toLowerCase(), value);
  }
  return map;
}

function header(headers: Map<string, string>, name: string): string | undefined {
  return headers.get(name.toLowerCase());
}

function hasHeaderPrefix(headers: Map<string, string>, prefix: string): string | undefined {
  const needle = prefix.toLowerCase();
  for (const [key, value] of headers) {
    if (key.startsWith(needle)) return `${key}: ${value}`;
  }
  return undefined;
}

function cnameHit(cnames: string[], suffixes: string[]): string | undefined {
  const list = cnames.map((item) => item.toLowerCase().replace(/\.$/, ""));
  for (const name of list) {
    if (suffixes.some((suffix) => name === suffix.slice(1) || name.endsWith(suffix))) return name;
  }
  return undefined;
}

function asnNumber(asn?: string | number | null): number | null {
  if (asn == null || asn === "") return null;
  const match = String(asn).match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

function popFromCfRay(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const code = value.trim().split("-").pop()?.toUpperCase();
  return code && /^[A-Z]{3}\d?$/.test(code) ? code : undefined;
}

function popFromCloudFront(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const code = value.trim().slice(0, 3).toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : undefined;
}

function popFromVercel(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const code = value.split("::")[0]?.trim();
  return code && code.length <= 12 ? code : undefined;
}

function confidenceFor(weight: number): CdnDetection["confidence"] {
  if (weight >= 3) return "alta";
  if (weight >= 2) return "media";
  if (weight >= 1) return "baja";
  return "ninguna";
}

export function detectCdn(input: CdnInput): CdnDetection {
  const headers = headersOf(input);
  const cnames = (input.cnames ?? []).filter(Boolean);
  const asn = asnNumber(input.asn);
  const org = (input.org ?? "").toLowerCase();
  const server = header(headers, "server") ?? "";
  const via = header(headers, "via") ?? "";
  const xCache = header(headers, "x-cache") ?? "";
  const hits: Hit[] = [];

  const cfRay = header(headers, "cf-ray");
  const cfCache = header(headers, "cf-cache-status");
  const cfRequest = header(headers, "cf-request-id");
  if (cfRay) {
    hits.push({
      provider: "Cloudflare",
      badge: "Cloudflare",
      weight: 3,
      pop: popFromCfRay(cfRay),
      evidence: { source: "header", signal: "cf-ray", detail: `Cabecera cf-ray: ${cfRay}` },
    });
  }
  if (cfCache) {
    hits.push({
      provider: "Cloudflare",
      badge: "Cloudflare",
      weight: 3,
      evidence: { source: "header", signal: "cf-cache-status", detail: `Cabecera cf-cache-status: ${cfCache}` },
    });
  }
  if (cfRequest) {
    hits.push({
      provider: "Cloudflare",
      badge: "Cloudflare",
      weight: 3,
      evidence: { source: "header", signal: "cf-request-id", detail: `Cabecera cf-request-id: ${cfRequest}` },
    });
  }
  if (/cloudflare/i.test(server)) {
    hits.push({
      provider: "Cloudflare",
      badge: "Cloudflare",
      weight: 3,
      evidence: { source: "header", signal: "server", detail: `Cabecera server: ${server}` },
    });
  }
  const cfCname = cnameHit(cnames, [".cloudflare.net", ".cdn.cloudflare.net"]);
  if (cfCname) {
    hits.push({
      provider: "Cloudflare",
      badge: "Cloudflare",
      weight: 3,
      evidence: { source: "cname", signal: "cloudflare.net", detail: `CNAME ${cfCname}` },
    });
  }
  if (asn === 13335 || org.includes("cloudflare")) {
    hits.push({
      provider: "Cloudflare",
      badge: "Cloudflare",
      weight: 1,
      evidence: {
        source: "asn",
        signal: "AS13335",
        detail: `ASN/organización Cloudflare${asn ? ` (AS${asn})` : ""}${input.org ? `: ${input.org}` : ""}`,
      },
    });
  }

  const cfId = header(headers, "x-amz-cf-id");
  const cfPop = header(headers, "x-amz-cf-pop");
  if (cfId) {
    hits.push({
      provider: "Amazon CloudFront",
      badge: "CloudFront",
      weight: 3,
      evidence: { source: "header", signal: "x-amz-cf-id", detail: `Cabecera x-amz-cf-id: ${cfId}` },
    });
  }
  if (cfPop) {
    hits.push({
      provider: "Amazon CloudFront",
      badge: "CloudFront",
      weight: 3,
      pop: popFromCloudFront(cfPop),
      evidence: { source: "header", signal: "x-amz-cf-pop", detail: `Cabecera x-amz-cf-pop: ${cfPop}` },
    });
  }
  if (/cloudfront/i.test(via) || /cloudfront/i.test(xCache) || /cloudfront/i.test(server)) {
    const signal = /cloudfront/i.test(via) ? "via" : /cloudfront/i.test(xCache) ? "x-cache" : "server";
    const value = signal === "via" ? via : signal === "x-cache" ? xCache : server;
    hits.push({
      provider: "Amazon CloudFront",
      badge: "CloudFront",
      weight: 3,
      evidence: { source: "header", signal, detail: `Cabecera ${signal}: ${value}` },
    });
  }
  const cloudFrontCname = cnameHit(cnames, [".cloudfront.net"]);
  if (cloudFrontCname) {
    hits.push({
      provider: "Amazon CloudFront",
      badge: "CloudFront",
      weight: 3,
      evidence: { source: "cname", signal: "cloudfront.net", detail: `CNAME ${cloudFrontCname}` },
    });
  }

  const fastlyId = header(headers, "x-fastly-request-id") || header(headers, "fastly-debug-digest");
  const servedBy = header(headers, "x-served-by");
  if (fastlyId) {
    hits.push({
      provider: "Fastly",
      badge: "Fastly",
      weight: 3,
      evidence: { source: "header", signal: "x-fastly-request-id", detail: `Cabecera Fastly: ${fastlyId}` },
    });
  }
  if (servedBy) {
    hits.push({
      provider: "Fastly",
      badge: "Fastly",
      weight: 3,
      pop: servedBy.split(",").pop()?.trim(),
      evidence: { source: "header", signal: "x-served-by", detail: `Cabecera x-served-by: ${servedBy}` },
    });
  }
  const fastlyCname = cnameHit(cnames, [".fastly.net", ".fastlylb.net"]);
  if (fastlyCname) {
    hits.push({
      provider: "Fastly",
      badge: "Fastly",
      weight: 3,
      evidence: { source: "cname", signal: "fastly.net", detail: `CNAME ${fastlyCname}` },
    });
  }
  if (asn === 54113 || org.includes("fastly")) {
    hits.push({
      provider: "Fastly",
      badge: "Fastly",
      weight: 1,
      evidence: { source: "asn", signal: "AS54113", detail: `ASN/organización Fastly${asn ? ` (AS${asn})` : ""}` },
    });
  }

  const akamaiHeader = hasHeaderPrefix(headers, "akamai-") || hasHeaderPrefix(headers, "x-akamai-");
  if (akamaiHeader || /akamai/i.test(server)) {
    hits.push({
      provider: "Akamai",
      badge: "Akamai",
      weight: 3,
      evidence: {
        source: "header",
        signal: akamaiHeader ? "akamai-*" : "server",
        detail: akamaiHeader ? `Cabecera ${akamaiHeader}` : `Cabecera server: ${server}`,
      },
    });
  }
  const akamaiCname = cnameHit(cnames, [".akamaiedge.net", ".akamai.net", ".edgekey.net", ".edgesuite.net", ".akamaized.net"]);
  if (akamaiCname) {
    hits.push({
      provider: "Akamai",
      badge: "Akamai",
      weight: 3,
      evidence: { source: "cname", signal: "akamai", detail: `CNAME ${akamaiCname}` },
    });
  }
  if (asn === 20940 || asn === 16625) {
    hits.push({
      provider: "Akamai",
      badge: "Akamai",
      weight: 1,
      evidence: { source: "asn", signal: `AS${asn}`, detail: `ASN Akamai AS${asn}` },
    });
  }

  const vercelId = header(headers, "x-vercel-id");
  const vercelCache = header(headers, "x-vercel-cache");
  if (vercelId || vercelCache || /^vercel$/i.test(server)) {
    hits.push({
      provider: "Vercel",
      badge: "Vercel",
      weight: 3,
      pop: popFromVercel(vercelId),
      evidence: {
        source: "header",
        signal: vercelId ? "x-vercel-id" : vercelCache ? "x-vercel-cache" : "server",
        detail: `Cabecera Vercel: ${vercelId || vercelCache || server}`,
      },
    });
  }
  const vercelCname = cnameHit(cnames, [".vercel.app", ".vercel-dns.com"]);
  if (vercelCname) {
    hits.push({
      provider: "Vercel",
      badge: "Vercel",
      weight: 2,
      evidence: { source: "cname", signal: "vercel", detail: `CNAME ${vercelCname}` },
    });
  }

  if (/google-edge-cache|google edge/i.test(server)) {
    hits.push({
      provider: "Google Cloud CDN",
      badge: "Google CDN",
      weight: 3,
      evidence: { source: "header", signal: "server", detail: `Cabecera server: ${server}` },
    });
  } else if (/1\.1 google/i.test(via) && (header(headers, "age") || /google|cloud/i.test(xCache))) {
    hits.push({
      provider: "Google Cloud CDN",
      badge: "Google CDN",
      weight: 2,
      evidence: { source: "header", signal: "via", detail: `Cabecera via: ${via}${header(headers, "age") ? ` · age: ${header(headers, "age")}` : ""}` },
    });
  }

  const azureRef = header(headers, "x-azure-ref") || header(headers, "x-azure-fdid") || header(headers, "x-fd-healthprobe");
  if (azureRef) {
    hits.push({
      provider: "Azure Front Door",
      badge: "Azure Front Door",
      weight: 3,
      evidence: { source: "header", signal: "x-azure-ref", detail: `Cabecera Azure Front Door: ${azureRef}` },
    });
  }
  const azureCname = cnameHit(cnames, [".azurefd.net", ".azureedge.net"]);
  if (azureCname) {
    hits.push({
      provider: "Azure Front Door",
      badge: "Azure Front Door",
      weight: 3,
      evidence: { source: "cname", signal: "azurefd.net", detail: `CNAME ${azureCname}` },
    });
  }

  const bunny = header(headers, "cdn-requestid") || header(headers, "cdn-pullzone");
  if (bunny || /bunnycdn/i.test(server)) {
    hits.push({
      provider: "BunnyCDN",
      badge: "BunnyCDN",
      weight: 3,
      evidence: { source: "header", signal: "bunnycdn", detail: `Cabecera BunnyCDN: ${bunny || server}` },
    });
  }
  const bunnyCname = cnameHit(cnames, [".b-cdn.net"]);
  if (bunnyCname) {
    hits.push({
      provider: "BunnyCDN",
      badge: "BunnyCDN",
      weight: 3,
      evidence: { source: "cname", signal: "b-cdn.net", detail: `CNAME ${bunnyCname}` },
    });
  }

  const imperva = header(headers, "x-iinfo");
  const xCdn = header(headers, "x-cdn");
  if (imperva || /imperva|incapsula/i.test(xCdn ?? "") || /incapsula|imperva/i.test(server)) {
    hits.push({
      provider: "Imperva",
      badge: "Imperva",
      weight: 3,
      evidence: { source: "header", signal: "x-iinfo", detail: `Cabecera Imperva: ${imperva || xCdn || server}` },
    });
  }

  if (!hits.length) return NONE;

  const grouped = new Map<string, Hit[]>();
  for (const hit of hits) {
    const list = grouped.get(hit.provider) ?? [];
    list.push(hit);
    grouped.set(hit.provider, list);
  }

  const ranked = [...grouped.entries()]
    .map(([provider, list]) => ({
      provider,
      badge: list[0].badge,
      weight: list.reduce((sum, item) => sum + item.weight, 0),
      headerOrCname: list.some((item) => item.evidence.source !== "asn"),
      hits: list,
    }))
    .sort((a, b) => b.weight - a.weight);

  const strong = ranked.filter((item) => item.headerOrCname);
  const winner = (strong[0]?.weight ?? 0) > 0 ? strong[0] : ranked[0];
  if (!winner || winner.weight <= 0) return NONE;

  const pop = winner.hits.find((item) => item.pop)?.pop;
  const evidence = winner.hits.map((item) => item.evidence);
  return {
    detected: true,
    provider: winner.provider,
    label: winner.provider,
    badge: `CDN · ${winner.badge}`,
    confidence: confidenceFor(winner.weight),
    pop,
    evidence,
  };
}

export function describeCdn(cdn: CdnDetection | null | undefined): string {
  if (!cdn) return "CDN: no se consultó.";
  if (!cdn.detected) return "CDN: Sin CDN detectado.";
  const pop = cdn.pop ? ` · PoP ${cdn.pop}` : "";
  const evidence = cdn.evidence.map((item) => item.detail).join("; ");
  return `CDN: ${cdn.provider} (confianza ${cdn.confidence})${pop}. Evidencia: ${evidence}`;
}
