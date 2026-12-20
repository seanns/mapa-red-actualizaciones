import type { RedLocalSnapshot } from "./diagnostico";
import type { TlsCertificado } from "./diagnostico";
import { classifyAddress, ipv4EnCidr, isIpv4 } from "./ip";
import type { CdnDetection, ClientNetworkContext, DeviceNode, TopologyLink, TopologyState } from "./types";

export interface FichaTls extends TlsCertificado {
  usaTls: boolean;
  version?: string;
  cipher?: string;
  alpn?: string;
}

export interface FichaHost {
  nodoId: string;
  titulo: string;
  origenConsulta: "mapa" | "vivo" | "local" | "demo";
  cargando?: boolean;
  error?: string;
  tipo: string;
  ip?: string;
  ips: string[];
  rangos: string[];
  hostname?: string;
  mac?: string;
  asn?: string;
  operadora?: string;
  ciudad?: string;
  pais?: string;
  red?: string;
  conexion: {
    alcanzable: boolean | null;
    latenciaMs?: number;
    metodo?: string;
    detalle: string;
    visibleDesdeEquipo: boolean | null;
    httpStatus?: number;
    redireccion?: string;
  };
  dns: {
    a: string[];
    aaaa: string[];
    cname: string[];
    mx: string[];
    ns: string[];
  };
  tls?: FichaTls;
  cdn?: CdnDetection;
  tecnologias: string[];
  servicios: string[];
  puertos: { port: number; open: boolean; service?: string }[];
  cabeceras: { nombre: string; valor: string }[];
  vecinos: { id: string; label: string; relacion: string; ip?: string; hostname?: string }[];
  destinosRelacionados: { label: string; hostname?: string; ip?: string; via: string }[];
  limitaciones: string[];
}

const CABECERAS_VISIBLES = [
  "server",
  "content-type",
  "strict-transport-security",
  "content-security-policy",
  "x-powered-by",
  "via",
  "location",
  "cf-ray",
  "x-cache",
  "x-served-by",
  "alt-svc",
];

export function cabecerasVisibles(headers: Record<string, string> | undefined): { nombre: string; valor: string }[] {
  if (!headers) return [];
  return CABECERAS_VISIBLES.filter((nombre) => headers[nombre]).map((nombre) => ({
    nombre,
    valor: headers[nombre].slice(0, 180),
  }));
}

function vecinosDe(node: DeviceNode, topology: TopologyState): FichaHost["vecinos"] {
  const byId = new Map(topology.nodes.map((item) => [item.id, item]));
  return topology.links
    .filter((link) => link.from === node.id || link.to === node.id)
    .map((link: TopologyLink) => {
      const otherId = link.from === node.id ? link.to : link.from;
      const other = byId.get(otherId);
      return {
        id: otherId,
        label: other?.label || otherId,
        relacion: link.relacion || link.label || (link.kind === "servicio" ? "servicio" : "enlace"),
        ip: other?.ip,
        hostname: other?.hostname,
      };
    });
}

function destinosDe(node: DeviceNode, topology: TopologyState): FichaHost["destinosRelacionados"] {
  const byId = new Map(topology.nodes.map((item) => [item.id, item]));
  const related = new Map<string, FichaHost["destinosRelacionados"][number]>();
  const add = (item: DeviceNode | undefined, via: string) => {
    if (!item || item.id === node.id) return;
    if (!item.hostname && !item.ip) return;
    related.set(item.id, {
      label: item.label,
      hostname: item.hostname,
      ip: item.ip,
      via,
    });
  };

  for (const link of topology.links) {
    if (link.from !== node.id && link.to !== node.id) continue;
    const other = byId.get(link.from === node.id ? link.to : link.from);
    add(other, link.relacion || link.label || "enlace directo");
    if (!other) continue;
    for (const next of topology.links) {
      if (next.from !== other.id && next.to !== other.id) continue;
      const far = byId.get(next.from === other.id ? next.to : next.from);
      if (far && (far.hostname || far.kind === "servidor" || far.kind === "dns" || far.id.startsWith("dom-") || far.id.startsWith("dest-"))) {
        add(far, `vía ${other.label}`);
      }
    }
  }

  if (node.id === "nube" || node.id === "acceso" || node.kind === "ont" || node.kind === "router" || node.kind === "cgnat") {
    for (const item of topology.nodes) {
      if (item.hostname || item.kind === "dns" || item.kind === "servidor") add(item, "alcanzable desde este camino");
    }
  }

  return [...related.values()].slice(0, 24);
}

export function fichaDesdeTopologia(
  node: DeviceNode,
  topology: TopologyState,
  redLocal?: RedLocalSnapshot | null,
  context?: ClientNetworkContext | null,
): FichaHost {
  const local = node.ip ? classifyAddress(node.ip) !== "publica" : node.id === "local" || node.kind === "ont" || node.kind === "router";
  const rangos: string[] = [];
  if (local && node.ip && redLocal?.cidrSugerido && ipv4EnCidr(node.ip, redLocal.cidrSugerido)) {
    rangos.push(redLocal.cidrSugerido);
  }
  if (local && redLocal?.interfazActiva?.mascara && node.ip && redLocal.cidrSugerido && ipv4EnCidr(node.ip, redLocal.cidrSugerido)) {
    rangos.push(`máscara ${redLocal.interfazActiva.mascara}`);
  }
  if (local && node.ip && isIpv4(node.ip) && !rangos.length) {
    const partes = node.ip.split(".");
    rangos.push(`${partes[0]}.${partes[1]}.${partes[2]}.0/24`);
  }

  const limitaciones = [
    "Visible desde este equipo no significa autorizado para acceder.",
    "Las sondas públicas usan DNS, TCP acotado, GET/HEAD y el certificado TLS presentado. No hay payloads ni evasión.",
  ];
  if (topology.origin === "demo") {
    limitaciones.unshift("El mapa actual es un ejemplo. Si el nodo tiene un host público, la ficha puede completar datos en vivo.");
  }
  if (local) {
    limitaciones.push("Los destinos locales no se sondean desde el backend. Se usa el mapa, el equipo y, si está conectado, el agente.");
  }

  return {
    nodoId: node.id,
    titulo: node.label,
    origenConsulta: topology.origin === "demo" ? "demo" : local ? "local" : "mapa",
    tipo: node.kind,
    ip: node.ip,
    ips: node.ip ? [node.ip] : [],
    rangos: [...new Set(rangos)],
    hostname: node.hostname,
    mac: node.mac,
    asn: node.asn,
    operadora: node.isp || context?.isp || context?.org,
    ciudad: node.city || context?.city,
    pais: node.country || context?.country,
    red: node.networkType,
    conexion: {
      alcanzable: node.ping?.reachable ?? null,
      latenciaMs: node.ping?.avgMs,
      metodo: node.ping?.method,
      detalle: node.ping?.detail || "Sin medición adicional todavía.",
      visibleDesdeEquipo: node.ping?.reachable ?? null,
    },
    dns: {
      a: node.ip ? [node.ip] : [],
      aaaa: [],
      cname: node.cnames ?? [],
      mx: [],
      ns: [],
    },
    cdn: node.cdn,
    tecnologias: node.servicios ?? [],
    servicios: node.servicios ?? [],
    puertos: (node.ports ?? []).map((port) => ({ port: port.port, open: port.open, service: port.service })),
    cabeceras: [],
    vecinos: vecinosDe(node, topology),
    destinosRelacionados: destinosDe(node, topology),
    limitaciones,
  };
}

export function objetivoFicha(node: DeviceNode): string | null {
  const host = node.hostname?.trim();
  if (host && host.includes(".")) return host;
  if (node.ip && isIpv4(node.ip) && classifyAddress(node.ip) === "publica") return node.ip;
  return null;
}

export function fusionarFicha(base: FichaHost, remota: Partial<FichaHost>): FichaHost {
  return {
    ...base,
    ...remota,
    nodoId: base.nodoId,
    titulo: base.titulo,
    tipo: base.tipo,
    origenConsulta: remota.origenConsulta ?? "vivo",
    ips: remota.ips?.length ? remota.ips : base.ips,
    rangos: [...new Set([...(base.rangos ?? []), ...(remota.rangos ?? [])])],
    dns: remota.dns ?? base.dns,
    tecnologias: remota.tecnologias?.length ? remota.tecnologias : base.tecnologias,
    servicios: [...new Set([...(base.servicios ?? []), ...(remota.servicios ?? [])])],
    puertos: remota.puertos?.length ? remota.puertos : base.puertos,
    cabeceras: remota.cabeceras?.length ? remota.cabeceras : base.cabeceras,
    vecinos: base.vecinos,
    destinosRelacionados: base.destinosRelacionados,
    limitaciones: [...new Set([...(base.limitaciones ?? []), ...(remota.limitaciones ?? [])])],
    conexion: { ...base.conexion, ...(remota.conexion ?? {}) },
  };
}
