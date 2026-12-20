import dns from "node:dns/promises";
import tls from "node:tls";
import { detectCdn } from "../cdn";
import { tecnologiasDesdeCabeceras } from "../diagnostico";
import { cabecerasVisibles, type FichaHost, type FichaTls } from "../ficha";
import { isIpv4, isPrivateOrReservedIpv4 } from "../ip";
import { requestPinned } from "./http-pin";
import { lookupIpContext, probePublicTarget } from "./probes";
import { resolvePublicTarget } from "./safe-target";

async function registros(hostname: string) {
  const take = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      return fallback;
    }
  };
  return {
    a: (await take(() => dns.resolve4(hostname), [] as string[])).filter((ip) => isIpv4(ip) && !isPrivateOrReservedIpv4(ip)),
    aaaa: await take(() => dns.resolve6(hostname), [] as string[]),
    cname: await take(() => dns.resolveCname(hostname), [] as string[]),
    mx: await take(async () => (await dns.resolveMx(hostname)).map((item) => `${item.priority} ${item.exchange}`), [] as string[]),
    ns: await take(() => dns.resolveNs(hostname), [] as string[]),
  };
}

function leerTls(host: string, ip: string): Promise<FichaTls> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: ip,
        servername: isIpv4(host) ? undefined : host,
        port: 443,
        timeout: 4000,
        rejectUnauthorized: false,
        ALPNProtocols: ["h2", "http/1.1"],
      },
      () => {
        const cert = socket.getPeerCertificate();
        const cipher = socket.getCipher();
        const version = socket.getProtocol() || undefined;
        const alpn = socket.alpnProtocol || undefined;
        const authorized = socket.authorized;
        socket.end();
        if (!cert || !Object.keys(cert).length) {
          resolve({
            usaTls: Boolean(version),
            version,
            cipher: cipher?.name,
            alpn,
            nombres: [],
            error: version ? undefined : "El destino no presentó certificado TLS.",
          });
          return;
        }
        const nombres = String(cert.subjectaltname ?? "")
          .split(",")
          .map((item) => item.replace(/DNS:/gi, "").trim())
          .filter(Boolean);
        const nombre = (value?: string | string[]) => (Array.isArray(value) ? value[0] : value);
        resolve({
          usaTls: true,
          version,
          cipher: cipher ? `${cipher.name}${cipher.version ? ` · ${cipher.version}` : ""}` : undefined,
          alpn,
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
      resolve({ usaTls: false, nombres: [], error: "Tiempo de espera TLS agotado." });
    });
    socket.on("error", (error) => {
      resolve({ usaTls: false, nombres: [], error: error.message });
    });
  });
}

async function rangoRdap(ip: string): Promise<{ rangos: string[]; nombre?: string }> {
  const urls = [
    `https://rdap.org/ip/${encodeURIComponent(ip)}`,
    `https://rdap.arin.net/registry/ip/${encodeURIComponent(ip)}`,
  ];
  for (const url of urls) {
    try {
      const response = await fetch(url, {
        headers: { Accept: "application/rdap+json, application/json", "User-Agent": "MapaRedPacketTracer/1.0" },
        signal: AbortSignal.timeout(5000),
        redirect: "follow",
      });
      if (!response.ok) continue;
      const data = (await response.json()) as {
        name?: string;
        handle?: string;
        startAddress?: string;
        endAddress?: string;
        cidr0_cidrs?: { v4prefix?: string; length?: number }[];
      };
      const cidrs = (data.cidr0_cidrs ?? [])
        .filter((item) => item.v4prefix && item.length != null)
        .map((item) => `${item.v4prefix}/${item.length}`);
      if (!cidrs.length && data.startAddress && data.endAddress) {
        cidrs.push(`${data.startAddress} – ${data.endAddress}`);
      }
      if (cidrs.length) return { rangos: cidrs, nombre: data.name || data.handle };
    } catch {
      continue;
    }
  }
  return { rangos: [] };
}

async function cabecerasHttp(
  hostname: string,
  ip: string,
): Promise<{ status?: number; location?: string; headers: Record<string, string>; detail: string }> {
  for (const protocol of ["https", "http"] as const) {
    const result = await requestPinned({
      protocol,
      hostname,
      ip,
      method: "GET",
      timeoutMs: 4000,
      userAgent: "MapaRedPacketTracer/1.0 (ficha de host)",
    });
    if (result.ok) {
      return {
        status: result.statusCode,
        location: result.headers.location,
        headers: result.headers,
        detail: `GET ${protocol}://${hostname}/ → ${result.statusCode}`,
      };
    }
  }
  return { headers: {}, detail: "GET/HEAD sin respuesta HTTP." };
}

export async function construirFichaPublica(raw: string): Promise<Partial<FichaHost>> {
  const resolved = await resolvePublicTarget(raw);
  const ip = resolved.publicAddresses[0];
  const hostname = resolved.hostname;
  const [probe, dnsInfo, tlsInfo, http, contexto, rango] = await Promise.all([
    probePublicTarget(hostname, [443, 80, 53]),
    registros(hostname),
    leerTls(hostname, ip),
    cabecerasHttp(hostname, ip),
    lookupIpContext(ip).catch(() => null),
    rangoRdap(ip),
  ]);

  const cdn = detectCdn({
    headers: http.headers,
    cnames: dnsInfo.cname,
    asn: contexto && "asn" in contexto ? contexto.asn : undefined,
    org: contexto && "org" in contexto ? contexto.org : undefined,
  });

  const tecnologias = tecnologiasDesdeCabeceras(http.headers);
  if (tlsInfo.usaTls && tlsInfo.version) tecnologias.unshift(`TLS ${tlsInfo.version}`);
  if (tlsInfo.alpn) tecnologias.push(`ALPN ${tlsInfo.alpn}`);
  if (http.headers["strict-transport-security"]) tecnologias.push("HSTS");

  return {
    origenConsulta: "vivo",
    ip,
    ips: [...new Set([...(dnsInfo.a.length ? dnsInfo.a : resolved.publicAddresses), ip])],
    rangos: rango.rangos,
    hostname,
    asn: contexto && "asn" in contexto ? contexto.asn : probe.asn,
    operadora: contexto && "org" in contexto ? contexto.org || contexto.isp : probe.org,
    ciudad: contexto && "city" in contexto ? contexto.city : undefined,
    pais: contexto && "country" in contexto ? contexto.country : undefined,
    red: rango.nombre,
    conexion: {
      alcanzable: probe.reachable,
      latenciaMs: probe.latencyMs,
      metodo: probe.method,
      detalle: `${probe.detail} ${http.detail}`.trim(),
      visibleDesdeEquipo: probe.reachable,
      httpStatus: http.status ?? probe.statusCode,
      redireccion: http.location,
    },
    dns: dnsInfo,
    tls: tlsInfo,
    cdn,
    tecnologias,
    servicios: [
      ...(probe.ports ?? []).filter((port) => port.open).map((port) => port.service || `tcp/${port.port}`),
      cdn.detected && cdn.provider ? `CDN ${cdn.provider}` : "",
    ].filter(Boolean),
    puertos: (probe.ports ?? []).map((port) => ({ port: port.port, open: port.open, service: port.service })),
    cabeceras: cabecerasVisibles(http.headers),
    limitaciones: [
      "Consulta en vivo de un destino público. Visible no significa autorizado para acceder.",
      rango.rangos.length ? "El rango IP proviene del registro RDAP público." : "No se obtuvo el rango RDAP de esta IP.",
    ],
  };
}
