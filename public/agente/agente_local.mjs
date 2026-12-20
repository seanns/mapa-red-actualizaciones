#!/usr/bin/env node
/**
 * Agente local Mapa de Red — Node.js (sin dependencias).
 * Linux, macOS, Windows. En Android use preferentemente agente_local.py en Termux.
 *
 *   node agente_local.mjs
 *   node agente_local.mjs --json 192.168.0.0/24
 */
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import dns from "node:dns/promises";

const execFileAsync = promisify(execFile);
const IS_WIN = process.platform === "win32";
const PORT = Number(process.argv.includes("--puerto") ? process.argv[process.argv.indexOf("--puerto") + 1] : 8765);
const MAX_BODY = 8192;
const HOST_RE = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/i;
const ORIGEN_LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;

function ipv4Valida(value) {
  const parts = String(value).split(".");
  return parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255);
}

function hostValido(host) {
  if (typeof host !== "string") return false;
  const value = host.trim();
  if (!value || value.startsWith("-") || value.length > 253 || /^\d+$/.test(value)) return false;
  if (ipv4Valida(value)) return true;
  return HOST_RE.test(value);
}

function ipEnRedLocal(ip) {
  if (!ipv4Valida(ip)) return false;
  const [a, b] = ip.split(".").map(Number);
  if (a === 10 || a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function cidrLocal(cidr) {
  const [base, prefixRaw] = String(cidr || "").split("/");
  const prefix = Number(prefixRaw ?? 32);
  if (!ipv4Valida(base) || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const hosts = [];
  try {
    hosts.push(...expandCidr(cidr, 256));
  } catch {
    return false;
  }
  return hosts.length > 0 && hosts.every((ip) => ipEnRedLocal(ip));
}

function puertosValidos(ports, fallback) {
  if (ports == null) return [...fallback];
  if (!Array.isArray(ports)) throw new Error("La lista de puertos no es válida.");
  const out = [];
  for (const item of ports) {
    const port = Number(item);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Hay un puerto fuera del rango 1-65535.");
    if (!out.includes(port)) out.push(port);
    if (out.length >= 8) break;
  }
  if (!out.length) throw new Error("Indique al menos un puerto TCP válido.");
  return out;
}

function origenPermitido(origin) {
  if (!origin) return null;
  return ORIGEN_LOCAL.test(origin.trim()) ? origin.trim() : false;
}

function localIps() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const list of Object.values(ifs)) {
    for (const item of list || []) {
      if (item.family === "IPv4" && !item.internal) out.push(item.address);
    }
  }
  return out;
}

async function run(cmd, args, timeout = 8000) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { timeout, windowsHide: true });
    return { code: 0, text: `${stdout}\n${stderr}` };
  } catch (error) {
    return { code: 1, text: `${error.stdout || ""}\n${error.stderr || error.message}` };
  }
}

async function defaultGateway() {
  if (IS_WIN) {
    const { text } = await run("route", ["print", "0.0.0.0"]);
    const line = text.split(/\r?\n/).find((l) => /0\.0\.0\.0\s+0\.0\.0\.0/.test(l));
    const ips = line?.match(/\b\d+\.\d+\.\d+\.\d+\b/g) || [];
    return ips.find((ip) => ip !== "0.0.0.0") || null;
  }
  const { text } = await run("ip", ["route"]);
  return text.match(/default via (\d+\.\d+\.\d+\.\d+)/)?.[1] || null;
}

async function pingHost(host, count = 1) {
  if (!hostValido(host)) throw new Error("Host no válido.");
  count = Math.max(1, Math.min(4, Number(count) || 1));
  const args = IS_WIN ? ["-n", String(count), "-w", "1000", host] : ["-c", String(count), "-W", "1", host];
  const { text, code } = await run("ping", args, Math.max(4000, count * 2000 + 2000));
  const times = [...text.matchAll(/(?:time|tiempo)[=<]\s*([\d.]+)\s*ms/gi)].map((m) => Number(m[1]));
  const received = times.length > 0 || /bytes from|reply from|respuesta desde/i.test(text);
  const avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null;
  return {
    ip: host,
    vivo: received,
    rttMs: avg,
    minMs: times.length ? Math.min(...times) : avg,
    maxMs: times.length ? Math.max(...times) : avg,
    metodo: "icmp",
    detalle: text.trim().slice(-400),
    codigo: code,
  };
}

async function arpTable() {
  const attempts = IS_WIN ? [["arp", ["-a"]]] : [["ip", ["neigh"]], ["arp", ["-a"]]];
  let text = "";
  for (const [cmd, args] of attempts) {
    const result = await run(cmd, args, 5000);
    text += `\n${result.text}`;
  }
  const hosts = [];
  const re = /(\d+\.\d+\.\d+\.\d+).{0,40}?(([0-9a-f]{2}[:-]){5}[0-9a-f]{2})/gi;
  let match;
  while ((match = re.exec(text))) {
    hosts.push({ ip: match[1], mac: match[2].replace(/-/g, ":").toLowerCase(), vivo: true, metodo: "arp" });
  }
  const uniq = new Map(hosts.map((h) => [h.ip, h]));
  return [...uniq.values()];
}

function tcpCheck(host, port, timeout = 600) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const start = Date.now();
    const done = (open) => {
      socket.destroy();
      resolve({ open, latencyMs: open ? Date.now() - start : null });
    };
    socket.setTimeout(timeout);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
    socket.connect(port, host);
  });
}

function expandCidr(cidr, limit = 256) {
  const [base, prefixRaw] = String(cidr || "").split("/");
  const prefix = Number(prefixRaw ?? 32);
  if (!ipv4Valida(base) || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) throw new Error("CIDR inválido");
  const parts = base.split(".").map(Number);
  const ipInt = parts.reduce((acc, oct) => (acc << 8) + oct, 0) >>> 0;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (ipInt & mask) >>> 0;
  const size = 2 ** (32 - prefix);
  const hosts = [];
  const first = prefix >= 31 ? network : network + 1;
  const last = prefix >= 31 ? network + size - 1 : network + size - 2;
  for (let current = first; current <= last; current += 1) {
    hosts.push([(current >>> 24) & 255, (current >>> 16) & 255, (current >>> 8) & 255, current & 255].join("."));
    if (hosts.length > limit) throw new Error(`El rango supera ${limit} hosts`);
  }
  return hosts;
}

async function traceroute(host) {
  if (!hostValido(host)) throw new Error("Host no válido.");
  const cmd = IS_WIN ? "tracert" : "traceroute";
  const args = IS_WIN ? ["-d", "-w", "800", "-h", "20", host] : ["-n", "-w", "1", "-q", "1", "-m", "20", host];
  const { text, code } = await run(cmd, args, 45000);
  const saltos = [];
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(\d+)\s+(.*)$/);
    if (!match) continue;
    const hop = Number(match[1]);
    const rest = match[2];
    const ip = rest.match(/(\d+\.\d+\.\d+\.\d+)/)?.[1];
    const times = [...rest.matchAll(/([\d.]+)\s*ms/gi)].map((m) => Number(m[1]));
    saltos.push({
      hop,
      ip: ip || null,
      rttMs: times.length ? times.reduce((a, b) => a + b, 0) / times.length : null,
      timeout: !ip,
    });
  }
  return { destino: host, saltos, crudo: text.slice(-2000), codigo: code };
}

function fetchHeaders(host) {
  if (!hostValido(host)) return Promise.resolve({});
  const attempt = (protocol, port) =>
    new Promise((resolve) => {
      const lib = protocol === "https" ? https : http;
      const req = lib.request(
        { host, port, path: "/", method: "GET", timeout: 4000, headers: { "User-Agent": "MapaRedAgente/1.0", Host: host } },
        (res) => {
          res.resume();
          const headers = {};
          for (const [key, value] of Object.entries(res.headers)) {
            headers[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value ?? "");
          }
          resolve(headers);
        },
      );
      req.on("timeout", () => req.destroy());
      req.on("error", () => resolve(null));
      req.end();
    });
  return attempt("https", 443).then((headers) => headers || attempt("http", 80)).then((headers) => headers || {});
}

async function cnameChain(host) {
  const chain = [];
  let current = host;
  for (let i = 0; i < 6; i += 1) {
    try {
      const next = await dns.resolveCname(current);
      if (!next[0] || next[0] === current) break;
      current = next[0].replace(/\.$/, "");
      chain.push(current);
    } catch {
      break;
    }
  }
  return chain;
}

function detectCdn(headers, cnames) {
  const h = Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
  const names = (cnames || []).map((item) => item.toLowerCase().replace(/\.$/, ""));
  const evidence = [];
  let provider = null;
  let badge = null;
  let pop = null;
  const hit = (name, short, source, signal, detail, edge) => {
    if (provider) return;
    provider = name;
    badge = `CDN · ${short}`;
    if (edge) pop = edge;
    evidence.push({ source, signal, detail });
  };
  if (h["cf-ray"] || h["cf-cache-status"] || (h.server || "").toLowerCase().includes("cloudflare")) {
    const edge = h["cf-ray"]?.split("-").pop()?.toUpperCase();
    hit("Cloudflare", "Cloudflare", "header", "cf-ray", `Cabecera Cloudflare: ${h["cf-ray"] || h["cf-cache-status"] || h.server}`, edge);
  } else if (names.some((name) => name.endsWith(".cloudflare.net"))) {
    hit("Cloudflare", "Cloudflare", "cname", "cloudflare.net", `CNAME ${names.find((name) => name.endsWith(".cloudflare.net"))}`);
  }
  if (h["x-amz-cf-id"] || h["x-amz-cf-pop"] || /cloudfront/i.test(`${h.via || ""} ${h["x-cache"] || ""} ${h.server || ""}`)) {
    hit("Amazon CloudFront", "CloudFront", "header", "x-amz-cf-id", `Cabecera CloudFront: ${h["x-amz-cf-pop"] || h["x-amz-cf-id"] || h.via || h.server}`, h["x-amz-cf-pop"]?.slice(0, 3).toUpperCase());
  } else if (names.some((name) => name.endsWith(".cloudfront.net"))) {
    hit("Amazon CloudFront", "CloudFront", "cname", "cloudfront.net", `CNAME ${names.find((name) => name.endsWith(".cloudfront.net"))}`);
  }
  if (h["x-fastly-request-id"] || h["x-served-by"] || names.some((name) => name.endsWith(".fastly.net"))) {
    hit("Fastly", "Fastly", "header", "x-served-by", `Cabecera Fastly: ${h["x-fastly-request-id"] || h["x-served-by"] || "CNAME"}`);
  }
  if (Object.keys(h).some((key) => key.startsWith("akamai-") || key.startsWith("x-akamai-")) || /akamai/i.test(h.server || "") || names.some((name) => /akamai|edgekey\.net|edgesuite\.net/.test(name))) {
    hit("Akamai", "Akamai", "header", "akamai", "Señal Akamai en cabeceras o CNAME");
  }
  if (h["x-vercel-id"] || h["x-vercel-cache"] || (h.server || "").toLowerCase() === "vercel") {
    hit("Vercel", "Vercel", "header", "x-vercel-id", `Cabecera Vercel: ${h["x-vercel-id"] || h["x-vercel-cache"] || h.server}`, h["x-vercel-id"]?.split("::")[0]);
  }
  if (/google-edge-cache/i.test(h.server || "") || (/1\.1 google/i.test(h.via || "") && (h.age || /google/i.test(h["x-cache"] || "")))) {
    hit("Google Cloud CDN", "Google CDN", "header", "via", `Cabecera Google Cloud CDN: ${h.via || h.server}`);
  }
  if (h["x-azure-ref"] || h["x-azure-fdid"] || names.some((name) => name.endsWith(".azurefd.net") || name.endsWith(".azureedge.net"))) {
    hit("Azure Front Door", "Azure Front Door", "header", "x-azure-ref", "Señal Azure Front Door");
  }
  if (!provider) return { detected: false, provider: null, label: "Sin CDN detectado", badge: null, confidence: "ninguna", evidence: [] };
  return { detected: true, provider, label: provider, badge, confidence: "alta", pop, evidence };
}

async function scanCidr(cidr, ports) {
  if (!cidrLocal(cidr)) throw new Error("El agente solo barre rangos locales, CGNAT o de enlace.");
  ports = puertosValidos(ports, [80, 443, 53]);
  const targets = expandCidr(cidr);
  const arp = await arpTable();
  const arpMap = new Map(arp.map((h) => [h.ip, h]));
  const hosts = [];
  const batch = 32;
  let cdnLeft = 16;
  for (let i = 0; i < targets.length; i += batch) {
    const slice = targets.slice(i, i + batch);
    const results = await Promise.all(
      slice.map(async (ip) => {
        const ping = await pingHost(ip, 1);
        const neigh = arpMap.get(ip);
        if (neigh) {
          ping.mac = neigh.mac;
          ping.vivo = ping.vivo || true;
          ping.metodo = ping.vivo ? "icmp+arp" : "arp";
        }
        const open = [];
        if (ping.vivo) {
          for (const port of ports) {
            const check = await tcpCheck(ip, port);
            if (check.open) open.push(port);
          }
        }
        ping.puertos = open;
        if ((open.includes(80) || open.includes(443)) && cdnLeft > 0) {
          cdnLeft -= 1;
          ping.cdn = detectCdn(await fetchHeaders(ip), []);
        }
        try {
          const names = await dns.reverse(ip);
          ping.hostname = names[0];
        } catch {
          ping.hostname = null;
        }
        return ping;
      }),
    );
    for (const item of results) {
      if (item.vivo || item.mac) hosts.push(item);
    }
  }
  return {
    ok: true,
    tipo: "escaneo",
    cidr,
    hosts,
    ipsLocales: localIps(),
    puertaEnlace: await defaultGateway(),
    totalSondeados: targets.length,
    nota: "Resultados reales de ICMP/ARP/TCP de este equipo. No se inventan hosts.",
  };
}

async function infoPayload() {
  return {
    ok: true,
    agente: "mapa-red-local",
    version: 1,
    hostname: os.hostname(),
    sistema: `${os.type()} ${os.release()}`,
    ipsLocales: localIps(),
    puertaEnlace: await defaultGateway(),
    herramientas: { ping: true, arp: true, traceroute: true, tcp: true },
  };
}

function send(req, res, status, payload) {
  const body = JSON.stringify(payload);
  const origin = origenPermitido(req.headers.origin);
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Access-Control-Request-Private-Network",
  };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers.Vary = "Origin";
    headers["Access-Control-Allow-Private-Network"] = "true";
  }
  res.writeHead(status, headers);
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error("Cuerpo demasiado grande");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

if (process.argv.includes("--cdn")) {
  const host = process.argv[process.argv.indexOf("--cdn") + 1];
  if (!hostValido(host)) {
    console.error("Host no válido.");
    process.exit(1);
  }
  const headers = await fetchHeaders(host);
  const cnames = await cnameChain(host);
  console.log(JSON.stringify({ host, cdn: detectCdn(headers, cnames), cnames }, null, 2));
  process.exit(0);
}

if (process.argv.includes("--json")) {
  const cidr = process.argv[process.argv.indexOf("--json") + 1] || "192.168.0.0/24";
  const result = await scanCidr(cidr, [80, 443, 53, 22]);
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

const server = createServer(async (req, res) => {
  if (origenPermitido(req.headers.origin) === false) {
    send(req, res, 403, { ok: false, error: "Origen no permitido" });
    return;
  }
  if (req.method === "OPTIONS") {
    send(req, res, 204, {});
    return;
  }
  try {
    if (req.method === "GET" && (req.url.startsWith("/salud") || req.url.startsWith("/info"))) {
      send(req, res, 200, await infoPayload());
      return;
    }
    if (req.method === "GET" && req.url.startsWith("/arp")) {
      send(req, res, 200, { ok: true, hosts: await arpTable() });
      return;
    }
    if (req.method === "POST" && req.url.startsWith("/ping")) {
      const body = await readBody(req);
      send(req, res, 200, await pingHost(body.host, body.count || 4));
      return;
    }
    if (req.method === "POST" && req.url.startsWith("/traceroute")) {
      const body = await readBody(req);
      send(req, res, 200, await traceroute(body.host));
      return;
    }
    if (req.method === "POST" && req.url.startsWith("/cdn")) {
      const body = await readBody(req);
      if (!hostValido(body.host)) throw new Error("Host no válido.");
      const headers = await fetchHeaders(body.host);
      const cnames = await cnameChain(body.host);
      send(req, res, 200, { ok: true, host: body.host, cdn: detectCdn(headers, cnames), cnames });
      return;
    }
    if (req.method === "POST" && req.url.startsWith("/escanear")) {
      const body = await readBody(req);
      send(req, res, 200, await scanCidr(body.cidr || "192.168.0.0/24", body.puertos));
      return;
    }
    send(req, res, 404, { ok: false, error: "Ruta no encontrada" });
  } catch (error) {
    send(req, res, 400, { ok: false, error: error.message || String(error) });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Agente local escuchando en http://127.0.0.1:${PORT}`);
});
