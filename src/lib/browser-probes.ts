import type { ClientNetworkContext, ProbeResult } from "./types";

interface NetworkInformationLike {
  type?: string;
  effectiveType?: string;
  rtt?: number;
  downlink?: number;
  saveData?: boolean;
}

export function readNavigatorConnection(): ClientNetworkContext["connection"] {
  const nav = navigator as Navigator & {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
  if (!conn) return undefined;
  return {
    type: conn.type,
    effectiveType: conn.effectiveType,
    rtt: conn.rtt,
    downlink: conn.downlink,
    saveData: conn.saveData,
  };
}

export async function guessLocalIp(): Promise<{ ip?: string; method: string }> {
  if (typeof RTCPeerConnection === "undefined") {
    return { method: "WebRTC no disponible en este navegador" };
  }
  return new Promise((resolve) => {
    const ips = new Set<string>();
    const pc = new RTCPeerConnection({ iceServers: [] });
    const done = (method: string) => {
      try {
        pc.close();
      } catch {
        /* ignore */
      }
      const lan = [...ips].find((ip) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip));
      resolve({ ip: lan, method });
    };
    const timer = window.setTimeout(() => done("WebRTC sin candidato local (a menudo bloqueado por privacidad)"), 1800);
    pc.createDataChannel("mapa-red");
    pc.onicecandidate = (event) => {
      const cand = event.candidate?.candidate;
      if (!cand) return;
      const match = cand.match(/(\d{1,3}(?:\.\d{1,3}){3})/);
      if (match) ips.add(match[1]);
    };
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer))
      .catch(() => {
        window.clearTimeout(timer);
        done("WebRTC rechazado por el navegador");
      });
    window.setTimeout(() => {
      if (ips.size) {
        window.clearTimeout(timer);
        done("Candidato ICE WebRTC (mejor esfuerzo, puede estar oculto)");
      }
    }, 900);
  });
}

function mixedContentBlocked(url: string): boolean {
  return window.location.protocol === "https:" && url.startsWith("http:");
}

export async function browserHttpProbe(target: string, timeoutMs = 3500): Promise<ProbeResult> {
  const host = target.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(host);
  const urls = isIp ? [`http://${host}/`, `https://${host}/`] : [`https://${host}/`, `http://${host}/`];
  const notes: string[] = [];

  for (const url of urls) {
    if (mixedContentBlocked(url)) {
      notes.push(`Contenido mixto: esta página HTTPS no puede abrir ${url}.`);
      continue;
    }
    const start = performance.now();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      await fetch(url, {
        mode: "no-cors",
        cache: "no-store",
        redirect: "follow",
        signal: controller.signal,
      });
      const latencyMs = performance.now() - start;
      window.clearTimeout(timer);
      return {
        target: host,
        method: "http-navegador",
        reachable: true,
        latencyMs,
        detail: `Sonda HTTP del navegador (no-cors) hacia ${url}. El tiempo incluye DNS/TCP/TLS si aplica. No es ICMP.`,
      };
    } catch (error) {
      window.clearTimeout(timer);
      const latencyMs = performance.now() - start;
      const message = error instanceof Error ? error.message : "error de red";
      notes.push(`${url}: ${message} (${Math.round(latencyMs)} ms)`);
    }
  }

  return {
    target: host,
    method: "http-navegador",
    reachable: false,
    detail:
      notes.join(" ") ||
      "El navegador no obtuvo respuesta HTTP. Un host puede estar vivo y aun así bloquear HTTP, ICMP o CORS.",
    blockedReason: notes.some((n) => n.includes("Contenido mixto"))
      ? "HTTPS bloquea sondas HTTP hacia la LAN. Use el agente local o abra la app por HTTP en localhost."
      : undefined,
  };
}

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const obj = data && typeof data === "object" ? (data as { error?: string; detail?: string }) : null;
    throw new Error(obj?.error || obj?.detail || text || `Error HTTP ${response.status}`);
  }
  return data as T;
}
