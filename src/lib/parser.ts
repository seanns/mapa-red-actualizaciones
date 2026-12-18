import { isIpv4 } from "./ip";
import type { AgentHost, ParsedImport } from "./types";


const IP_FIND = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;

function uniqueHosts(hosts: AgentHost[]): AgentHost[] {
  const map = new Map<string, AgentHost>();
  for (const host of hosts) {
    const prev = map.get(host.ip);
    if (!prev) {
      map.set(host.ip, { ...host, puertos: host.puertos ? [...host.puertos] : undefined });
      continue;
    }
    map.set(host.ip, {
      ...prev,
      ...host,
      vivo: prev.vivo || host.vivo,
      rttMs: host.rttMs ?? prev.rttMs,
      mac: host.mac ?? prev.mac,
      hostname: host.hostname ?? prev.hostname,
      puertos: Array.from(new Set([...(prev.puertos ?? []), ...(host.puertos ?? [])])),
      metodo: host.metodo ?? prev.metodo,
      cdn: host.cdn?.detected ? host.cdn : prev.cdn ?? host.cdn,
    });
  }
  return [...map.values()];
}

function parseMs(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const n = Number(value.replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

function detectKind(text: string): ParsedImport["kind"] {
  const t = text.toLowerCase();
  const flags = {
    json: /^\s*[\[{]/.test(text.trim()),
    ping:
      /\bping\b/.test(t) ||
      /packets transmitted|paquetes: enviados|packet loss|porcentaje de perdidos|reply from|respuesta desde|bytes from/.test(
        t,
      ),
    traceroute: /traceroute|tracert|trazando la ruta|hops max|saltos máximos/.test(t),
    arp: /arp -a|interface:|dirección de internet|internet address|\? \(.*\) at |lladdr|neigh/.test(t),
    ip: /inet |adaptador|ipv4|dirección ip|ip address|wlan0|eth0/.test(t) && /ip addr|ifconfig|ipconfig|inet /.test(t),
    nmap: /nmap scan report|informe del análisis nmap|host is up|el host está/.test(t),
  };
  const hits = Object.entries(flags)
    .filter(([, v]) => v)
    .map(([k]) => k);
  if (hits.length > 1) return "mixto";
  if (hits.length === 1) return hits[0] as ParsedImport["kind"];
  if (IP_FIND.test(text)) return "desconocido";
  return "desconocido";
}

function parsePing(text: string, hosts: AgentHost[], notes: string[]) {
  const targetMatch =
    text.match(/PING\s+([^\s(]+)\s+\(([^)]+)\)/i) ||
    text.match(/Pinging\s+([^\s\[]+)\s*(?:\[([^\]]+)\])?/i) ||
    text.match(/Haciendo ping a\s+([^\s\[]+)\s*(?:\[([^\]]+)\])?/i);
  const times: number[] = [];
  const timeRe =
    /(?:time|tiempo)[=<]\s*([\d.,]+)\s*ms|tiempo[= ]\s*([\d.,]+)\s*ms/gi;
  let m: RegExpExecArray | null;
  while ((m = timeRe.exec(text))) {
    const ms = parseMs(m[1] || m[2]);
    if (ms !== undefined) times.push(ms);
  }
  const linuxStats = text.match(
    /(\d+)\s+packets transmitted,\s+(\d+)\s+(?:packets )?received.*?([\d.,]+)% packet loss/i,
  );
  const winStats = text.match(
    /(?:Sent|enviados)\s*=\s*(\d+).*(?:Received|recibidos)\s*=\s*(\d+).*(?:Lost|perdidos)\s*=\s*(\d+)/i,
  );
  const rtt = text.match(
    /(?:rtt|round-trip).*?=\s*([\d.,]+)\/([\d.,]+)\/([\d.,]+)/i,
  );
  const winRtt = text.match(
    /(?:Minimum|Mínimo)\s*=\s*(\d+)\s*ms.*(?:Maximum|Máximo)\s*=\s*(\d+)\s*ms.*(?:Average|Media|Promedio)\s*=\s*(\d+)\s*ms/i,
  );

  let lossPct: number | undefined;
  if (linuxStats) {
    lossPct = parseMs(linuxStats[3]);
  } else if (winStats) {
    const sent = Number(winStats[1]);
    const recv = Number(winStats[2]);
    if (sent > 0) lossPct = ((sent - recv) / sent) * 100;
  }

  const ip =
    (targetMatch && isIpv4(targetMatch[2] || "") && targetMatch[2]) ||
    (targetMatch && isIpv4(targetMatch[1]) && targetMatch[1]) ||
    (text.match(IP_FIND) || [])[0];
  const hostname =
    targetMatch && !isIpv4(targetMatch[1]) ? targetMatch[1] : undefined;

  if (!ip && !hostname) {
    notes.push("No se encontró un destino de ping reconocible.");
    return;
  }

  const avg =
    parseMs(rtt?.[2]) ??
    parseMs(winRtt?.[3]) ??
    (times.length ? times.reduce((a, b) => a + b, 0) / times.length : undefined);
  const reachable = (lossPct !== undefined ? lossPct < 100 : times.length > 0) && avg !== undefined;
  hosts.push({
    ip: ip || hostname || "desconocido",
    vivo: Boolean(reachable),
    rttMs: avg ?? null,
    hostname,
    metodo: "ping-importado",
  });
  notes.push(
    reachable
      ? `Ping importado hacia ${ip || hostname}: media ${avg?.toFixed(1)} ms, pérdida ${lossPct ?? 0}%.`
      : `Ping importado hacia ${ip || hostname}: sin respuestas.`,
  );
}

function parseTraceroute(text: string, hops: ParsedImport["hops"], hosts: AgentHost[], notes: string[]) {
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const unix = line.match(/^\s*(\d+)\s+(.*)$/);
    if (!unix) continue;
    const hop = Number(unix[1]);
    const rest = unix[2];
    if (/\*\s+\*\s+\*/.test(rest) || /timed out|agotado|tiempo de espera/i.test(rest)) {
      hops.push({ hop, timeout: true, rttMs: null });
      continue;
    }
    const ip = (rest.match(IP_FIND) || [])[0];
    const hostName = rest.match(/([a-zA-Z0-9._-]+)\s+\(/)?.[1];
    const times = [...rest.matchAll(/([\d.,]+)\s*ms/gi)].map((x) => parseMs(x[1])).filter((n): n is number => n !== undefined);
    const winTimes = [...rest.matchAll(/(?:<\s*)?(\d+)\s*ms/gi)].map((x) => Number(x[1]));
    const samples = times.length ? times : winTimes;
    const rttMs = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : undefined;
    if (!ip && !hostName) continue;
    hops.push({ hop, ip, hostname: hostName, rttMs: rttMs ?? null });
    if (ip) {
      hosts.push({
        ip,
        vivo: true,
        rttMs: rttMs ?? null,
        hostname: hostName,
        metodo: "traceroute-importado",
      });
    }
  }
  if (hops.length) notes.push(`Traceroute importado: ${hops.length} saltos.`);
}

function parseArp(text: string, hosts: AgentHost[], localIps: string[], notes: string[]) {
  const iface = text.match(/Interface:\s+(\d+\.\d+\.\d+\.\d+)/i) || text.match(/Interfaz:\s+(\d+\.\d+\.\d+\.\d+)/i);
  if (iface) localIps.push(iface[1]);

  const winRe =
    /(\d+\.\d+\.\d+\.\d+)\s+([0-9a-f]{2}(?:[:-][0-9a-f]{2}){5})\s+(dynamic|static|dinámico|estático)/gi;
  let m: RegExpExecArray | null;
  while ((m = winRe.exec(text))) {
    hosts.push({ ip: m[1], vivo: true, mac: m[2].replace(/-/g, ":").toLowerCase(), metodo: "arp-importado" });
  }

  const linuxRe = /\((\d+\.\d+\.\d+\.\d+)\)\s+at\s+([0-9a-f:]{11,17}|<incomplete>)/gi;
  while ((m = linuxRe.exec(text))) {
    const incomplete = m[2].includes("incomplete");
    hosts.push({
      ip: m[1],
      vivo: !incomplete,
      mac: incomplete ? undefined : m[2].toLowerCase(),
      metodo: "arp-importado",
    });
  }

  const neighRe = /(\d+\.\d+\.\d+\.\d+)\s+dev\s+\S+\s+lladdr\s+([0-9a-f:]{11,17})\s+(\S+)/gi;
  while ((m = neighRe.exec(text))) {
    hosts.push({
      ip: m[1],
      vivo: !/FAILED|INCOMPLETE/i.test(m[3]),
      mac: m[2].toLowerCase(),
      metodo: "arp-importado",
    });
  }

  if (hosts.some((h) => h.metodo === "arp-importado")) {
    notes.push(`ARP importado: ${hosts.filter((h) => h.metodo === "arp-importado").length} entradas.`);
  }
}

function parseIpConfig(text: string, localIps: string[], gateway: { value?: string }, notes: string[]) {
  const inetRe = /inet\s+(\d+\.\d+\.\d+\.\d+)/gi;
  let m: RegExpExecArray | null;
  while ((m = inetRe.exec(text))) {
    if (!m[1].startsWith("127.")) localIps.push(m[1]);
  }
  const winIp =
    /(?:IPv4 Address|Dirección IPv4|IP Address)[.\s]*:\s*(\d+\.\d+\.\d+\.\d+)/gi;
  while ((m = winIp.exec(text))) {
    if (!m[1].startsWith("127.")) localIps.push(m[1]);
  }
  const gw =
    text.match(/default via\s+(\d+\.\d+\.\d+\.\d+)/i) ||
    text.match(/(?:Default Gateway|Puerta de enlace predeterminada)[.\s]*:\s*(\d+\.\d+\.\d+\.\d+)/i);
  if (gw) gateway.value = gw[1];
  if (localIps.length) notes.push(`Interfaces locales detectadas: ${[...new Set(localIps)].join(", ")}.`);
}

function parseNmap(text: string, hosts: AgentHost[], notes: string[]) {
  const blocks = text.split(/Nmap scan report for |Informe del análisis Nmap de /i).slice(1);
  for (const block of blocks) {
    const header = block.split(/\r?\n/, 1)[0] || "";
    const ip = (header.match(IP_FIND) || [])[0];
    const hostname = header.replace(/\(.+\)/, "").trim();
    if (!ip && !isIpv4(hostname)) continue;
    const up = /Host is up|El host está encendido|host is up/i.test(block);
    const latency = block.match(/\(([\d.]+)\s*s latency\)/i) || block.match(/\(([\d.]+)\s*s de latencia\)/i);
    const ports: number[] = [];
    const portRe = /^(\d+)\/(tcp|udp)\s+open/gim;
    let m: RegExpExecArray | null;
    while ((m = portRe.exec(block))) ports.push(Number(m[1]));
    hosts.push({
      ip: ip || hostname,
      vivo: up || ports.length > 0,
      rttMs: latency ? Number(latency[1]) * 1000 : null,
      hostname: hostname && !isIpv4(hostname) ? hostname : undefined,
      puertos: ports,
      metodo: "nmap-importado",
    });
  }
  if (hosts.some((h) => h.metodo === "nmap-importado")) {
    notes.push(`Nmap importado: ${hosts.filter((h) => h.metodo === "nmap-importado").length} hosts.`);
  }
}

function parseJson(text: string, hosts: AgentHost[], hops: ParsedImport["hops"], localIps: string[], notes: string[]) {
  try {
    const data = JSON.parse(text) as Record<string, unknown>;
    const maybeHosts = (data.hosts || data.Hosts || data.resultados) as AgentHost[] | undefined;
    if (Array.isArray(maybeHosts)) {
      for (const h of maybeHosts) {
        if (h && typeof h.ip === "string") hosts.push(h);
      }
    }
    const topology = data.topologia as { nodes?: Array<Record<string, unknown>> } | undefined;
    if (topology && Array.isArray(topology.nodes)) {
      for (const node of topology.nodes) {
        const ip = typeof node.ip === "string" ? node.ip : undefined;
        const hostname = typeof node.hostname === "string" ? node.hostname : undefined;
        if (!ip && !hostname) continue;
        const ping = node.ping as { reachable?: boolean; avgMs?: number } | undefined;
        const ports = Array.isArray(node.ports)
          ? node.ports.flatMap((port) => {
              const item = port as { port?: number; open?: boolean };
              return item.open && typeof item.port === "number" ? [item.port] : [];
            })
          : undefined;
        hosts.push({
          ip: ip || hostname || "",
          vivo: ping?.reachable !== false,
          rttMs: ping?.avgMs ?? null,
          hostname,
          mac: typeof node.mac === "string" ? node.mac : undefined,
          puertos: ports,
          metodo: "json-topologia",
          cdn: node.cdn as AgentHost["cdn"],
        });
      }
    }
    if (Array.isArray(data.ipsLocales)) {
      for (const ip of data.ipsLocales as unknown[]) {
        if (typeof ip === "string") localIps.push(ip);
      }
    }
    if (Array.isArray(data.hops) || Array.isArray(data.saltos)) {
      const list = (data.hops || data.saltos) as ParsedImport["hops"];
      hops.push(...list);
    }
    notes.push("JSON del agente o exportación reconocido.");
    return true;
  } catch {
    notes.push("El texto parece JSON pero no se pudo interpretar.");
    return false;
  }
}

export function parseNetworkOutput(raw: string): ParsedImport {
  const text = raw.replace(/\u0000/g, "").trim();
  const notes: string[] = [];
  const hosts: AgentHost[] = [];
  const hops: ParsedImport["hops"] = [];
  const localIps: string[] = [];
  const gateway: { value?: string } = {};

  if (!text) {
    return {
      kind: "desconocido",
      hosts: [],
      hops: [],
      localIps: [],
      notes: ["No hay texto para interpretar."],
      rawSummary: "Vacío",
    };
  }

  const kind = detectKind(text);
  if (kind === "json" || text.startsWith("{") || text.startsWith("[")) {
    parseJson(text, hosts, hops, localIps, notes);
  }

  const lower = text.toLowerCase();
  if (kind === "ping" || kind === "mixto" || /ping|packet loss|respuesta desde|reply from/.test(lower)) {
    parsePing(text, hosts, notes);
  }
  if (kind === "traceroute" || kind === "mixto" || /traceroute|tracert|trazando/.test(lower)) {
    parseTraceroute(text, hops, hosts, notes);
  }
  if (kind === "arp" || kind === "mixto" || /arp|lladdr|dirección física|physical address/.test(lower)) {
    parseArp(text, hosts, localIps, notes);
  }
  if (kind === "ip" || kind === "mixto" || /ip addr|ifconfig|ipconfig|inet /.test(lower)) {
    parseIpConfig(text, localIps, gateway, notes);
  }
  if (kind === "nmap" || kind === "mixto" || /nmap/.test(lower)) {
    parseNmap(text, hosts, notes);
  }

  if (!hosts.length && !hops.length && !localIps.length) {
    const ips = [...new Set(text.match(IP_FIND) || [])];
    for (const ip of ips) {
      hosts.push({ ip, vivo: true, metodo: "ip-suelta" });
    }
    if (ips.length) notes.push(`Se extrajeron ${ips.length} direcciones IP sueltas. No se inventó latencia.`);
    else notes.push("No se reconoció un formato de ping, traceroute, ARP, ip/ifconfig, nmap o JSON.");
  }

  const unique = uniqueHosts(hosts).filter((h) => isIpv4(h.ip) || Boolean(h.hostname));
  return {
    kind,
    hosts: unique,
    hops,
    localIps: [...new Set(localIps)],
    gateway: gateway.value,
    notes,
    rawSummary: `${unique.length} hosts, ${hops.length} saltos, ${new Set(localIps).size} IP locales`,
  };
}
