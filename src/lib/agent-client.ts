import { urlAgenteLocal } from "./local-host";
import type { AgentHost, AgentInfo } from "./types";

export const DEFAULT_AGENT_URL = "http://localhost:8765";

async function agentFetch<T>(base: string, path: string, init?: RequestInit, timeoutMs = 8000): Promise<T> {
  if (!urlAgenteLocal(base)) {
    throw new Error("El agente solo puede estar en localhost, 127.0.0.1 o ::1.");
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${base.replace(/\/$/, "")}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      throw new Error(`El agente respondió HTTP ${response.status}`);
    }
    return (await response.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function pingAgent(base: string): Promise<AgentInfo> {
  return agentFetch<AgentInfo>(base, "/salud", undefined, 2500);
}

export async function agentInfo(base: string): Promise<AgentInfo> {
  return agentFetch<AgentInfo>(base, "/info");
}

export async function agentScan(
  base: string,
  cidr: string,
  onProgress?: (text: string) => void,
): Promise<{ hosts: AgentHost[]; puertaEnlace?: string | null; ipsLocales?: string[] }> {
  onProgress?.(`Agente: iniciando barrido ICMP/ARP de ${cidr}`);
  return agentFetch(base, "/escanear", {
    method: "POST",
    body: JSON.stringify({ cidr, puertos: [80, 443, 53, 22, 8080] }),
  }, 120000);
}

export async function agentPing(base: string, host: string): Promise<AgentHost> {
  return agentFetch(base, "/ping", {
    method: "POST",
    body: JSON.stringify({ host, count: 4 }),
  }, 20000);
}

export async function agentTraceroute(
  base: string,
  host: string,
): Promise<{ destino: string; saltos: { hop: number; ip?: string; rttMs?: number | null; timeout?: boolean }[] }> {
  return agentFetch(base, "/traceroute", {
    method: "POST",
    body: JSON.stringify({ host }),
  }, 60000);
}

export function agentConnectionHint(): string | null {
  if (typeof window === "undefined") return null;
  if (window.location.protocol === "https:" && window.location.hostname !== "localhost") {
    return "Esta página se sirve por HTTPS. El navegador bloqueará http://localhost:8765 por contenido mixto. Descargue el agente, ejecútelo y pegue el JSON, o abra la app en http://localhost.";
  }
  return null;
}
