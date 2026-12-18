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
