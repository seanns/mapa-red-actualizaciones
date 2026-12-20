import { isIpv4, isLikelyHostname, normalizeTarget } from "./ip";
import type { CdnDetection } from "./types";

export const MAX_SUBDOMINIOS = 40;
export const MAX_SONDAS_HTTP_DOMINIOS = 16;
export const MAX_APEXES_ASOCIADOS = 2000;
export const MAX_NOMBRES_TOTAL = 20000;
export const MAX_SONDAS_HTTP_TOTAL = 20;
export const LIMITE_ESCANEO_MS = 60 * 60 * 1000;

export const NOMBRES_COMUNES_SUBDOMINIO = [
  "www",
  "mail",
  "webmail",
  "smtp",
  "api",
  "dev",
  "staging",
  "test",
  "admin",
  "portal",
  "cdn",
  "static",
  "blog",
  "shop",
  "app",
  "m",
  "vpn",
  "ns1",
  "ns2",
  "autodiscover",
  "filtro",
  "recargas",
] as const;

export const SUFIJOS_HERMANOS = [
  "com",
  "net",
  "com.ni",
  "com.ar",
  "com.pe",
  "com.br",
  "com.co",
  "com.mx",
  "com.gt",
  "com.sv",
  "com.hn",
  "com.cr",
  "com.pa",
  "com.ec",
  "com.uy",
  "com.py",
  "com.bo",
  "com.ve",
  "com.do",
  "com.cl",
  "com.pr",
] as const;

const SUFIJOS_INFRA = [
  "cloudflare.net",
  "cloudfront.net",
  "akamai.net",
  "akamaiedge.net",
  "akamaized.net",
  "edgekey.net",
  "edgesuite.net",
  "fastly.net",
  "azureedge.net",
  "azurefd.net",
  "googleusercontent.com",
  "herokuapp.com",
  "amazonaws.com",
  "cloudapp.azure.com",
];

const SUFIJOS_TERCEROS = [
  "google.com",
  "google.com.mx",
  "googleadservices.com",
  "googleapis.com",
  "gstatic.com",
  "google-analytics.com",
  "googletagmanager.com",
  "doubleclick.net",
  "facebook.com",
  "facebook.net",
  "twitter.com",
  "x.com",
  "youtube.com",
  "microsoft.com",
  "apple.com",
  "linkedin.com",
  "instagram.com",
  "tiktok.com",
  "jquery.com",
  "bootstrapcdn.com",
  "jsdelivr.net",
  "cloudflare.com",
  "akamai.com",
  "schema.org",
  "qualtrics.com",
  "agentbot.net",
];

const TLD_COMPUESTOS = new Set([
  "com.ni",
  "gob.ni",
  "org.ni",
  "net.ni",
  "com.pe",
  "gob.pe",
  "com.ar",
  "gob.ar",
  "com.co",
  "com.mx",
  "gob.mx",
  "co.uk",
  "com.br",
  "com.au",
]);

export interface DnsDominioDetalle {
  dominio: string;
  a: string[];
  aaaa: string[];
  cname: string[];
  mx: string[];
  ns: string[];
  txt: string[];
  error?: string;
}

export interface SubdominioHallado {
  nombre: string;
  fuente: "apex" | "dns-comun" | "ct" | "entrada" | "asociado";
  apex?: string;
  a: string[];
  aaaa: string[];
  cname: string[];
  visibleDesdeEquipo: boolean;
  httpStatus?: number;
  latencyMs?: number;
  cdn?: CdnDetection;
  puertos?: { port: number; open: boolean; service?: string }[];
  detalle: string;
}

export interface ServidorHallado {
  nombre: string;
  rol: "ns" | "mx" | "cname";
  a: string[];
  cdn?: CdnDetection;
  apex?: string;
}

export interface DominioAsociado {
  apex: string;
  desde: string;
  evidencia: string;
}

export interface AvanceEscaneoDominios {
  apexActual: string;
  dominios: number;
  nombres: number;
  asociados: number;
}

export interface VistaEscaneoDominios {
  id: string;
  estado: "corriendo" | "esperando-extension" | "listo" | "error";
  sinLimiteTiempo: boolean;
  progreso: AvanceEscaneoDominios | null;
  report?: EscaneoDominios;
  error?: string;
}

export interface EscaneoDominios {
  generadoEn: string;
  entrada: string;
  apex: string;
  autorizacionConfirmada: boolean;
  dnsApex: DnsDominioDetalle;
  subdominios: SubdominioHallado[];
  servidores?: ServidorHallado[];
  asociados?: DominioAsociado[];
  certificados?: { host: string; organizacion?: string; nombres: string[] }[];
  fuentes: { dnsComun: number; certificados: number };
  limitaciones: string[];
}

export function hostDesdeMx(registro: string): string {
  return registro.trim().replace(/^\d+\s+/, "").replace(/\.$/, "").toLowerCase();
}

export function normalizarDominio(raw: string): string {
  return normalizeTarget(raw).toLowerCase().replace(/\.$/, "");
}

export function esDominioEscaneable(raw: string): { ok: boolean; motivo?: string; dominio?: string } {
  const dominio = normalizarDominio(raw);
  if (!dominio) return { ok: false, motivo: "Indique un dominio." };
  if (isIpv4(dominio)) return { ok: false, motivo: "Este escáner acepta dominios, no direcciones IP." };
  if (dominio === "localhost" || dominio.endsWith(".local") || dominio.endsWith(".localhost")) {
    return { ok: false, motivo: "No se consultan nombres locales." };
  }
  if (!isLikelyHostname(dominio) || !dominio.includes(".")) {
    return { ok: false, motivo: `«${dominio}» no es un dominio válido.` };
  }
  return { ok: true, dominio };
}

export function dominioApex(raw: string): string | null {
  const parsed = esDominioEscaneable(raw);
  if (!parsed.ok || !parsed.dominio) return null;
  const parts = parsed.dominio.split(".").filter(Boolean);
  if (parts.length < 2) return null;
  const lastTwo = parts.slice(-2).join(".");
  if (TLD_COMPUESTOS.has(lastTwo) && parts.length >= 3) return parts.slice(-3).join(".");
  return lastTwo;
}

export function perteneceAlApex(nombre: string, apex: string): boolean {
  const host = normalizarDominio(nombre).replace(/^\*\./, "");
  return host === apex || host.endsWith(`.${apex}`);
}

export function marcaDeApex(apex: string): string | null {
  const root = dominioApex(apex);
  if (!root) return null;
  const marca = root.split(".")[0] ?? "";
  return marca.length >= 3 ? marca : null;
}

export function esInfraestructuraCompartida(nombre: string): boolean {
  const host = normalizarDominio(nombre);
  return SUFIJOS_INFRA.some((sufijo) => host === sufijo || host.endsWith(`.${sufijo}`));
}

export function esServicioDeTercero(nombre: string): boolean {
  const host = normalizarDominio(nombre);
  if (/(^|\.)google\./.test(host)) return true;
  return SUFIJOS_TERCEROS.some((sufijo) => host === sufijo || host.endsWith(`.${sufijo}`));
}

export function hostsDesdeHtml(html: string): string[] {
  const found = new Set<string>();
  const patrones = [/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi, /href=["']\/\/([a-z0-9.-]+\.[a-z]{2,})/gi];
  for (const patron of patrones) {
    for (const match of html.matchAll(patron)) {
      const host = normalizarDominio(match[1] ?? "");
      if (host && esDominioEscaneable(host).ok) found.add(host);
    }
  }
  return [...found];
}

export function relacionadoConMarca(nombre: string, marca: string): boolean {
  const host = normalizarDominio(nombre).replace(/^\*\./, "");
  if (!host || !marca || esInfraestructuraCompartida(host)) return false;
  return host.split(".").some((label) => label === marca || (marca.length >= 4 && label.includes(marca)));
}

export function apexesHermanos(apex: string): string[] {
  const marca = marcaDeApex(apex);
  if (!marca) return [];
  const root = dominioApex(apex);
  return SUFIJOS_HERMANOS.map((sufijo) => `${marca}.${sufijo}`).filter(
    (candidato) => candidato !== root && esDominioEscaneable(candidato).ok,
  );
}

function apexesDePayload(payload: unknown): string[] {
  if (!Array.isArray(payload)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of payload) {
    if (!item || typeof item !== "object") continue;
    const record = item as { name_value?: string; dns_names?: unknown };
    const piezas = [
      ...String(record.name_value ?? "").split(/\s+/),
      ...(Array.isArray(record.dns_names) ? record.dns_names.map((name) => String(name)) : []),
    ];
    for (const piece of piezas) {
      const host = normalizarDominio(piece).replace(/^\*\./, "");
      const apex = dominioApex(host);
      if (!apex || seen.has(apex) || esInfraestructuraCompartida(apex)) continue;
      seen.add(apex);
      out.push(apex);
    }
  }
  return out;
}

export function apexesAsociadosDesdeCt(payload: unknown, apex: string, marca: string): string[] {
  return apexesDePayload(payload).filter((candidato) => candidato !== apex && relacionadoConMarca(candidato, marca));
}

function agregarNombreCt(seen: Set<string>, out: string[], raw: string, apex: string): boolean {
  const host = normalizarDominio(raw).replace(/^\*\./, "");
  if (!host || seen.has(host) || !perteneceAlApex(host, apex)) return false;
  if (!esDominioEscaneable(host).ok) return false;
  seen.add(host);
  out.push(host);
  return out.length >= MAX_SUBDOMINIOS;
}

export function extraerNombresCt(payload: unknown, apex: string): string[] {
  if (!Array.isArray(payload)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of payload) {
    if (!item || typeof item !== "object") continue;
    const record = item as { name_value?: string; dns_names?: unknown };
    const piezas = [
      ...String(record.name_value ?? "").split(/\s+/),
      ...(Array.isArray(record.dns_names) ? record.dns_names.map((name) => String(name)) : []),
    ];
    for (const piece of piezas) {
      if (agregarNombreCt(seen, out, piece, apex)) return out;
    }
  }
  return out;
}
