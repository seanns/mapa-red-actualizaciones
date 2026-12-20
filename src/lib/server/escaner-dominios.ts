import dns from "node:dns/promises";
import tls from "node:tls";
import {
  LIMITE_ESCANEO_MS,
  MAX_APEXES_ASOCIADOS,
  MAX_NOMBRES_TOTAL,
  MAX_SONDAS_HTTP_TOTAL,
  MAX_SUBDOMINIOS,
  NOMBRES_COMUNES_SUBDOMINIO,
  apexesAsociadosDesdeCt,
  apexesHermanos,
  dominioApex,
  esDominioEscaneable,
  perteneceAlApex,
  esInfraestructuraCompartida,
  esServicioDeTercero,
  extraerNombresCt,
  hostsDesdeHtml,
  hostDesdeMx,
  marcaDeApex,
  relacionadoConMarca,
  type DnsDominioDetalle,
  type DominioAsociado,
  type EscaneoDominios,
  type ServidorHallado,
  type SubdominioHallado,
} from "../dominios";
import { detectCdn } from "../cdn";
import { isIpv4, isPrivateOrReservedIpv4 } from "../ip";
import { requestPinned } from "./http-pin";
import { probePublicTarget } from "./probes";
import { resolvePublicTarget } from "./safe-target";

const MAX_CT_BYTES = 2_000_000;

function soloPublicas(ips: string[]): string[] {
  return ips.filter((ip) => isIpv4(ip) && !isPrivateOrReservedIpv4(ip));
}

async function resolverDetalle(dominio: string): Promise<DnsDominioDetalle> {
  const result: DnsDominioDetalle = { dominio, a: [], aaaa: [], cname: [], mx: [], ns: [], txt: [] };
  const take = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await conTiempo(fn(), 2500, fallback);
    } catch {
      return fallback;
    }
  };
  result.a = soloPublicas(await take(() => dns.resolve4(dominio), []));
  result.aaaa = await take(() => dns.resolve6(dominio), []);
  result.cname = await take(() => dns.resolveCname(dominio), []);
  result.mx = await take(async () => (await dns.resolveMx(dominio)).map((item) => `${item.priority} ${item.exchange}`), []);
  result.ns = await take(() => dns.resolveNs(dominio), []);
  result.txt = await take(async () => (await dns.resolveTxt(dominio)).map((item) => item.join("")), []);
  if (!result.a.length && !result.aaaa.length && !result.cname.length) {
    result.error = "No se resolvieron registros A/AAAA/CNAME.";
  }
  return result;
}

async function leerJsonCt(url: string): Promise<{ ok: boolean; status: number; payload?: unknown; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "MapaRedDominios/1.0 (inventario DNS autorizado)" },
    });
    if (!response.ok) return { ok: false, status: response.status, error: `HTTP ${response.status}` };
    const text = await response.text();
    if (text.length > MAX_CT_BYTES) return { ok: false, status: response.status, error: "La respuesta de certificados es demasiado grande." };
    if (!text.trim() || text.trim() === "null") return { ok: true, status: response.status, payload: [] };
    return { ok: true, status: response.status, payload: JSON.parse(text) as unknown };
  } catch (error) {
    return { ok: false, status: 0, error: error instanceof Error ? error.message : "error de red" };
  } finally {
    clearTimeout(timer);
  }
}

async function consultarCt(apex: string): Promise<{ nombres: string[]; payload?: unknown; error?: string }> {
  const crt = await leerJsonCt(`https://crt.sh/?q=${encodeURIComponent(`%.${apex}`)}&output=json`);
  if (crt.ok) return { nombres: extraerNombresCt(crt.payload, apex), payload: crt.payload };
  const spotter = await leerJsonCt(
    `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(apex)}&include_subdomains=true&expand=dns_names`,
  );
  if (spotter.ok) return { nombres: extraerNombresCt(spotter.payload, apex), payload: spotter.payload };
  return {
    nombres: [],
    error: `crt.sh ${crt.error || "sin datos"}; Cert Spotter ${spotter.error || "sin datos"}`,
  };
}

async function conTiempo<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function resolverSiPublico(nombre: string): Promise<DnsDominioDetalle | null> {
  return conTiempo(
    (async () => {
      try {
        await resolvePublicTarget(nombre);
        return resolverDetalle(nombre);
      } catch {
        return null;
      }
    })(),
    2500,
    null,
  );
}

async function enLotes<T, R>(items: T[], tamano: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += tamano) {
    const lote = await Promise.all(items.slice(i, i + tamano).map(fn));
    out.push(...lote);
  }
  return out;
}

function hostDeUrl(valor: string | undefined): string | null {
  if (!valor) return null;
  try {
    const url = new URL(valor, "https://placeholder.invalid");
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    return host && host !== "placeholder.invalid" ? host : null;
  } catch {
    return null;
  }
}

async function nombresTls(hostname: string, ip: string): Promise<{ nombres: string[]; organizacion?: string }> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: ip, port: 443, servername: hostname, timeout: 3500, rejectUnauthorized: false },
      () => {
        const cert = socket.getPeerCertificate();
        socket.end();
        const nombres = String(cert?.subjectaltname ?? "")
          .split(",")
          .map((item) => item.replace(/DNS:/gi, "").trim().toLowerCase().replace(/^\*\./, ""))
          .filter(Boolean);
        const organizacion = String(cert?.subject?.O ?? "").trim() || undefined;
        resolve({ nombres, organizacion });
      },
    );
    socket.on("timeout", () => {
      socket.destroy();
      resolve({ nombres: [] });
    });
    socket.on("error", () => resolve({ nombres: [] }));
  });
}

async function enlacesDePagina(hostname: string, ip: string): Promise<string[]> {
  let hostActual = hostname;
  let ipActual = ip;
  let ruta = "/";
  for (let salto = 0; salto < 4; salto += 1) {
    const result = await requestPinned({
      protocol: "https",
      hostname: hostActual,
      ip: ipActual,
      method: "GET",
      path: ruta,
      timeoutMs: 15000,
      maxBytes: 900_000,
      userAgent: "MapaRedDominios/1.0 (inventario DNS autorizado)",
    });
    const location = result.headers.location;
    if (location && result.statusCode && result.statusCode >= 300 && result.statusCode < 400) {
      try {
        const destino = new URL(location, `https://${hostActual}${ruta}`);
        const siguiente = destino.hostname === hostActual ? { a: [ipActual] } : await resolverSiPublico(destino.hostname);
        if (!siguiente?.a[0]) return hostsDesdeHtml(result.body);
        hostActual = destino.hostname;
        ipActual = siguiente.a[0];
        ruta = `${destino.pathname || "/"}${destino.search || ""}`;
        continue;
      } catch {
        return hostsDesdeHtml(result.body);
      }
    }
    return hostsDesdeHtml(result.body);
  }
  return [];
}

async function redireccionDe(hostname: string, ip: string): Promise<string | null> {
  for (const protocol of ["https", "http"] as const) {
    const result = await requestPinned({
      protocol,
      hostname,
      ip,
      method: "HEAD",
      timeoutMs: 3500,
      userAgent: "MapaRedDominios/1.0 (inventario DNS autorizado)",
    });
    const host = hostDeUrl(result.headers.location);
    if (host) return host;
  }
  return null;
}

export type DecisionTiempo = "extender" | "terminar";

export interface ControlEscaneoDominios {
  sinLimiteTiempo?: () => boolean;
  alPedirExtension?: () => Promise<DecisionTiempo>;
  cancelado?: () => boolean;
  onAvance?: (avance: { apexActual: string; dominios: number; nombres: number; asociados: number }) => void;
  onParcial?: (report: EscaneoDominios) => void;
}

export async function ejecutarEscaneoDominios(input: {
  dominio: string;
  autorizacionConfirmada?: boolean;
  control?: ControlEscaneoDominios;
}): Promise<EscaneoDominios> {
  const parsed = esDominioEscaneable(input.dominio);
  if (!parsed.ok || !parsed.dominio) throw new Error(parsed.motivo || "Dominio no válido.");
  const entradaDominio = parsed.dominio;
  const apex = dominioApex(entradaDominio);
  if (!apex) throw new Error("No se pudo obtener el dominio principal.");
  await resolvePublicTarget(apex);

  const limitaciones = [
    "Solo se consultan dominios públicos. No se enumeran equipos de la LAN ni nombres locales.",
    "Los subdominios salen de DNS de nombres habituales y de certificados públicos (CT). No hay fuerza bruta masiva ni transferencia de zona.",
    "Los dominios asociados se aceptan si comparten la marca, aparecen en un certificado, un CNAME, un certificado TLS o una redirección. El proceso se repite hasta que no queda otro asociado con IP pública, con un tope de 2000 dominios.",
    "El encadenado tiene un límite de una hora. Si hace falta seguir, la app pregunta si continuar sin límite de tiempo.",
    "Visible desde este equipo no significa autorizado para acceder. Las sondas HTTP usan GET/HEAD.",
    "Confirme que el dominio es suyo o que tiene autorización para inventariarlo.",
  ];

  const dnsApex = await resolverDetalle(apex);
  const hallados = new Map<string, SubdominioHallado>();
  let publicar = () => {};
  const add = (item: SubdominioHallado) => {
    if (hallados.has(item.nombre) || hallados.size >= MAX_NOMBRES_TOTAL) return;
    hallados.set(item.nombre, item);
    publicar();
  };

  add({
    nombre: apex,
    fuente: "apex",
    apex,
    a: dnsApex.a,
    aaaa: dnsApex.aaaa,
    cname: dnsApex.cname,
    visibleDesdeEquipo: Boolean(dnsApex.a.length || dnsApex.aaaa.length || dnsApex.cname.length),
    detalle: dnsApex.error || `DNS del dominio principal ${apex}.`,
  });

  if (parsed.dominio !== apex) {
    const entrada = await resolverSiPublico(parsed.dominio);
    if (entrada) {
      add({
        nombre: parsed.dominio,
        fuente: "entrada",
        apex,
        a: entrada.a,
        aaaa: entrada.aaaa,
        cname: entrada.cname,
        visibleDesdeEquipo: Boolean(entrada.a.length || entrada.cname.length),
        detalle: entrada.error || `Nombre indicado por el usuario: ${parsed.dominio}.`,
      });
    }
  }

  let dnsComun = 0;
  let certificados = 0;
  const confirmada = Boolean(input.autorizacionConfirmada);
  const asociados: DominioAsociado[] = [];
  const certificadosTls: { host: string; organizacion?: string; nombres: string[] }[] = [];
  const servidores: ServidorHallado[] = [];
  const vistosServidor = new Set<string>();
  const marca = marcaDeApex(apex);
  let apexEnCurso = apex;

  publicar = () => {
    const parcial: EscaneoDominios = {
      generadoEn: new Date().toISOString(),
      entrada: entradaDominio,
      apex,
      autorizacionConfirmada: confirmada,
      dnsApex,
      subdominios: [...hallados.values()],
      servidores: [...servidores],
      asociados: [...asociados],
      certificados: [...certificadosTls],
      fuentes: { dnsComun, certificados },
      limitaciones: confirmada
        ? [...limitaciones, "Escaneo en curso. Los nombres aparecen a medida que se confirman."]
        : [...limitaciones],
    };
    input.control?.onParcial?.(parcial);
    input.control?.onAvance?.({
      apexActual: apexEnCurso,
      dominios: 1 + asociados.length,
      nombres: hallados.size,
      asociados: asociados.length,
    });
  };
  publicar();

  const agregarServidor = async (nombre: string, rol: ServidorHallado["rol"], apexServidor: string) => {
    const host = nombre.replace(/\.$/, "").toLowerCase();
    if (!host || vistosServidor.has(`${rol}:${host}`)) return;
    vistosServidor.add(`${rol}:${host}`);
    const dnsInfo = await resolverSiPublico(host);
    servidores.push({
      nombre: host,
      rol,
      apex: apexServidor,
      a: dnsInfo?.a ?? [],
      cdn: detectCdn({ cnames: dnsInfo?.cname ?? [], headers: {} }),
    });
    publicar();
  };

  const inventariarApex = async (
    actual: string,
    fuenteApex: SubdominioHallado["fuente"],
    detalleApex: string,
    opciones: { ct: boolean; vence: number },
  ) => {
    const dnsInfo = actual === apex ? dnsApex : await resolverDetalle(actual);
    if (actual !== apex) {
      add({
        nombre: actual,
        fuente: fuenteApex,
        apex: actual,
        a: dnsInfo.a,
        aaaa: dnsInfo.aaaa,
        cname: dnsInfo.cname,
        visibleDesdeEquipo: Boolean(dnsInfo.a.length || dnsInfo.aaaa.length || dnsInfo.cname.length),
        detalle: detalleApex,
      });
    }

    const nombresComunes = NOMBRES_COMUNES_SUBDOMINIO.map((label) => `${label}.${actual}`);
    const resueltos = await enLotes(nombresComunes, 6, async (nombre) => ({ nombre, dns: await resolverSiPublico(nombre) }));
    for (const item of resueltos) {
      if (Date.now() > opciones.vence) break;
      if (!item.dns || hallados.size >= MAX_NOMBRES_TOTAL) continue;
      if ([...hallados.values()].filter((nodo) => nodo.apex === actual).length >= MAX_SUBDOMINIOS) break;
      dnsComun += 1;
      add({
        nombre: item.nombre,
        fuente: "dns-comun",
        apex: actual,
        a: item.dns.a,
        aaaa: item.dns.aaaa,
        cname: item.dns.cname,
        visibleDesdeEquipo: true,
        detalle: `Resuelto por DNS: ${item.nombre} → ${item.dns.a[0] || item.dns.cname[0] || "sin A"}.`,
      });
    }

    const ct =
      opciones.ct && Date.now() < opciones.vence
        ? await conTiempo(consultarCt(actual), 28000, { nombres: [] as string[], error: "La consulta de certificados tardó demasiado." })
        : { nombres: [] as string[] };
    if (ct.error && limitaciones.filter((item) => item.startsWith("Certificados públicos de ")).length < 6) {
      limitaciones.push(`Certificados públicos de ${actual}: ${ct.error}`);
    }
    for (const nombre of ct.nombres) {
      if (hallados.size >= MAX_NOMBRES_TOTAL) break;
      if (hallados.has(nombre)) continue;
      if ([...hallados.values()].filter((nodo) => nodo.apex === actual).length >= MAX_SUBDOMINIOS) break;
      const dnsNombre = await resolverSiPublico(nombre);
      certificados += 1;
      add({
        nombre,
        fuente: "ct",
        apex: actual,
        a: dnsNombre?.a ?? [],
        aaaa: dnsNombre?.aaaa ?? [],
        cname: dnsNombre?.cname ?? [],
        visibleDesdeEquipo: Boolean(dnsNombre?.a.length || dnsNombre?.cname.length),
        detalle: dnsNombre
          ? `Visto en certificados públicos y resuelto por DNS.`
          : `Visto en certificados públicos; DNS no resolvió una IP pública ahora.`,
      });
    }

    for (const ns of dnsInfo.ns) await agregarServidor(ns, "ns", actual);
    for (const mx of dnsInfo.mx) await agregarServidor(hostDesdeMx(mx), "mx", actual);

    const candidatos: Array<{ apex: string; evidencia: string }> = [];
    const anotar = (host: string, evidencia: string, exigirMarca = true) => {
      const otro = dominioApex(host);
      if (!otro || otro === actual || esInfraestructuraCompartida(host) || esInfraestructuraCompartida(otro)) return;
      if (esServicioDeTercero(host) || esServicioDeTercero(otro)) return;
      if (exigirMarca && marca && !relacionadoConMarca(otro, marca)) return;
      candidatos.push({ apex: otro, evidencia });
    };

    if (marca) {
      for (const hermano of apexesHermanos(actual)) anotar(hermano, `Misma marca ${marca} en otro sufijo público.`);
    }
    if (ct.payload && marca) {
      for (const otro of apexesAsociadosDesdeCt(ct.payload, actual, marca)) {
        anotar(otro, `Aparece en certificados públicos junto a ${actual}.`);
      }
    }
    for (const item of hallados.values()) {
      if (item.apex !== actual) continue;
      for (const cname of item.cname) anotar(cname, `CNAME de ${item.nombre}.`);
    }
    if (dnsInfo.a[0] && Date.now() < opciones.vence) {
      const [tlsInfo, destino, enlaces] = await Promise.all([
        nombresTls(actual, dnsInfo.a[0]),
        redireccionDe(actual, dnsInfo.a[0]),
        enlacesDePagina(actual, dnsInfo.a[0]),
      ]);
      if (tlsInfo.nombres.length || tlsInfo.organizacion) {
        certificadosTls.push({ host: actual, organizacion: tlsInfo.organizacion, nombres: tlsInfo.nombres });
      }
      for (const nombre of tlsInfo.nombres) anotar(nombre, `Nombre del certificado TLS de ${actual}.`, false);
      if (destino) anotar(destino, `Redirección HTTP de ${actual}.`, false);
      for (const enlace of enlaces) {
        anotar(enlace, `La página de ${actual} enlaza a ${enlace}.`, false);
        if (perteneceAlApex(enlace, actual) || candidatos.some((item) => item.apex === dominioApex(enlace))) {
          const dnsEnlace = await resolverSiPublico(enlace);
          if (dnsEnlace) {
            add({
              nombre: enlace,
              fuente: "asociado",
              apex: dominioApex(enlace) || actual,
              a: dnsEnlace.a,
              aaaa: dnsEnlace.aaaa,
              cname: dnsEnlace.cname,
              visibleDesdeEquipo: true,
              detalle: `Enlazado desde la página de ${actual}.`,
            });
          }
        }
      }
      const hostWww = `www.${actual}`;
      if (!tlsInfo.organizacion) {
        const dnsWww = await resolverSiPublico(hostWww);
        if (dnsWww?.a[0]) {
          const tlsWww = await nombresTls(hostWww, dnsWww.a[0]);
          if (tlsWww.nombres.length || tlsWww.organizacion) {
            certificadosTls.push({ host: hostWww, organizacion: tlsWww.organizacion, nombres: tlsWww.nombres });
          }
        }
      }
    }

    return candidatos;
  };

  if (confirmada) {
    const cola = [apex];
    const vistosApex = new Set([apex]);
    let sinLimite = Boolean(input.control?.sinLimiteTiempo?.());
    let vence = sinLimite ? Number.POSITIVE_INFINITY : Date.now() + LIMITE_ESCANEO_MS;
    let detenido = false;
    let preguntoExtension = false;

    const asegurarTiempo = async () => {
      if (input.control?.cancelado?.()) {
        detenido = true;
        return false;
      }
      if (input.control?.sinLimiteTiempo?.()) {
        sinLimite = true;
        vence = Number.POSITIVE_INFINITY;
      }
      if (sinLimite || Date.now() <= vence) return true;
      if (preguntoExtension || !input.control?.alPedirExtension) {
        detenido = true;
        return false;
      }
      preguntoExtension = true;
      const decision = await input.control.alPedirExtension();
      if (decision === "extender") {
        sinLimite = true;
        vence = Number.POSITIVE_INFINITY;
        preguntoExtension = false;
        limitaciones.push("El escaneo continuó sin límite de tiempo, por decisión en el aviso.");
        return true;
      }
      detenido = true;
      return false;
    };

    while (cola.length && vistosApex.size <= MAX_APEXES_ASOCIADOS) {
      if (!(await asegurarTiempo())) break;
      const actual = cola.shift();
      if (!actual) break;
      apexEnCurso = actual;
      publicar();
      const desde = asociados.find((item) => item.apex === actual)?.desde || apex;
      const candidatos = await inventariarApex(
        actual,
        actual === apex ? "apex" : "asociado",
        actual === apex ? dnsApex.error || `DNS del dominio principal ${apex}.` : `Dominio asociado a ${desde}.`,
        { ct: true, vence },
      );
      if (detenido) break;
      const unicos = [...new Map(candidatos.map((item) => [item.apex, item])).values()].filter(
        (item) => !vistosApex.has(item.apex),
      );
      const resueltos = await enLotes(unicos, 6, async (candidato) => ({
        candidato,
        publico: (sinLimite || Date.now() <= vence) && !input.control?.cancelado?.() ? await resolverSiPublico(candidato.apex) : null,
      }));
      for (const item of resueltos) {
        if (!item.publico || vistosApex.has(item.candidato.apex) || vistosApex.size >= MAX_APEXES_ASOCIADOS) continue;
        vistosApex.add(item.candidato.apex);
        asociados.push({ apex: item.candidato.apex, desde: actual, evidencia: item.candidato.evidencia });
        cola.push(item.candidato.apex);
        publicar();
      }
      if (hallados.size >= MAX_NOMBRES_TOTAL) {
        limitaciones.push(`Se alcanzó el máximo de ${MAX_NOMBRES_TOTAL} nombres hallados.`);
        break;
      }
    }
    if (vistosApex.size >= MAX_APEXES_ASOCIADOS && cola.length) {
      limitaciones.push(`Se alcanzó el máximo de ${MAX_APEXES_ASOCIADOS} dominios en la cadena asociada.`);
    }
    if (detenido && input.control?.cancelado?.()) {
      limitaciones.push("El escaneo se detuvo antes de terminar. El mapa muestra lo hallado hasta ese momento.");
    } else if (detenido) {
      limitaciones.push("El encadenado de dominios asociados se detuvo al cumplirse la hora. El mapa muestra lo hallado hasta ese momento.");
    }

    const ipsComunes = [...hallados.values()]
      .filter((item) => item.fuente === "dns-comun" && item.a.length)
      .map((item) => [...item.a].sort().join(","));
    const repetidas = ipsComunes.filter((ip, _, list) => list.filter((other) => other === ip).length >= 4);
    if (repetidas.length >= 4) {
      limitaciones.push("Varios nombres habituales resolvieron a las mismas IP. Puede haber un registro DNS comodín.");
    }

    const candidatosHttp = [...hallados.values()]
      .filter((item) => item.a.length)
      .slice(0, MAX_SONDAS_HTTP_TOTAL);
    for (const item of candidatosHttp) {
      if (input.control?.cancelado?.()) break;
      if (!sinLimite && !input.control?.sinLimiteTiempo?.() && Date.now() > vence) break;
      try {
        const sonda = await probePublicTarget(item.nombre, [443, 80]);
        item.httpStatus = sonda.statusCode;
        item.latencyMs = sonda.latencyMs;
        item.cdn = sonda.cdn;
        item.puertos = sonda.ports?.map((port) => ({ port: port.port, open: port.open, service: port.service }));
        item.visibleDesdeEquipo = Boolean(item.visibleDesdeEquipo || sonda.reachable);
        item.detalle = `${item.detalle} ${sonda.detail}`.trim();
        if (!item.cdn?.detected) {
          item.cdn = detectCdn({ cnames: item.cname, headers: {} });
        }
      } catch (error) {
        item.detalle = `${item.detalle} Sonda HTTP no completó: ${error instanceof Error ? error.message : "error"}.`;
      }
    }
  } else {
    limitaciones.push("Sin confirmación de autorización solo se resolvió el DNS del dominio principal y del nombre indicado.");
    for (const ns of dnsApex.ns) await agregarServidor(ns, "ns", apex);
    for (const mx of dnsApex.mx) await agregarServidor(hostDesdeMx(mx), "mx", apex);
  }

  for (const item of hallados.values()) {
    if (!item.cdn?.detected) item.cdn = detectCdn({ cnames: item.cname, headers: {} });
    for (const cname of item.cname) {
      if (![...hallados.keys()].includes(cname.toLowerCase())) await agregarServidor(cname, "cname", item.apex || apex);
    }
  }

  return {
    generadoEn: new Date().toISOString(),
    entrada: entradaDominio,
    apex,
    autorizacionConfirmada: confirmada,
    dnsApex,
    subdominios: [...hallados.values()],
    servidores,
    asociados,
    certificados: certificadosTls,
    fuentes: { dnsComun, certificados },
    limitaciones,
  };
}
