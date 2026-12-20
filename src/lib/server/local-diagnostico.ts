import { execFile } from "node:child_process";
import dns from "node:dns/promises";
import os from "node:os";
import tls from "node:tls";
import { promisify } from "node:util";
import { detectCdn } from "../cdn";
import {
  DESTINOS_PUBLICOS_DIAGNOSTICO,
  MAX_DOMINIOS_DIAGNOSTICO,
  destinoEnAlcance,
  esDestinoDiagnosticoPermitido,
  tecnologiasDesdeCabeceras,
  type DiagnosticoConexion,
  type DnsDominio,
  type HallazgoDiagnostico,
  type InterfazLocal,
  type PortalCautivoCheck,
  type RedLocalSnapshot,
  type SondaDominio,
  type TlsCertificado,
  type TracerouteDiagnostico,
  type WifiLocal,
} from "../diagnostico";
import {
  parseIpconfigAll,
  parseLinuxRoutes,
  parseLinuxWifi,
  parseNetshWlan,
  parseRoutePrint,
  parseTraceroute,
} from "../diagnostico-parse";
import { cidrDesdeIpMascara, isIpv4, normalizeTarget } from "../ip";
import { detectWaf } from "../waf";
import { requestPinned } from "./http-pin";
import { lookupIpContext } from "./probes";
import { resolvePublicTarget } from "./safe-target";

const execFileAsync = promisify(execFile);
const IS_WIN = process.platform === "win32";

const CABECERAS_UTILES = [
  "server",
  "via",
  "location",
  "content-type",
  "cf-ray",
  "cf-cache-status",
  "cf-mitigated",
  "x-powered-by",
  "x-cache",
  "x-served-by",
  "x-amz-cf-id",
  "x-amz-cf-pop",
  "x-vercel-id",
  "x-azure-ref",
  "strict-transport-security",
  "content-security-policy",
  "x-frame-options",
  "x-sucuri-id",
  "x-iinfo",
  "akamai-grn",
];

async function run(cmd: string, args: string[], timeout = 8000): Promise<string> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout,
      windowsHide: true,
      encoding: "utf8",
      maxBuffer: 2_000_000,
    });
    return `${stdout}\n${stderr}`;
  } catch (error) {
    const extra = error as { stdout?: string; stderr?: string; message?: string };
    return `${extra.stdout ?? ""}\n${extra.stderr ?? extra.message ?? ""}`;
  }
}

function interfacesDesdeNode(): InterfazLocal[] {
  const out: InterfazLocal[] = [];
  for (const [nombre, list] of Object.entries(os.networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family !== "IPv4" || item.internal) continue;
      out.push({
        nombre,
        mac: item.mac,
        ipv4: item.address,
        mascara: item.netmask,
        dns: [],
        activa: true,
      });
    }
  }
  return out;
}

async function leerWifi(): Promise<WifiLocal> {
  if (IS_WIN) return parseNetshWlan(await run("netsh", ["wlan", "show", "interfaces"]));
  const nmcli = await run("nmcli", ["-t", "-f", "ACTIVE,SSID,BSSID,CHAN,RATE,SIGNAL,SECURITY", "dev", "wifi"]);
  const iw = await run("iw", ["dev"]);
  return parseLinuxWifi(nmcli, iw);
}

async function leerInterfaces(): Promise<InterfazLocal[]> {
  if (IS_WIN) {
    const parsed = parseIpconfigAll(await run("ipconfig", ["/all"]));
    if (parsed.length) return parsed;
  }
  return interfacesDesdeNode();
}

async function leerRutas() {
  if (IS_WIN) return parseRoutePrint(await run("route", ["print", "-4"]));
  return parseLinuxRoutes(await run("ip", ["route"]));
}

function filtrarCabeceras(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of CABECERAS_UTILES) {
    if (headers[key]) out[key] = headers[key];
  }
  return out;
}

async function requestUrl(
  url: string,
  method: "GET" | "HEAD",
  timeoutMs: number,
  maxBytes = 0,
): Promise<{
  ok: boolean;
  statusCode?: number;
  headers: Record<string, string>;
  body: string;
  latencyMs: number;
  error?: string;
}> {
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, headers: {}, body: "", latencyMs: 0, error: "Solo se permiten HTTP y HTTPS." };
  }
  try {
    const resolved = await resolvePublicTarget(parsed.hostname);
    return requestPinned({
      protocol: parsed.protocol === "https:" ? "https" : "http",
      hostname: parsed.hostname,
      ip: resolved.publicAddresses[0],
      method,
      path: `${parsed.pathname || "/"}${parsed.search || ""}`,
      timeoutMs,
      maxBytes,
      userAgent: "MapaRedDiagnostico/1.0 (GET/HEAD de conectividad)",
    });
  } catch (error) {
    return {
      ok: false,
      headers: {},
      body: "",
      latencyMs: 0,
      error: error instanceof Error ? error.message : "No se pudo resolver el destino.",
    };
  }
}

async function detectarPortalCautivo() {
  const checks: PortalCautivoCheck[] = [];
  const probes = [
    {
      url: "http://connectivitycheck.gstatic.com/generate_204",
      esperado: "HTTP 204 sin cuerpo",
      ok: (status?: number) => status === 204,
    },
    {
      url: "http://www.msftconnecttest.com/connecttest.txt",
      esperado: "Microsoft Connect Test",
      ok: (status?: number, body?: string) => status === 200 && /Microsoft Connect Test/i.test(body ?? ""),
    },
    {
      url: "http://captive.apple.com/hotspot-detect.html",
      esperado: "Success",
      ok: (status?: number, body?: string) => status === 200 && /Success/i.test(body ?? ""),
    },
  ];

  for (const probe of probes) {
    const result = await requestUrl(probe.url, "GET", 4000, 512);
    const coincide = result.ok && probe.ok(result.statusCode, result.body);
    checks.push({
      url: probe.url,
      esperado: probe.esperado,
      statusCode: result.statusCode,
      location: result.headers.location,
      coincide,
      latencyMs: result.latencyMs,
      detalle: result.ok
        ? `GET ${probe.url} → ${result.statusCode}${result.headers.location ? ` Location ${result.headers.location}` : ""}`
        : `GET ${probe.url} falló: ${result.error}`,
    });
  }

  const exitosos = checks.filter((item) => item.coincide).length;
  const redirigidos = checks.filter((item) => item.location && !item.coincide).length;
  if (exitosos === checks.length) {
    return { detectado: false, checks, detalle: "Las comprobaciones de conectividad coincidieron con la respuesta esperada. No hay indicios de portal cautivo." };
  }
  if (redirigidos > 0 || (exitosos === 0 && checks.some((item) => item.statusCode && item.statusCode !== 204))) {
    return {
      detectado: true,
      checks,
      detalle: "Alguna comprobación no devolvió la respuesta esperada o redirigió. Puede haber portal cautivo o un filtro HTTP.",
    };
  }
  return {
    detectado: null,
    checks,
    detalle: "No se pudo confirmar ni descartar un portal cautivo: las solicitudes controladas no completaron.",
  };
}

async function resolverDns(dominio: string): Promise<DnsDominio> {
  const result: DnsDominio = { dominio, a: [], aaaa: [], cname: [], mx: [], txt: [], ns: [] };
  if (isIpv4(dominio)) {
    result.a = [dominio];
    return result;
  }
  const take = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };
  result.a = await take(() => dns.resolve4(dominio), []);
  result.aaaa = await take(() => dns.resolve6(dominio), []);
  result.cname = await take(() => dns.resolveCname(dominio), []);
  result.mx = await take(async () => (await dns.resolveMx(dominio)).map((item) => `${item.priority} ${item.exchange}`), []);
  result.txt = await take(async () => (await dns.resolveTxt(dominio)).map((item) => item.join("")), []);
  result.ns = await take(() => dns.resolveNs(dominio), []);
  if (!result.a.length && !result.aaaa.length && !result.cname.length) {
    result.error = "No se resolvieron registros A/AAAA/CNAME.";
  }
  return result;
}

function leerCertificado(host: string, ip: string): Promise<TlsCertificado> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: ip,
        servername: isIpv4(host) ? undefined : host,
        port: 443,
        timeout: 4000,
        rejectUnauthorized: false,
      },
      () => {
        const cert = socket.getPeerCertificate();
        const authorized = socket.authorized;
        socket.end();
        if (!cert || !Object.keys(cert).length) {
          resolve({ nombres: [], error: "El destino no presentó certificado TLS." });
          return;
        }
        const nombres = String(cert.subjectaltname ?? "")
          .split(",")
          .map((item) => item.replace(/^DNS:/i, "").trim())
          .filter(Boolean);
        const nombre = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value);
        resolve({
          sujeto: nombre(cert.subject?.CN),
          emisor: nombre(cert.issuer?.CN) || nombre(cert.issuer?.O),
          validoDesde: cert.valid_from,
          validoHasta: cert.valid_to,
          nombres,
          huella: cert.fingerprint256 || cert.fingerprint,
          autorizadoPorCa: authorized,
        });
      },
    );
    socket.on("timeout", () => {
      socket.destroy();
      resolve({ nombres: [], error: "Tiempo de espera TLS agotado." });
    });
    socket.on("error", (error) => {
      resolve({ nombres: [], error: error.message });
    });
  });
}

async function sondearDominio(dominio: string, alcance: string[]): Promise<SondaDominio> {
  const permitido = esDestinoDiagnosticoPermitido(dominio);
  if (!permitido.ok) {
    return {
      dominio,
      visibleDesdeEquipo: false,
      autorizadoParaAcceder: destinoEnAlcance(dominio, alcance),
      metodo: "DNS",
      tecnologias: [],
      detalle: permitido.motivo || "Destino no permitido.",
      error: permitido.motivo,
    };
  }

  try {
    const resolved = await resolvePublicTarget(dominio);
    const ip = resolved.publicAddresses[0];
    const hostHeader = isIpv4(dominio) ? ip : dominio;
    const head = await requestPinned({
      protocol: "https",
      hostname: hostHeader,
      ip,
      method: "HEAD",
      timeoutMs: 4000,
      userAgent: "MapaRedDiagnostico/1.0 (GET/HEAD de conectividad)",
    });
    const get = head.ok
      ? head
      : isIpv4(dominio)
        ? await requestPinned({
            protocol: "http",
            hostname: hostHeader,
            ip,
            method: "GET",
            timeoutMs: 4000,
            userAgent: "MapaRedDiagnostico/1.0 (GET/HEAD de conectividad)",
          })
        : await requestPinned({
            protocol: "https",
            hostname: hostHeader,
            ip,
            method: "GET",
            timeoutMs: 4000,
            userAgent: "MapaRedDiagnostico/1.0 (GET/HEAD de conectividad)",
          });
    const used = head.ok ? head : get;
    const method: "HEAD" | "GET" = head.ok ? "HEAD" : "GET";
    const headers = filtrarCabeceras(used.headers);
    const dnsInfo = await resolverDns(dominio);
    const ipContext = await lookupIpContext(ip).catch(() => null);
    const cdn = detectCdn({
      headers: used.headers,
      cnames: dnsInfo.cname,
      asn: ipContext && "asn" in ipContext ? ipContext.asn : undefined,
      org: ipContext && "org" in ipContext ? ipContext.org : undefined,
    });
    const waf = detectWaf(used.headers);
    const tlsInfo = await leerCertificado(dominio, ip);
    const visible = Boolean(used.ok || dnsInfo.a.length);
    return {
      dominio,
      visibleDesdeEquipo: visible,
      autorizadoParaAcceder: destinoEnAlcance(dominio, alcance),
      metodo: method,
      statusCode: used.statusCode,
      latencyMs: used.latencyMs,
      redireccion: used.headers.location,
      cabeceras: headers,
      tecnologias: tecnologiasDesdeCabeceras(used.headers),
      cdn,
      waf,
      tls: tlsInfo,
      asn: ipContext && "asn" in ipContext ? ipContext.asn : undefined,
      org: ipContext && "org" in ipContext ? ipContext.org : ipContext && "isp" in ipContext ? ipContext.isp : undefined,
      resolvedIp: ip,
      detalle: used.ok
        ? `${method} ${dominio} → ${used.statusCode} en ${used.latencyMs} ms (IP ${ip}). Visible desde este equipo.`
        : `DNS resolvió ${dominio} → ${ip}, pero ${method} no obtuvo respuesta: ${used.error || "sin detalle"}.`,
    };
  } catch (error) {
    return {
      dominio,
      visibleDesdeEquipo: false,
      autorizadoParaAcceder: destinoEnAlcance(dominio, alcance),
      metodo: "DNS",
      tecnologias: [],
      detalle: error instanceof Error ? error.message : "No se pudo sondear el destino.",
      error: error instanceof Error ? error.message : "error",
    };
  }
}

async function traceroutePublico(destino: string): Promise<TracerouteDiagnostico> {
  const permitido = esDestinoDiagnosticoPermitido(destino);
  if (!permitido.ok) {
    return { destino, saltos: [], detalle: permitido.motivo || "Destino no permitido.", error: permitido.motivo };
  }
  const text = IS_WIN
    ? await run("tracert", ["-d", "-h", "12", "-w", "800", destino], 28000)
    : await run("traceroute", ["-n", "-m", "12", "-w", "1", destino], 28000);
  const saltos = parseTraceroute(text);
  return {
    destino,
    saltos,
    detalle: saltos.length
      ? `Traceroute hacia ${destino}: ${saltos.length} saltos observados desde esta red.`
      : `No se interpretaron saltos de traceroute hacia ${destino}.`,
    error: saltos.length ? undefined : text.trim().slice(-240),
  };
}

function hallazgosDe(report: Omit<DiagnosticoConexion, "hallazgos">): HallazgoDiagnostico[] {
  const items: HallazgoDiagnostico[] = [];
  if (!report.salida.ipPublica) {
    items.push({
      severidad: "media",
      titulo: "IP pública no determinada",
      evidencia: "Los servicios públicos de consulta de IP no devolvieron una dirección.",
    });
  }
  if (report.portalCautivo.detectado) {
    items.push({
      severidad: "media",
      titulo: "Posible portal cautivo o filtro HTTP",
      evidencia: report.portalCautivo.detalle,
    });
  }
  if (report.equipo.wifi.conectado && /open|abierta|none/i.test(report.equipo.wifi.autenticacion ?? "")) {
    items.push({
      severidad: "alta",
      titulo: "Wi-Fi sin autenticación aparente",
      evidencia: `SSID ${report.equipo.wifi.ssid || "n/d"} · autenticación ${report.equipo.wifi.autenticacion}`,
    });
  }
  for (const sonda of report.sondas) {
    if (sonda.tls?.validoHasta) {
      const hasta = Date.parse(sonda.tls.validoHasta);
      if (!Number.isNaN(hasta) && hasta < Date.now()) {
        items.push({
          severidad: "media",
          titulo: `Certificado TLS vencido en ${sonda.dominio}`,
          evidencia: `Válido hasta ${sonda.tls.validoHasta}`,
        });
      }
    }
    if (sonda.statusCode && sonda.statusCode >= 400) {
      items.push({
        severidad: "info",
        titulo: `${sonda.dominio} respondió HTTP ${sonda.statusCode}`,
        evidencia: `${sonda.detalle} Visible no significa autorizado para acceder.`,
      });
    }
    if (sonda.waf?.detected) {
      items.push({
        severidad: "info",
        titulo: `Borde o WAF visible en ${sonda.dominio}`,
        evidencia: sonda.waf.evidence.join("; "),
      });
    }
  }
  if (!items.length) {
    items.push({
      severidad: "info",
      titulo: "Sin hallazgos automáticos de configuración riesgosa",
      evidencia: "El diagnóstico no prueba vulnerabilidades ni intenta evadir controles.",
    });
  }
  return items;
}

export async function leerRedLocal(): Promise<RedLocalSnapshot> {
  const wifi = await leerWifi();
  const interfaces = await leerInterfaces();
  const rutas = await leerRutas();
  const activa =
    interfaces.find((item) => item.activa && item.puertaEnlace) ||
    interfaces.find((item) => item.ipv4 && item.ipv4 === rutas.find((ruta) => ruta.destino === "0.0.0.0")?.interfaz) ||
    interfaces.find((item) => item.activa);
  const dnsConfigurados = [...new Set(interfaces.flatMap((item) => item.dns ?? []).filter(Boolean))];
  const dhcpServidores = [...new Set(interfaces.map((item) => item.dhcpServidor).filter((item): item is string => Boolean(item)))];
  return {
    hostname: os.hostname(),
    wifi,
    interfaces,
    interfazActiva: activa,
    dnsConfigurados,
    dhcpServidores,
    puertaEnlace: activa?.puertaEnlace,
    cidrSugerido: activa?.ipv4 ? cidrDesdeIpMascara(activa.ipv4, activa.mascara) ?? undefined : undefined,
  };
}

export interface DiagnosticoInput {
  dominios?: string[];
  traceroute?: string;
  autorizacionConfirmada?: boolean;
  alcance?: string[];
}

export async function ejecutarDiagnostico(input: DiagnosticoInput): Promise<DiagnosticoConexion> {
  const limitaciones = [
    "Este modo analiza el equipo local y destinos públicos o autorizados. No escanea rangos privados ni otros dispositivos.",
    "Visible desde mi equipo significa que DNS, TLS o GET/HEAD obtuvieron una respuesta desde esta conexión.",
    "Autorizado para acceder significa que el destino está en la lista confirmada por el usuario. Una respuesta visible no concede permiso.",
    "No se prueban credenciales, vulnerabilidades, payloads, bypass de firewall/WAF, fuerza bruta ni métodos POST/PUT/PATCH/DELETE.",
    "El navegador no puede leer SSID ni BSSID; esos datos salen del sistema operativo cuando la app corre en este PC.",
  ];

  const local = await leerRedLocal();
  const wifi = local.wifi;
  const interfaces = local.interfaces;
  const activa = local.interfazActiva;
  const dnsConfigurados = local.dnsConfigurados;
  const dhcpServidores = local.dhcpServidores;
  const rutas = await leerRutas();

  const contexto = await lookupIpContext();
  const portalCautivo = await detectarPortalCautivo();

  const pedidos = (input.dominios ?? [])
    .map((item) => normalizeTarget(item).toLowerCase())
    .filter(Boolean)
    .slice(0, MAX_DOMINIOS_DIAGNOSTICO);
  const alcance = [...new Set([...(input.alcance ?? []), ...pedidos].map((item) => normalizeTarget(item).toLowerCase()).filter(Boolean))];
  const confirmada = Boolean(input.autorizacionConfirmada);
  const dominiosDns = pedidos.length ? pedidos : confirmada ? [...DESTINOS_PUBLICOS_DIAGNOSTICO] : [];

  const dnsResultados: DnsDominio[] = [];
  for (const dominio of dominiosDns) {
    const permitido = esDestinoDiagnosticoPermitido(dominio);
    if (!permitido.ok) {
      dnsResultados.push({ dominio, a: [], aaaa: [], cname: [], mx: [], txt: [], ns: [], error: permitido.motivo });
      continue;
    }
    dnsResultados.push(await resolverDns(dominio));
  }

  const sondas: SondaDominio[] = [];
  let traceroute: TracerouteDiagnostico | undefined;
  if (confirmada) {
    const lista = (pedidos.length ? pedidos : [...DESTINOS_PUBLICOS_DIAGNOSTICO]).filter((item) =>
      destinoEnAlcance(item, alcance.length ? alcance : [item]),
    );
    for (const dominio of lista.slice(0, 6)) {
      sondas.push(await sondearDominio(dominio, alcance.length ? alcance : lista));
    }
    const traceTarget = normalizeTarget(input.traceroute || lista[0] || "www.cloudflare.com");
    traceroute = await traceroutePublico(traceTarget);
  } else if (pedidos.length) {
    limitaciones.push("Hay dominios cargados, pero las pruebas activas (TLS, GET/HEAD, traceroute) esperan la confirmación de autorización.");
  } else {
    limitaciones.push("Sin confirmación de autorización solo se recopiló el estado local, la IP pública, DNS/DHCP y el portal cautivo.");
  }

  const parcial: Omit<DiagnosticoConexion, "hallazgos"> = {
    generadoEn: new Date().toISOString(),
    modo: "Diagnóstico de mi conexión",
    origenRecoleccion: wifi.disponible || interfaces.some((item) => item.ipv4) ? "servidor-local" : "parcial",
    equipo: {
      hostname: os.hostname(),
      sistema: `${os.type()} ${os.release()}`,
      wifi,
      interfaces,
      interfazActiva: activa,
      rutas,
      dnsConfigurados,
      dhcpServidores,
    },
    salida: {
      ipPublica: "publicIp" in contexto ? contexto.publicIp : undefined,
      isp: "isp" in contexto ? contexto.isp : undefined,
      org: "org" in contexto ? contexto.org : undefined,
      asn: "asn" in contexto ? contexto.asn : undefined,
      ciudad: "city" in contexto ? contexto.city : undefined,
      pais: "country" in contexto ? contexto.country : undefined,
      fuente: contexto.source,
    },
    portalCautivo,
    dominiosConsultados: dominiosDns,
    dns: dnsResultados,
    sondas,
    traceroute,
    limitaciones,
    autorizacion: {
      confirmada,
      alcance: confirmada ? (alcance.length ? alcance : [...DESTINOS_PUBLICOS_DIAGNOSTICO]) : alcance,
      notaVisibleVsAutorizado:
        "Visible desde mi equipo: hubo DNS, certificado o respuesta GET/HEAD. Autorizado para acceder: el destino figura en el alcance confirmado. Ver un servicio no autoriza a usarlo ni a eludir sus controles.",
    },
  };

  return { ...parcial, hallazgos: hallazgosDe(parcial) };
}
