export type DeviceKind =
  | "host-local"
  | "smartphone"
  | "pc"
  | "router"
  | "ont"
  | "antena"
  | "cgnat"
  | "switch"
  | "servidor"
  | "dns"
  | "nube"
  | "desconocido";

export type LinkStatus = "ok" | "alto" | "parcial" | "timeout" | "desconocido";

export type LinkKind = "red" | "servicio";

export type UiTheme = "negro" | "claro" | "azul" | "contraste";

export type ProbeMethod =
  | "http-navegador"
  | "backend-http"
  | "backend-tcp"
  | "backend-icmp"
  | "backend-dns"
  | "agente-icmp"
  | "agente-arp"
  | "agente-tcp"
  | "agente-traceroute"
  | "importado"
  | "demo";

export type DataOrigin = "demo" | "vivo" | "importado" | "agente" | "mixto";

export type LayoutMode = "jerarquico" | "estrella" | "traceroute" | "legible";

export type ScanModeLabel =
  | "Demo / Ejemplo"
  | "Web / HTTP"
  | "Backend público"
  | "Agente local"
  | "Importado"
  | "Mixto"
  | "Diagnóstico"
  | "Dominios";

export interface PortInfo {
  port: number;
  protocol?: "tcp" | "udp";
  service?: string;
  open: boolean;
  latencyMs?: number;
}

export interface PingStats {
  reachable: boolean | null;
  method: ProbeMethod;
  minMs?: number;
  avgMs?: number;
  maxMs?: number;
  lossPct?: number;
  samplesMs?: number[];
  detail?: string;
  ttl?: number;
}

export interface DeviceNode {
  id: string;
  kind: DeviceKind;
  label: string;
  ip?: string;
  hostname?: string;
  mac?: string;
  asn?: string;
  isp?: string;
  city?: string;
  country?: string;
  networkType?: string;
  hop?: number;
  ports?: PortInfo[];
  ping?: PingStats;
  x: number;
  y: number;
  notes?: string;
  origen: DataOrigin;
  cdn?: CdnDetection;
  cnames?: string[];
  servicios?: string[];
}

export interface TopologyLink {
  id: string;
  from: string;
  to: string;
  latencyMs?: number | null;
  status: LinkStatus;
  label?: string;
  method?: ProbeMethod;
  kind?: LinkKind;
  relacion?: string;
}

export interface TopologyState {
  nodes: DeviceNode[];
  links: TopologyLink[];
  origin: DataOrigin;
  title: string;
  scanMode: ScanModeLabel;
}

export interface ClientNetworkContext {
  publicIp?: string;
  isp?: string;
  org?: string;
  asn?: string;
  city?: string;
  region?: string;
  country?: string;
  mobile?: boolean;
  proxy?: boolean;
  hosting?: boolean;
  source: string;
  lookupError?: string;
  connection?: {
    type?: string;
    effectiveType?: string;
    rtt?: number;
    downlink?: number;
    saveData?: boolean;
  };
  localIpGuess?: string;
  localIpMethod?: string;
  pageProtocol?: string;
  userAgent?: string;
}

export interface CdnEvidence {
  source: "header" | "cname" | "asn";
  signal: string;
  detail: string;
}

export interface CdnDetection {
  detected: boolean;
  provider: string | null;
  label: string;
  badge: string | null;
  confidence: "alta" | "media" | "baja" | "ninguna";
  pop?: string;
  evidence: CdnEvidence[];
}

export interface ProbeResult {
  target: string;
  resolvedIp?: string;
  hostname?: string;
  method: ProbeMethod;
  reachable: boolean;
  latencyMs?: number;
  minMs?: number;
  avgMs?: number;
  maxMs?: number;
  lossPct?: number;
  statusCode?: number;
  ports?: PortInfo[];
  dns?: { a?: string[]; aaaa?: string[]; cname?: string[] };
  detail: string;
  blockedReason?: string;
  icmpAvailable?: boolean;
  cdn?: CdnDetection;
  asn?: string;
  org?: string;
}

export interface AgentHost {
  ip: string;
  vivo: boolean;
  rttMs?: number | null;
  mac?: string;
  hostname?: string;
  puertos?: number[];
  metodo?: string;
  ttl?: number;
  cdn?: CdnDetection;
}

export interface AgentInfo {
  ok: boolean;
  agente: string;
  version: number;
  hostname?: string;
  sistema?: string;
  ipsLocales?: string[];
  puertaEnlace?: string | null;
  herramientas?: Record<string, boolean>;
  interfaces?: { nombre: string; ip: string; mac?: string }[];
}

export interface ParsedImport {
  kind: "ping" | "traceroute" | "arp" | "ip" | "nmap" | "json" | "mixto" | "desconocido";
  hosts: AgentHost[];
  hops: { hop: number; ip?: string; hostname?: string; rttMs?: number | null; timeout?: boolean }[];
  localIps: string[];
  gateway?: string;
  notes: string[];
  rawSummary: string;
}

export interface LogLine {
  id: string;
  ts: number;
  level: "info" | "ok" | "warn" | "error" | "cmd";
  text: string;
}

export interface PduAnimation {
  fromId: string;
  toId: string;
  startedAt: number;
  durationMs: number;
  success: boolean;
}
