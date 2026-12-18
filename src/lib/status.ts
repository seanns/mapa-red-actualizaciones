import type { LinkStatus, PingStats, ProbeMethod } from "./types";

export function latencyStatus(ms: number | null | undefined, reachable: boolean | null, partial = false): LinkStatus {
  if (reachable === false || ms === null) return "timeout";
  if (reachable === null && (ms === undefined || ms === null)) return "desconocido";
  if (partial) return "parcial";
  if (typeof ms === "number") {
    if (ms <= 80) return "ok";
    return "alto";
  }
  if (reachable) return "ok";
  return "desconocido";
}

export function statusColor(status: LinkStatus): string {
  switch (status) {
    case "ok":
      return "#3ddc84";
    case "alto":
    case "parcial":
      return "#f5b942";
    case "timeout":
      return "#ef5350";
    default:
      return "#7f97a8";
  }
}

export function methodLabel(method: ProbeMethod | undefined): string {
  switch (method) {
    case "http-navegador":
      return "HTTP del navegador";
    case "backend-http":
      return "HTTP del backend";
    case "backend-tcp":
      return "TCP del backend";
    case "backend-icmp":
      return "ICMP del backend";
    case "backend-dns":
      return "DNS del backend";
    case "agente-icmp":
      return "ICMP del agente local";
    case "agente-arp":
      return "ARP del agente local";
    case "agente-tcp":
      return "TCP del agente local";
    case "agente-traceroute":
      return "Traceroute del agente local";
    case "importado":
      return "Salida importada";
    case "demo":
      return "Dato de ejemplo (demo)";
    default:
      return "Sin método";
  }
}

export function formatLatency(ms: number | null | undefined, reachable?: boolean | null): string {
  if (reachable === false || ms === null) return "Timeout";
  if (typeof ms !== "number" || Number.isNaN(ms)) return "—";
  if (ms < 100) return `${ms.toFixed(1)} ms`;
  return `${Math.round(ms)} ms`;
}

export function pingFromResult(partial: {
  reachable: boolean;
  method: ProbeMethod;
  latencyMs?: number;
  minMs?: number;
  avgMs?: number;
  maxMs?: number;
  lossPct?: number;
  detail?: string;
}): PingStats {
  return {
    reachable: partial.reachable,
    method: partial.method,
    minMs: partial.minMs ?? partial.latencyMs,
    avgMs: partial.avgMs ?? partial.latencyMs,
    maxMs: partial.maxMs ?? partial.latencyMs,
    lossPct: partial.lossPct ?? (partial.reachable ? 0 : 100),
    samplesMs: partial.latencyMs !== undefined ? [partial.latencyMs] : undefined,
    detail: partial.detail,
  };
}

export function methodFromSource(metodo: string | undefined, origin: "agente" | "importado" | "vivo" | "demo" | "mixto"): ProbeMethod {
  if (origin === "importado") return "importado";
  const text = (metodo ?? "").toLowerCase();
  if (text.includes("import") || text.includes("nmap") || text.includes("traceroute") || text.includes("ping")) return "importado";
  if (text.includes("arp")) return "agente-arp";
  if (text.includes("tcp")) return "agente-tcp";
  if (text.includes("icmp")) return "agente-icmp";
  return origin === "agente" ? "agente-icmp" : "importado";
}

export function uid(prefix = "id"): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}-${Date.now().toString(36)}`;
}
