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
import net from "node:net";
import os from "node:os";
import dns from "node:dns/promises";

const execFileAsync = promisify(execFile);
const IS_WIN = process.platform === "win32";
const PORT = Number(process.argv.includes("--puerto") ? process.argv[process.argv.indexOf("--puerto") + 1] : 8765);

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
  const [base, prefixRaw] = cidr.split("/");
  const prefix = Number(prefixRaw ?? 32);
  const parts = base.split(".").map(Number);
  if (parts.length !== 4 || prefix < 0 || prefix > 32) throw new Error("CIDR inválido");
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

async function scanCidr(cidr, ports) {
  const targets = expandCidr(cidr);
  const arp = await arpTable();
  const arpMap = new Map(arp.map((h) => [h.ip, h]));
  const hosts = [];
  const batch = 32;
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

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Access-Control-Request-Private-Network",
    "Access-Control-Allow-Private-Network": "true",
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

if (process.argv.includes("--json")) {
  const cidr = process.argv[process.argv.indexOf("--json") + 1] || "192.168.0.0/24";
  const result = await scanCidr(cidr, [80, 443, 53, 22]);
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

const server = createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    send(res, 204, {});
    return;
  }
  try {
    if (req.method === "GET" && (req.url.startsWith("/salud") || req.url.startsWith("/info"))) {
      send(res, 200, await infoPayload());
      return;
    }
    if (req.method === "GET" && req.url.startsWith("/arp")) {
      send(res, 200, { ok: true, hosts: await arpTable() });
      return;
    }
    if (req.method === "POST" && req.url.startsWith("/ping")) {
      const body = await readBody(req);
      send(res, 200, await pingHost(body.host, body.count || 4));
      return;
    }
    if (req.method === "POST" && req.url.startsWith("/traceroute")) {
      const body = await readBody(req);
      send(res, 200, await traceroute(body.host));
      return;
    }
    if (req.method === "POST" && req.url.startsWith("/escanear")) {
      const body = await readBody(req);
      send(res, 200, await scanCidr(body.cidr || "192.168.0.0/24", body.puertos || [80, 443, 53]));
      return;
    }
    send(res, 404, { ok: false, error: "Ruta no encontrada" });
  } catch (error) {
    send(res, 400, { ok: false, error: error.message || String(error) });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Agente local escuchando en http://127.0.0.1:${PORT}`);
});
