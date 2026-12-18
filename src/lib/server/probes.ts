import { execFile } from "node:child_process";
import dns from "node:dns/promises";
import net from "node:net";
import { promisify } from "node:util";
import { detectCdn } from "../cdn";
import type { PortInfo, ProbeResult } from "../types";
import { resolvePublicTarget } from "./safe-target";

const execFileAsync = promisify(execFile);

function tcpConnect(ip: string, port: number, timeoutMs: number): Promise<{ open: boolean; latencyMs?: number; error?: string }> {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let settled = false;
    const finish = (result: { open: boolean; latencyMs?: number; error?: string }) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish({ open: true, latencyMs: Date.now() - start }));
    socket.once("timeout", () => finish({ open: false, error: "timeout" }));
    socket.once("error", (err) => finish({ open: false, error: err.message }));
    socket.connect(port, ip);
  });
}

async function icmpPing(ip: string): Promise<{ available: boolean; reachable: boolean; latencyMs?: number; detail: string }> {
  const isWin = process.platform === "win32";
  const args = isWin ? ["-n", "1", "-w", "2000", ip] : ["-c", "1", "-W", "2", ip];
  try {
    const { stdout, stderr } = await execFileAsync("ping", args, { timeout: 4000 });
    const text = `${stdout}\n${stderr}`;
    const timeMatch = text.match(/time[=<]\s*([\d.]+)\s*ms/i) || text.match(/tiempo[=<]\s*([\d.]+)\s*ms/i);
    const received = /1 received|1 packets received|bytes from|respuesta desde|reply from/i.test(text);
    if (received && timeMatch) {
      return {
        available: true,
        reachable: true,
        latencyMs: Number(timeMatch[1]),
        detail: `ICMP del backend: ${timeMatch[1]} ms`,
      };
    }
    return {
      available: true,
      reachable: false,
      detail: "ICMP del backend: sin respuesta. El destino puede filtrar ping.",
    };
  } catch (error) {
    const extra = error as { stdout?: string; stderr?: string; message?: string };
    const text = `${extra.stdout ?? ""}\n${extra.stderr ?? ""}\n${extra.message ?? ""}`;
    if (/ENOENT|not found/i.test(text)) {
      return { available: false, reachable: false, detail: "ICMP no está disponible en este servidor." };
    }
    if (/100% packet loss|0 received|0 packets received|perdidos = [1-9]/i.test(text)) {
      return {
        available: true,
        reachable: false,
        detail: "ICMP del backend: sin respuesta. El servidor o el destino filtran ping.",
      };
    }
    return {
      available: true,
      reachable: false,
      detail: "ICMP del backend no se pudo completar (a menudo ICMP está bloqueado). El resultado usa TCP/HTTP.",
    };
  }
}

function headersToRecord(headers: Headers): Record<string, string> {
  const record: Record<string, string> = {};
  headers.forEach((value, key) => {
    record[key.toLowerCase()] = value;
  });
  return record;
}

async function cnameChain(hostname: string): Promise<string[]> {
  const chain: string[] = [];
  let current = hostname;
  for (let hop = 0; hop < 8; hop += 1) {
    try {
      const next = await dns.resolveCname(current);
      if (!next.length) break;
      current = next[0].replace(/\.$/, "");
      chain.push(current);
    } catch {
      break;
    }
  }
  return chain;
}

async function httpProbe(
  hostname: string,
  ip: string,
): Promise<{ ok: boolean; latencyMs?: number; statusCode?: number; detail: string; headers: Record<string, string> }> {
  const urls = [`https://${hostname}/`, `http://${hostname}/`];
  for (const url of urls) {
    const start = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(url, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { "User-Agent": "MapaRedPacketTracer/1.0 (sonda de alcance)" },
      });
      clearTimeout(timer);
      return {
        ok: true,
        latencyMs: Date.now() - start,
        statusCode: response.status,
        headers: headersToRecord(response.headers),
        detail: `HTTP del backend ${url} → ${response.status} en ${Date.now() - start} ms (IP ${ip})`,
      };
    } catch (error) {
      clearTimeout(timer);
      const message = error instanceof Error ? error.message : "error";
      if (url.startsWith("https://")) {
        continue;
      }
      return { ok: false, detail: `HTTP del backend sin respuesta: ${message}`, headers: {} };
    }
  }
  return { ok: false, detail: "HTTP/HTTPS del backend sin respuesta.", headers: {} };
}

export async function probePublicTarget(raw: string, ports = [443, 80, 53]): Promise<ProbeResult> {
  const resolved = await resolvePublicTarget(raw);
  const ip = resolved.publicAddresses[0];
  const dnsInfo: ProbeResult["dns"] = {};
  try {
    dnsInfo.a = await dns.resolve4(resolved.hostname).catch(() => resolved.publicAddresses);
  } catch {
    dnsInfo.a = resolved.publicAddresses;
  }
  try {
    dnsInfo.aaaa = await dns.resolve6(resolved.hostname);
  } catch {
    dnsInfo.aaaa = [];
  }

  const portResults: PortInfo[] = [];
  for (const port of ports.slice(0, 8)) {
    const result = await tcpConnect(ip, port, 2500);
    portResults.push({
      port,
      protocol: "tcp",
      open: result.open,
      latencyMs: result.latencyMs,
      service: port === 80 ? "http" : port === 443 ? "https" : port === 53 ? "dns" : undefined,
    });
  }

  const [icmp, http, cnames, ipContext] = await Promise.all([
    icmpPing(ip),
    httpProbe(resolved.hostname, ip),
    cnameChain(resolved.hostname),
    lookupIpContext(ip).catch(() => null),
  ]);
  dnsInfo.cname = cnames;
  const cdn = detectCdn({
    headers: http.headers,
    cnames,
    asn: ipContext && "asn" in ipContext ? ipContext.asn : undefined,
    org: ipContext && "org" in ipContext ? ipContext.org : ipContext && "isp" in ipContext ? ipContext.isp : undefined,
  });
  const openPorts = portResults.filter((p) => p.open);
  const tcpLatency = openPorts.find((p) => p.latencyMs !== undefined)?.latencyMs;
  const reachable = Boolean(icmp.reachable || http.ok || openPorts.length);
  const latencyMs = icmp.latencyMs ?? http.latencyMs ?? tcpLatency;
  const method = icmp.reachable ? "backend-icmp" : http.ok ? "backend-http" : openPorts.length ? "backend-tcp" : "backend-dns";

  const detailParts = [
    `Destino público ${resolved.hostname} → ${ip}.`,
    icmp.detail,
    http.detail,
    openPorts.length
      ? `TCP abierto: ${openPorts.map((p) => p.port).join(", ")}.`
      : "Ningún puerto TCP sondeado respondió.",
  ];

  return {
    target: raw,
    hostname: resolved.hostname,
    resolvedIp: ip,
    method,
    reachable,
    latencyMs,
    avgMs: latencyMs,
    minMs: latencyMs,
    maxMs: latencyMs,
    lossPct: reachable ? 0 : 100,
    statusCode: http.statusCode,
    ports: portResults,
    dns: dnsInfo,
    icmpAvailable: icmp.available,
    cdn,
    asn: ipContext && "asn" in ipContext ? ipContext.asn : undefined,
    org: ipContext && "org" in ipContext ? ipContext.org : undefined,
    detail: detailParts.join(" "),
  };
}

export async function lookupIpContext(ip?: string) {
  const endpoints = [
    ip ? `https://ipwho.is/${encodeURIComponent(ip)}` : "https://ipwho.is/",
    ip ? `https://ipinfo.io/${encodeURIComponent(ip)}/json` : "https://ipinfo.io/json",
  ];

  for (const url of endpoints) {
    try {
      const response = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "MapaRedPacketTracer/1.0" },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) continue;
      const data = (await response.json()) as Record<string, unknown>;
      if (url.includes("ipwho.is")) {
        if (data.success === false) continue;
        const connection = (data.connection ?? {}) as Record<string, unknown>;
        return {
          publicIp: String(data.ip ?? ip ?? ""),
          isp: connection.isp ? String(connection.isp) : undefined,
          org: connection.org ? String(connection.org) : undefined,
          asn: connection.asn ? `AS${connection.asn}` : undefined,
          city: data.city ? String(data.city) : undefined,
          region: data.region ? String(data.region) : undefined,
          country: data.country ? String(data.country) : undefined,
          source: "ipwho.is",
        };
      }
      const org = data.org ? String(data.org) : undefined;
      const asnMatch = org?.match(/AS\d+/);
      return {
        publicIp: String(data.ip ?? ip ?? ""),
        isp: org,
        org,
        asn: asnMatch?.[0],
        city: data.city ? String(data.city) : undefined,
        region: data.region ? String(data.region) : undefined,
        country: data.country ? String(data.country) : undefined,
        source: "ipinfo.io",
      };
    } catch {
      continue;
    }
  }

  try {
    const trace = await fetch("https://www.cloudflare.com/cdn-cgi/trace", { signal: AbortSignal.timeout(4000) });
    const text = await trace.text();
    const found = text.match(/^ip=(.+)$/m)?.[1];
    const loc = text.match(/^loc=(.+)$/m)?.[1];
    if (found) {
      return {
        publicIp: ip || found,
        country: loc,
        source: "cloudflare-trace",
        lookupError: "Solo se obtuvo la IP pública; el ASN no estuvo disponible.",
      };
    }
  } catch {
    /* ignore */
  }

  return {
    publicIp: ip,
    source: "ninguna",
    lookupError: "No se pudo consultar un servicio público de IP/ASN.",
  };
}
