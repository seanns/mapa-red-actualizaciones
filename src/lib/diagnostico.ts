import type { CdnDetection } from "./types";
import { isIpv4, isLikelyHostname, isPrivateOrReservedIpv4, normalizeTarget } from "./ip";

export const DESTINOS_PUBLICOS_DIAGNOSTICO = ["www.cloudflare.com", "one.one.one.one", "dns.google"] as const;

export const MAX_DOMINIOS_DIAGNOSTICO = 6;

export interface WifiLocal {
  disponible: boolean;
  conectado: boolean;
  interfaz?: string;
  ssid?: string;
  bssid?: string;
  canal?: string;
  banda?: string;
  senal?: string;
  rssi?: string;
  radio?: string;
  autenticacion?: string;
  cifrado?: string;
  tipoRed?: string;
  detalle?: string;
}

export interface RedLocalSnapshot {
  hostname: string;
  wifi: WifiLocal;
  interfaces: InterfazLocal[];
  interfazActiva?: InterfazLocal;
  dnsConfigurados: string[];
  dhcpServidores: string[];
  puertaEnlace?: string;
  cidrSugerido?: string;
}

export interface InterfazLocal {
  nombre: string;
  descripcion?: string;
  mac?: string;
  dhcp?: boolean;
  ipv4?: string;
  mascara?: string;
  puertaEnlace?: string;
  dhcpServidor?: string;
  dns?: string[];
  activa: boolean;
}

export interface RutaLocal {
  destino: string;
  mascara: string;
  puertaEnlace: string;
  interfaz: string;
  metrica?: string;
}

export interface PortalCautivoCheck {
  url: string;
  esperado: string;
  statusCode?: number;
  location?: string;
  coincide: boolean;
  latencyMs?: number;
  detalle: string;
}

export interface PortalCautivoResultado {
  detectado: boolean | null;
  checks: PortalCautivoCheck[];
  detalle: string;
}

export interface DnsDominio {
  dominio: string;
  a: string[];
  aaaa: string[];
  cname: string[];
  mx: string[];
  txt: string[];
  ns: string[];
  error?: string;
}

export interface TlsCertificado {
  sujeto?: string;
  emisor?: string;
  validoDesde?: string;
  validoHasta?: string;
  nombres: string[];
  huella?: string;
  autorizadoPorCa?: boolean;
  error?: string;
}

export interface WafDeteccion {
  detected: boolean;
  provider: string | null;
  label: string;
  evidence: string[];
}

export interface SondaDominio {
  dominio: string;
  visibleDesdeEquipo: boolean;
  autorizadoParaAcceder: boolean;
  metodo: "GET" | "HEAD" | "DNS";
  statusCode?: number;
  latencyMs?: number;
  redireccion?: string;
  cabeceras?: Record<string, string>;
  tecnologias: string[];
  cdn?: CdnDetection;
  waf?: WafDeteccion;
  tls?: TlsCertificado;
  asn?: string;
  org?: string;
  resolvedIp?: string;
  detalle: string;
  error?: string;
}

export interface TracerouteDiagnostico {
  destino: string;
  saltos: { hop: number; ip?: string; rttMs?: number | null; timeout?: boolean }[];
  detalle: string;
  error?: string;
}

export interface HallazgoDiagnostico {
  severidad: "info" | "baja" | "media" | "alta";
  titulo: string;
  evidencia: string;
}

export interface DiagnosticoConexion {
  generadoEn: string;
  modo: "Diagnóstico de mi conexión";
  origenRecoleccion: "servidor-local" | "parcial";
  equipo: {
    hostname?: string;
    sistema?: string;
    wifi: WifiLocal;
    interfaces: InterfazLocal[];
    interfazActiva?: InterfazLocal;
    rutas: RutaLocal[];
    dnsConfigurados: string[];
    dhcpServidores: string[];
  };
  salida: {
    ipPublica?: string;
    isp?: string;
    org?: string;
    asn?: string;
    ciudad?: string;
    pais?: string;
    fuente?: string;
  };
  portalCautivo: PortalCautivoResultado;
  dominiosConsultados: string[];
  dns: DnsDominio[];
  sondas: SondaDominio[];
  traceroute?: TracerouteDiagnostico;
  hallazgos: HallazgoDiagnostico[];
  limitaciones: string[];
  autorizacion: {
    confirmada: boolean;
    alcance: string[];
    notaVisibleVsAutorizado: string;
  };
}

export function parseListaDominios(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const host = normalizeTarget(part).toLowerCase();
    if (!host || seen.has(host)) continue;
    seen.add(host);
    out.push(host);
    if (out.length >= MAX_DOMINIOS_DIAGNOSTICO) break;
  }
  return out;
}

export function esDestinoDiagnosticoPermitido(host: string): { ok: boolean; motivo?: string } {
  const value = normalizeTarget(host).toLowerCase();
  if (!value) return { ok: false, motivo: "Destino vacío." };
  if (value === "localhost" || value.endsWith(".local") || value.endsWith(".localhost")) {
    return { ok: false, motivo: "El diagnóstico no consulta nombres locales ni otros equipos de la LAN." };
  }
  if (isIpv4(value)) {
    if (isPrivateOrReservedIpv4(value)) {
      return { ok: false, motivo: `${value} es privada, CGNAT o reservada. Este modo no accede a otros dispositivos.` };
    }
    return { ok: true };
  }
  if (!isLikelyHostname(value)) return { ok: false, motivo: `«${value}» no es un dominio o IPv4 válido.` };
  return { ok: true };
}

export function destinoEnAlcance(host: string, alcance: string[]): boolean {
  const value = normalizeTarget(host).toLowerCase();
  return alcance.some((item) => {
    const allowed = normalizeTarget(item).toLowerCase();
    if (!allowed) return false;
    if (value === allowed) return true;
    if (!isIpv4(allowed) && !isIpv4(value) && value.endsWith(`.${allowed}`)) return true;
    return false;
  });
}

export function tecnologiasDesdeCabeceras(headers: Record<string, string>): string[] {
  const found: string[] = [];
  const push = (label: string, value?: string) => {
    if (!value) return;
    found.push(`${label}: ${value}`);
  };
  push("server", headers.server);
  push("x-powered-by", headers["x-powered-by"]);
  push("via", headers.via);
  push("x-aspnet-version", headers["x-aspnet-version"]);
  return found;
}
