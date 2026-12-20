import type { DiagnosticoConexion } from "./diagnostico";
import { dominioApex, type EscaneoDominios } from "./dominios";
import { classifyAddress, isIpv4 } from "./ip";
import { latencyStatus, methodFromSource, pingFromResult } from "./status";
import type {
  AgentHost,
  ClientNetworkContext,
  DataOrigin,
  DeviceKind,
  DeviceNode,
  ParsedImport,
  ProbeResult,
  TopologyLink,
  TopologyState,
} from "./types";

function kindForHost(ip?: string, hostname?: string, hop?: number): DeviceKind {
  if (hostname && /dns|one\.one|cloudflare|google/i.test(hostname)) return "dns";
  if (ip === "8.8.8.8" || ip === "1.1.1.1" || ip === "9.9.9.9") return "dns";
  if (ip && classifyAddress(ip) === "cgnat") return "cgnat";
  if (ip && (ip.endsWith(".1") || ip.endsWith(".254")) && classifyAddress(ip) !== "publica") return "router";
  if (hop === 1) return "router";
  if (ip && classifyAddress(ip) === "publica") return "servidor";
  if (hostname) return "servidor";
  return "desconocido";
}

function hostKey(value?: string): string | undefined {
  const text = value?.trim().toLowerCase();
  return text || undefined;
}

function sameProbeHost(node: DeviceNode, result: ProbeResult): boolean {
  if (node.id === "local" || node.id === "acceso" || node.id === "nube") return false;
  if (result.resolvedIp && node.ip === result.resolvedIp) return true;
  if (isIpv4(result.target) && node.ip === result.target) return true;
  const names = [hostKey(result.hostname), hostKey(result.target)].filter((item): item is string => Boolean(item));
  const nodeNames = [hostKey(node.hostname), hostKey(node.label)].filter((item): item is string => Boolean(item));
  return names.some((name) => nodeNames.includes(name));
}

function upsertNode(nodes: DeviceNode[], node: DeviceNode) {
  const idx = nodes.findIndex((n) => n.id === node.id || (node.ip && n.ip === node.ip));
  if (idx >= 0) {
    nodes[idx] = {
      ...nodes[idx],
      ...node,
      ports: node.ports ?? nodes[idx].ports,
      ping: node.ping ?? nodes[idx].ping,
      cdn: node.cdn ?? nodes[idx].cdn,
      x: nodes[idx].x,
      y: nodes[idx].y,
    };
    return nodes[idx];
  }
  nodes.push(node);
  return node;
}

function upsertNodeById(nodes: DeviceNode[], node: DeviceNode) {
  const idx = nodes.findIndex((n) => n.id === node.id);
  if (idx >= 0) {
    nodes[idx] = {
      ...nodes[idx],
      ...node,
      ports: node.ports ?? nodes[idx].ports,
      ping: node.ping ?? nodes[idx].ping,
      cdn: node.cdn ?? nodes[idx].cdn,
      x: nodes[idx].x,
      y: nodes[idx].y,
    };
    return nodes[idx];
  }
  nodes.push(node);
  return node;
}

function upsertLink(links: TopologyLink[], link: TopologyLink) {
  const idx = links.findIndex(
    (l) => (l.from === link.from && l.to === link.to) || (l.from === link.to && l.to === link.from),
  );
  if (idx >= 0) links[idx] = { ...links[idx], ...link };
  else links.push(link);
}

export function emptyLiveTopology(context?: ClientNetworkContext | null): TopologyState {
  const mobile = Boolean(
    context?.mobile ||
      context?.connection?.type === "cellular" ||
      /claro|mobile|móvil/i.test(`${context?.isp ?? ""} ${context?.org ?? ""}`),
  );
  const localKind: DeviceKind = mobile ? "smartphone" : "pc";
  return {
    origin: "vivo",
    title: "Escaneo en vivo",
    scanMode: "Web / HTTP",
    nodes: [
      {
        id: "local",
        kind: localKind,
        label: mobile ? "Este teléfono" : "Este equipo",
        ip: context?.localIpGuess,
        hostname: "cliente-local",
        isp: context?.isp,
        asn: context?.asn,
        city: context?.city,
        country: context?.country,
        networkType: describeNetwork(context),
        hop: 0,
        x: 120,
        y: 280,
        origen: "vivo",
        notes: context?.localIpGuess
          ? `IP local estimada por ${context.localIpMethod}.`
          : "El navegador no expone la IP local de forma fiable. Use el agente local para obtenerla.",
      },
      {
        id: "acceso",
        kind: mobile ? "antena" : "ont",
        label: mobile ? "Acceso radio / operadora" : "Router / ONT local",
        networkType: describeNetwork(context),
        hop: 1,
        x: 340,
        y: 280,
        origen: "vivo",
        notes: "Nodo lógico de acceso. Solo se confirma con ARP, gateway o traceroute reales.",
      },
      {
        id: "nube",
        kind: "nube",
        label: "Internet",
        hostname: context?.publicIp,
        ip: context?.publicIp,
        isp: context?.isp,
        asn: context?.asn,
        city: context?.city,
        country: context?.country,
        hop: 3,
        x: 620,
        y: 280,
        origen: "vivo",
        notes: "Salida a Internet observada por la IP pública del cliente.",
      },
    ],
    links: [
      {
        id: "local-acceso",
        from: "local",
        to: "acceso",
        status: "desconocido",
        method: "http-navegador",
        label: "LAN / radio",
      },
      {
        id: "acceso-nube",
        from: "acceso",
        to: "nube",
        status: context?.publicIp ? "parcial" : "desconocido",
        method: "backend-http",
        label: context?.isp ?? "WAN",
      },
    ],
  };
}

export function describeNetwork(context?: ClientNetworkContext | null): string {
  if (!context) return "Red del cliente (pendiente)";
  const bits: string[] = [];
  if (context.connection?.type) bits.push(traducirTipo(context.connection.type));
  if (context.connection?.effectiveType) bits.push(context.connection.effectiveType.toUpperCase());
  if (context.isp) bits.push(context.isp);
  else if (context.org) bits.push(context.org);
  return bits.join(" · ") || "Red del cliente";
}

function traducirTipo(type: string): string {
  const map: Record<string, string> = {
    wifi: "Wi-Fi",
    cellular: "Datos móviles",
    ethernet: "Ethernet",
    bluetooth: "Bluetooth",
    wimax: "WiMAX",
    none: "Sin conexión",
    other: "Otra",
    unknown: "Desconocida",
  };
  return map[type] ?? type;
}

export function applyProbeToTopology(topology: TopologyState, result: ProbeResult): TopologyState {
  const nodes = topology.nodes.map((n) => ({ ...n }));
  const links = topology.links.map((l) => ({ ...l }));
  const id = result.resolvedIp || result.target;
  const existingLocal = nodes.find((n) => sameProbeHost(n, result));
  const nodeId = existingLocal?.id ?? `host-${id}`;
  const ping = pingFromResult({
    reachable: result.reachable,
    method: result.method,
    latencyMs: result.latencyMs,
    minMs: result.minMs,
    avgMs: result.avgMs,
    maxMs: result.maxMs,
    lossPct: result.lossPct,
    detail: result.detail,
  });
  upsertNode(nodes, {
    id: nodeId,
    kind: kindForHost(result.resolvedIp || (isIpv4(result.target) ? result.target : undefined), result.hostname || result.target),
    label: result.hostname || result.target,
    ip: result.resolvedIp || (isIpv4(result.target) ? result.target : undefined),
    hostname: result.hostname || (!isIpv4(result.target) ? result.target : undefined),
    hop: 4,
    x: 860,
    y: 120 + (nodes.length % 6) * 90,
    origen: topology.origin === "demo" ? "vivo" : topology.origin,
    ports: result.ports,
    ping,
    notes: undefined,
    cdn: result.cdn,
    asn: result.asn,
    isp: result.org,
  });
  const from = nodes.some((n) => n.id === "nube") ? "nube" : "local";
  const status = latencyStatus(result.latencyMs ?? null, result.reachable, result.method === "http-navegador" && result.reachable);
  upsertLink(links, {
    id: `${from}-${nodeId}`,
    from,
    to: nodeId,
    latencyMs: result.reachable ? result.latencyMs ?? null : null,
    status: result.method === "http-navegador" && result.reachable ? "parcial" : status,
    method: result.method,
  });
  return {
    ...topology,
    origin: topology.origin === "demo" ? "vivo" : topology.origin,
    title: topology.origin === "demo" ? "Escaneo en vivo" : topology.title,
    scanMode: result.method.startsWith("backend") ? "Backend público" : "Web / HTTP",
    nodes,
    links,
  };
}

export function applyAgentHosts(
  topology: TopologyState,
  hosts: AgentHost[],
  extras?: { localIp?: string; gateway?: string | null; origin?: DataOrigin },
): TopologyState {
  const nodes = topology.nodes.map((n) => ({ ...n }));
  const links = topology.links.map((l) => ({ ...l }));
  if (extras?.localIp) {
    const local = nodes.find((n) => n.id === "local");
    if (local) local.ip = extras.localIp;
  }
  if (extras?.gateway) {
    upsertNode(nodes, {
      id: "acceso",
      kind: classifyAddress(extras.gateway) === "cgnat" ? "cgnat" : "ont",
      label: "Puerta de enlace",
      ip: extras.gateway,
      hop: 1,
      x: 340,
      y: 280,
      origen: extras.origin ?? "agente",
    });
  }
  hosts.forEach((host, index) => {
    if (extras?.localIp && host.ip === extras.localIp) {
      const local = nodes.find((n) => n.id === "local");
      if (local) {
        local.ip = host.ip;
        local.ping = pingFromResult({
          reachable: host.vivo,
          method: methodFromSource(host.metodo, extras?.origin === "importado" ? "importado" : "agente"),
          latencyMs: host.rttMs ?? undefined,
          detail: host.metodo ? `Descubierto por ${host.metodo}` : "Resultado del agente o importación",
        });
      }
      return;
    }
    const id = host.ip === extras?.gateway ? "acceso" : `host-${host.ip}`;
    const reachable = host.vivo;
    upsertNode(nodes, {
      id,
      kind: kindForHost(host.ip, host.hostname),
      label: host.hostname || host.ip,
      ip: host.ip,
      hostname: host.hostname,
      mac: host.mac,
      hop: host.ip === extras?.gateway ? 1 : 2,
      x: 520 + (index % 4) * 140,
      y: 120 + Math.floor(index / 4) * 110,
      origen: extras?.origin ?? "agente",
      ports: host.puertos?.map((port) => ({ port, open: true })),
      cdn: host.cdn,
      ping: pingFromResult({
        reachable,
        method: methodFromSource(host.metodo, extras?.origin === "importado" ? "importado" : "agente"),
        latencyMs: host.rttMs ?? undefined,
        detail: host.metodo ? `Descubierto por ${host.metodo}` : "Resultado del agente o importación",
      }),
    });
    const from = host.ip === extras?.gateway ? "local" : extras?.gateway ? "acceso" : "local";
    upsertLink(links, {
      id: `${from}-${id}`,
      from,
      to: id,
      latencyMs: reachable ? host.rttMs ?? null : null,
      status: latencyStatus(host.rttMs ?? null, reachable),
      method: methodFromSource(host.metodo, extras?.origin === "importado" ? "importado" : "agente"),
    });
  });
  return {
    ...topology,
    origin: extras?.origin ?? "agente",
    title: extras?.origin === "importado" ? "Topología importada" : "Escaneo con agente local",
    scanMode: extras?.origin === "importado" ? "Importado" : "Agente local",
    nodes,
    links,
  };
}

export function applyParsedImport(topology: TopologyState, parsed: ParsedImport): TopologyState {
  let next = applyAgentHosts(topology, parsed.hosts, {
    localIp: parsed.localIps[0],
    gateway: parsed.gateway,
    origin: "importado",
  });
  if (parsed.hops.length) {
    const nodes = next.nodes.map((n) => ({ ...n }));
    const links = next.links.map((l) => ({ ...l }));
    let prev = "local";
    parsed.hops.forEach((hop) => {
      if (hop.timeout || !hop.ip) return;
      const id = hop.hop === 1 ? "acceso" : `hop-${hop.hop}-${hop.ip}`;
      upsertNode(nodes, {
        id,
        kind: kindForHost(hop.ip, hop.hostname, hop.hop),
        label: hop.hostname || hop.ip,
        ip: hop.ip,
        hostname: hop.hostname,
        hop: hop.hop,
        x: 140 + hop.hop * 150,
        y: 260,
        origen: "importado",
        ping: pingFromResult({
          reachable: true,
          method: "importado",
          latencyMs: hop.rttMs ?? undefined,
          detail: `Salto ${hop.hop} importado de traceroute`,
        }),
      });
      upsertLink(links, {
        id: `${prev}-${id}`,
        from: prev,
        to: id,
        latencyMs: hop.rttMs ?? null,
        status: latencyStatus(hop.rttMs ?? null, true),
        method: "importado",
      });
      prev = id;
    });
    next = { ...next, nodes, links, scanMode: "Importado", origin: "importado", title: "Traceroute importado" };
  }
  return next;
}

export function applyRedLocalToTopology(
  topology: TopologyState,
  local: {
    hostname?: string;
    interfazActiva?: { ipv4?: string; puertaEnlace?: string; nombre?: string };
    dnsConfigurados?: string[];
    wifi?: { ssid?: string; senal?: string };
  },
): TopologyState {
  const nodes = topology.nodes.map((node) => ({ ...node }));
  const links = topology.links.map((link) => ({ ...link }));
  const localNode = nodes.find((node) => node.id === "local");
  if (localNode) {
    if (local.interfazActiva?.ipv4) localNode.ip = local.interfazActiva.ipv4;
    if (local.hostname) localNode.hostname = local.hostname;
    localNode.notes = [local.wifi?.ssid ? `Wi-Fi ${local.wifi.ssid}` : null, local.wifi?.senal, local.interfazActiva?.nombre]
      .filter(Boolean)
      .join(" · ");
  }
  const gateway = local.interfazActiva?.puertaEnlace;
  if (gateway) {
    upsertNode(nodes, {
      id: "acceso",
      kind: classifyAddress(gateway) === "cgnat" ? "cgnat" : "ont",
      label: "Puerta de enlace",
      ip: gateway,
      hop: 1,
      x: 340,
      y: 280,
      origen: topology.origin === "demo" ? "vivo" : topology.origin,
      notes: "Puerta de enlace de la interfaz activa.",
    });
  }
  (local.dnsConfigurados ?? []).forEach((dnsIp, index) => {
    const id = `dns-${dnsIp}`;
    upsertNodeById(nodes, {
      id,
      kind: "dns",
      label: `DNS ${dnsIp}`,
      ip: dnsIp,
      hop: 2,
      x: 500,
      y: 80 + index * 90,
      origen: "vivo",
      notes: "DNS configurado en este equipo. Sale por el proveedor.",
    });
    upsertLink(links, {
      id: `acceso-${id}`,
      from: gateway ? "acceso" : "local",
      to: id,
      status: "desconocido",
      method: "backend-dns",
      label: "DNS",
    });
  });
  if (gateway) {
    upsertLink(links, {
      id: "local-acceso",
      from: "local",
      to: "acceso",
      status: "ok",
      method: "importado",
      label: "LAN",
    });
  }
  return {
    ...topology,
    origin: topology.origin === "demo" ? "vivo" : topology.origin,
    title: topology.origin === "demo" ? "Escaneo en vivo" : topology.title,
    nodes,
    links,
  };
}

export function applyDiagnosticoToTopology(
  report: DiagnosticoConexion,
  context?: ClientNetworkContext | null,
): TopologyState {
  const localIp = report.equipo.interfazActiva?.ipv4 || context?.localIpGuess;
  const gateway = report.equipo.interfazActiva?.puertaEnlace;
  const nextContext: ClientNetworkContext = {
    publicIp: report.salida.ipPublica || context?.publicIp,
    isp: report.salida.isp || context?.isp,
    org: report.salida.org || context?.org,
    asn: report.salida.asn || context?.asn,
    city: report.salida.ciudad || context?.city,
    country: report.salida.pais || context?.country,
    source: report.salida.fuente || context?.source || "diagnostico",
    connection: context?.connection,
    localIpGuess: localIp,
    localIpMethod: "Diagnóstico del sistema operativo",
  };
  const base = emptyLiveTopology(nextContext);
  const nodes = base.nodes.map((node) => ({ ...node }));
  const links = base.links.map((link) => ({ ...link }));
  const local = nodes.find((node) => node.id === "local");
  if (local) {
    local.ip = localIp;
    local.hostname = report.equipo.hostname;
    local.notes = [
      report.equipo.wifi.ssid ? `Wi-Fi ${report.equipo.wifi.ssid}` : "Sin Wi-Fi conectado",
      report.equipo.wifi.senal,
      report.equipo.wifi.autenticacion,
      report.equipo.interfazActiva?.nombre,
    ]
      .filter(Boolean)
      .join(" · ");
    local.origen = "vivo";
  }

  if (gateway) {
    upsertNode(nodes, {
      id: "acceso",
      kind: classifyAddress(gateway) === "cgnat" ? "cgnat" : "ont",
      label: "Puerta de enlace",
      ip: gateway,
      hop: 1,
      x: 340,
      y: 280,
      origen: "vivo",
      notes: "Puerta de enlace leída de la interfaz activa de este equipo.",
    });
    upsertLink(links, {
      id: "local-acceso",
      from: "local",
      to: "acceso",
      status: "ok",
      method: "importado",
      label: "LAN",
    });
  }

  report.equipo.dnsConfigurados.forEach((dnsIp, index) => {
    const id = `dns-${dnsIp}`;
    upsertNode(nodes, {
      id,
      kind: "dns",
      label: `DNS ${dnsIp}`,
      ip: dnsIp,
      hop: 2,
      x: 480,
      y: 80 + index * 90,
      origen: "vivo",
      notes: "Servidor DNS configurado en este equipo.",
    });
    upsertLink(links, {
      id: `acceso-${id}`,
      from: gateway ? "acceso" : "local",
      to: id,
      status: "desconocido",
      method: "backend-dns",
      label: "DNS",
    });
  });

  const nube = nodes.find((node) => node.id === "nube");
  if (nube && report.salida.ipPublica) {
    nube.ip = report.salida.ipPublica;
    nube.hostname = report.salida.ipPublica;
    nube.isp = report.salida.isp;
    nube.asn = report.salida.asn;
    nube.notes = `IP pública observada. ISP ${report.salida.isp || report.salida.org || "n/d"}.`;
  }

  let prev = gateway ? "acceso" : "local";
  const hops = report.traceroute?.saltos ?? [];
  hops.forEach((salto) => {
    if (salto.timeout || !salto.ip) return;
    const id = salto.ip === gateway || salto.hop === 1 ? "acceso" : `hop-${salto.hop}-${salto.ip}`;
    upsertNode(nodes, {
      id,
      kind: kindForHost(salto.ip, undefined, salto.hop),
      label: salto.ip === gateway ? "Puerta de enlace" : `Salto ${salto.hop}`,
      ip: salto.ip,
      hop: salto.hop,
      x: 140 + salto.hop * 120,
      y: 280,
      origen: "vivo",
      ping: pingFromResult({
        reachable: true,
        method: "agente-traceroute",
        latencyMs: salto.rttMs ?? undefined,
        detail: `Salto ${salto.hop} del traceroute de diagnóstico`,
      }),
    });
    if (id !== prev) {
      upsertLink(links, {
        id: `${prev}-${id}`,
        from: prev,
        to: id,
        latencyMs: salto.rttMs ?? null,
        status: latencyStatus(salto.rttMs ?? null, true),
        method: "agente-traceroute",
      });
    }
    prev = id;
  });

  const destinos = new Map<string, { ip?: string; cdn?: DiagnosticoConexion["sondas"][number]["cdn"]; latencyMs?: number; reachable?: boolean; detail?: string }>();
  for (const item of report.dns) {
    destinos.set(item.dominio, { ip: item.a[0], detail: item.error });
  }
  for (const sonda of report.sondas) {
    destinos.set(sonda.dominio, {
      ip: sonda.resolvedIp || destinos.get(sonda.dominio)?.ip,
      cdn: sonda.cdn,
      latencyMs: sonda.latencyMs,
      reachable: sonda.visibleDesdeEquipo,
      detail: sonda.detalle,
    });
  }

  [...destinos.entries()].forEach(([dominio, info], index) => {
    const id = `dest-${dominio}`;
    upsertNodeById(nodes, {
      id,
      kind: kindForHost(info.ip, dominio),
      label: dominio,
      ip: info.ip,
      hostname: dominio,
      hop: Math.max(4, (hops.filter((salto) => salto.ip).at(-1)?.hop ?? 3) + 1),
      x: 860,
      y: 100 + index * 100,
      origen: "vivo",
      cdn: info.cdn,
      asn: report.sondas.find((sonda) => sonda.dominio === dominio)?.asn,
      isp: report.sondas.find((sonda) => sonda.dominio === dominio)?.org,
      ping: pingFromResult({
        reachable: info.reachable ?? Boolean(info.ip),
        method: info.latencyMs != null ? "backend-http" : "backend-dns",
        latencyMs: info.latencyMs,
        detail: info.detail || `DNS ${dominio} → ${info.ip || "sin A"}`,
      }),
      notes: info.cdn?.detected ? info.cdn.badge || info.cdn.label : undefined,
    });
    upsertLink(links, {
      id: `${prev}-${id}`,
      from: prev === "local" && gateway ? "acceso" : prev,
      to: id,
      latencyMs: info.latencyMs ?? null,
      status: latencyStatus(info.latencyMs ?? null, info.reachable ?? Boolean(info.ip), info.latencyMs == null),
      method: info.latencyMs != null ? "backend-http" : "backend-dns",
    });
  });

  return {
    origin: "vivo",
    title: "Diagnóstico de mi conexión",
    scanMode: "Diagnóstico",
    nodes,
    links,
  };
}

export function applyDominiosToTopology(
  report: EscaneoDominios,
  context?: ClientNetworkContext | null,
): TopologyState {
  const base = emptyLiveTopology(context);
  const nodes = base.nodes.map((node) => ({ ...node }));
  const links = base.links.map((link) => ({ ...link }));
  report.subdominios.forEach((item, index) => {
    const id = `dom-${item.nombre}`;
    upsertNodeById(nodes, {
      id,
      kind: kindForHost(item.a[0], item.nombre),
      label: item.nombre,
      ip: item.a[0],
      hostname: item.nombre,
      hop: item.fuente === "apex" ? 3 : 4,
      x: 860,
      y: 80 + index * 86,
      origen: "vivo",
      cdn: item.cdn,
      cnames: item.cname,
      servicios: [
        item.httpStatus ? `HTTP ${item.httpStatus}` : null,
        item.cdn?.detected ? item.cdn.provider : null,
        item.cname.length ? "CNAME" : null,
        ...(item.puertos ?? []).filter((port) => port.open).map((port) => port.service || `TCP ${port.port}`),
      ].filter((value): value is string => Boolean(value)),
      ports: item.puertos?.map((port) => ({ port: port.port, open: port.open, service: port.service, protocol: "tcp" as const })),
      ping: pingFromResult({
        reachable: item.visibleDesdeEquipo,
        method: item.latencyMs != null ? "backend-http" : "backend-dns",
        latencyMs: item.latencyMs,
        detail: item.detalle,
      }),
      notes: item.cdn?.badge || item.detalle,
    });
    upsertLink(links, {
      id: `nube-${id}`,
      from: "nube",
      to: id,
      latencyMs: item.latencyMs ?? null,
      status: latencyStatus(item.latencyMs ?? null, item.visibleDesdeEquipo, item.latencyMs == null),
      method: item.latencyMs != null ? "backend-http" : "backend-dns",
    });
  });
  (report.servidores ?? []).forEach((servidor, index) => {
    const id = `${servidor.rol}-${servidor.nombre}`;
    upsertNodeById(nodes, {
      id,
      kind: servidor.rol === "ns" ? "dns" : "servidor",
      label: servidor.rol === "ns" ? `NS ${servidor.nombre}` : servidor.rol === "mx" ? `MX ${servidor.nombre}` : servidor.nombre,
      ip: servidor.a[0],
      hostname: servidor.nombre,
      hop: 4,
      x: 860,
      y: 80 + (report.subdominios.length + index) * 86,
      origen: "vivo",
      cdn: servidor.cdn,
      servicios: [
        servidor.rol === "ns" ? "DNS" : null,
        servidor.rol === "mx" ? "SMTP" : null,
        servidor.rol === "cname" ? "CNAME" : null,
        servidor.cdn?.detected ? servidor.cdn.provider : null,
      ].filter((value): value is string => Boolean(value)),
      notes: `Servidor ${servidor.rol.toUpperCase()} hallado en el escaneo de ${report.apex}.`,
    });
    upsertLink(links, {
      id: `nube-${id}`,
      from: "nube",
      to: id,
      latencyMs: null,
      status: servidor.a.length ? "ok" : "desconocido",
      method: "backend-dns",
    });
  });
  return {
    origin: "vivo",
    title: `Dominios · ${report.apex}`,
    scanMode: "Dominios",
    nodes,
    links,
  };
}

const ESTRUCTURA = new Set(["local", "acceso", "nube"]);

function esNodoServicio(node: DeviceNode): boolean {
  if (ESTRUCTURA.has(node.id) || node.id.startsWith("svc-") || node.id.startsWith("hop-")) return false;
  return Boolean(
    node.hostname ||
      node.kind === "servidor" ||
      node.kind === "dns" ||
      node.id.startsWith("dom-") ||
      node.id.startsWith("dest-") ||
      node.ports?.some((port) => port.open) ||
      node.cdn?.detected,
  );
}

function serviciosDe(node: DeviceNode): string[] {
  const found = new Set(node.servicios ?? []);
  if (node.kind === "dns") found.add("DNS");
  if (node.cdn?.detected && node.cdn.provider) found.add(`CDN ${node.cdn.provider}`);
  for (const port of node.ports ?? []) {
    if (!port.open) continue;
    found.add(port.service || `TCP ${port.port}`);
  }
  if (node.ping?.method === "backend-http" || node.ping?.method === "http-navegador") found.add("HTTP");
  return [...found];
}

export function enriquecerRelacionesServicio(topology: TopologyState): TopologyState {
  const nodes = topology.nodes.filter((node) => !node.id.startsWith("svc-")).map((node) => ({
    ...node,
    servicios: serviciosDe(node),
  }));
  const links = topology.links.filter((link) => link.kind !== "servicio").map((link) => ({ ...link, kind: link.kind ?? "red" }));
  const servicios = nodes.filter(esNodoServicio);

  const addLink = (from: string, to: string, relacion: string) => {
    if (from === to) return;
    if (links.some((link) => link.kind === "servicio" && ((link.from === from && link.to === to) || (link.from === to && link.to === from)))) {
      return;
    }
    links.push({
      id: `svc-${relacion}-${from}-${to}`,
      from,
      to,
      status: "parcial",
      kind: "servicio",
      relacion,
      label: relacion,
    });
  };

  const dominiosScan = servicios.filter((node) => node.id.startsWith("dom-"));
  const dominios = dominiosScan.length
    ? dominiosScan
    : servicios.filter((node) => Boolean(node.hostname?.includes(".")) && node.kind !== "dns");
  const apex = [...dominios].sort((a, b) => (a.hostname || a.label).length - (b.hostname || b.label).length)[0];
  const apexes = dominios.filter((node) => {
    const name = (node.hostname || node.label).toLowerCase();
    return dominioApex(name) === name;
  });
  const principal =
    apexes.find((node) => (node.hostname || node.label).toLowerCase() === (apex?.hostname || apex?.label || "").toLowerCase()) ||
    apexes[0] ||
    apex;
  for (const node of dominios) {
    const name = (node.hostname || node.label).toLowerCase();
    const root = dominioApex(name);
    const apexNode = root ? dominios.find((item) => (item.hostname || item.label).toLowerCase() === root) : undefined;
    if (apexNode && node.id !== apexNode.id && name.endsWith(`.${root}`)) addLink(apexNode.id, node.id, "subdominio");
  }
  if (principal) {
    for (const node of apexes) {
      if (node.id !== principal.id) addLink(principal.id, node.id, "asociado");
    }
  }

  for (const node of servicios) {
    for (const cname of node.cnames ?? []) {
      const target = nodes.find(
        (item) => item.id !== node.id && ((item.hostname || item.label).toLowerCase() === cname.toLowerCase() || item.hostname === cname),
      );
      if (target) addLink(node.id, target.id, "CNAME");
    }
  }

  const porIp = new Map<string, DeviceNode[]>();
  for (const node of servicios) {
    if (!node.ip) continue;
    const list = porIp.get(node.ip) ?? [];
    list.push(node);
    porIp.set(node.ip, list);
  }
  for (const [ip, group] of porIp) {
    if (group.length < 2) continue;
    const hubId = `svc-ip-${ip}`;
    nodes.push({
      id: hubId,
      kind: "servidor",
      label: `IP compartida`,
      ip,
      hostname: ip,
      hop: 5,
      x: 980,
      y: 80,
      origen: topology.origin === "demo" ? "demo" : "vivo",
      servicios: ["misma IP"],
      notes: `${group.length} servicios publican ${ip}.`,
    });
    for (const node of group) addLink(hubId, node.id, "misma IP");
  }

  const porCdn = new Map<string, DeviceNode[]>();
  for (const node of servicios) {
    const provider = node.cdn?.detected ? node.cdn.provider : null;
    if (!provider) continue;
    const list = porCdn.get(provider) ?? [];
    list.push(node);
    porCdn.set(provider, list);
  }
  for (const [provider, group] of porCdn) {
    const hubId = `svc-cdn-${provider.replace(/\s+/g, "-").toLowerCase()}`;
    nodes.push({
      id: hubId,
      kind: "nube",
      label: `CDN ${provider}`,
      hostname: provider,
      hop: 5,
      x: 980,
      y: 220,
      origen: topology.origin === "demo" ? "demo" : "vivo",
      servicios: ["CDN"],
      cdn: group[0]?.cdn,
      notes: `${group.length} servicio(s) detrás de ${provider}.`,
    });
    for (const node of group) addLink(hubId, node.id, "CDN");
  }

  const dnsNodes = nodes.filter((node) => node.kind === "dns" && !node.id.startsWith("svc-"));
  if (principal) {
    for (const dns of dnsNodes) {
      const host = (dns.hostname || "").toLowerCase();
      const dueno = apexes.find((node) => host.endsWith(`.${(node.hostname || node.label).toLowerCase()}`)) || principal;
      addLink(dns.id, dueno.id, "DNS");
    }
    for (const mx of nodes.filter((node) => node.id.startsWith("mx-"))) {
      const host = (mx.hostname || "").toLowerCase();
      const dueno = apexes.find((node) => host === (node.hostname || node.label).toLowerCase() || host.endsWith(`.${(node.hostname || node.label).toLowerCase()}`)) || principal;
      addLink(dueno.id, mx.id, "MX");
    }
  } else {
    for (const dns of dnsNodes) {
      for (const node of servicios.filter((item) => item.kind === "servidor").slice(0, 4)) {
        addLink(dns.id, node.id, "DNS");
      }
    }
  }

  const gateway =
    nodes.find((node) => node.id === "acceso") ||
    nodes.find((node) => node.kind === "ont" || node.kind === "router");
  if (gateway) {
    for (const node of nodes.filter((item) => item.ports?.some((port) => port.open && (port.port === 80 || port.port === 443)))) {
      if (node.id !== gateway.id) addLink(gateway.id, node.id, "HTTP local");
    }
  }

  return { ...topology, nodes, links };
}

export function averageLatency(topology: TopologyState): number | null {
  const values = topology.nodes
    .map((n) => n.ping?.avgMs)
    .filter((n): n is number => typeof n === "number");
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function activePingHosts(topology: TopologyState): number {
  return topology.nodes.filter((n) => n.ping?.reachable === true).length;
}
