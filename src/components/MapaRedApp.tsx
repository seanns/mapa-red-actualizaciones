"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentPanel } from "@/components/AgentPanel";
import { CliDrawer } from "@/components/CliDrawer";
import { ImportPanel } from "@/components/ImportPanel";
import { InspectorPanel } from "@/components/InspectorPanel";
import { ScanPanel } from "@/components/ScanPanel";
import { TopologyCanvas } from "@/components/TopologyCanvas";
import {
  DEFAULT_AGENT_URL,
  agentInfo,
  agentPing,
  agentScan,
  agentTraceroute,
  pingAgent,
} from "@/lib/agent-client";
import { browserHttpProbe, fetchJson, guessLocalIp, readNavigatorConnection } from "@/lib/browser-probes";
import { describeCdn } from "@/lib/cdn";
import { DEMO_MOVIL, DEMO_WIFI } from "@/lib/demo";
import { classifyAddress, expandCidr, isIpv4, normalizeTarget, parseCidr } from "@/lib/ip";
import { applyLayout } from "@/lib/layouts";
import { parseNetworkOutput } from "@/lib/parser";
import { uid } from "@/lib/status";
import {
  activePingHosts,
  applyAgentHosts,
  applyParsedImport,
  applyProbeToTopology,
  averageLatency,
  describeNetwork,
  emptyLiveTopology,
} from "@/lib/topology";
import type {
  AgentInfo,
  ClientNetworkContext,
  DeviceNode,
  LayoutMode,
  LogLine,
  PduAnimation,
  ProbeResult,
  TopologyState,
} from "@/lib/types";

type MobileTab = "mapa" | "escaneo" | "agente" | "importar" | "inspector";

function logLine(level: LogLine["level"], text: string): LogLine {
  return { id: uid("log"), ts: Date.now(), level, text };
}

export function MapaRedApp() {
  const [topology, setTopology] = useState<TopologyState>(DEMO_WIFI);
  const [selectedId, setSelectedId] = useState<string | null>("ont");
  const [layout, setLayout] = useState<LayoutMode>("jerarquico");
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [cliOpen, setCliOpen] = useState(true);
  const [tab, setTab] = useState<MobileTab>("mapa");
  const [side, setSide] = useState<"escaneo" | "agente" | "importar">("escaneo");
  const [cidr, setCidr] = useState("192.168.0.0/24");
  const [customHost, setCustomHost] = useState("8.8.8.8");
  const [context, setContext] = useState<ClientNetworkContext | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressText, setProgressText] = useState("");
  const cancelRef = useRef(false);
  const [agentUrl, setAgentUrl] = useState(DEFAULT_AGENT_URL);
  const [agentConnected, setAgentConnected] = useState(false);
  const [agentMeta, setAgentMeta] = useState<AgentInfo | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const [importText, setImportText] = useState("");
  const [importSummary, setImportSummary] = useState("");
  const [pdu, setPdu] = useState<PduAnimation | null>(null);
  const [soloCdn, setSoloCdn] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const topoRef = useRef(topology);
  topoRef.current = topology;

  const selected = topology.nodes.find((n) => n.id === selectedId) ?? null;
  const avg = averageLatency(topology);
  const activos = activePingHosts(topology);

  const pushLog = useCallback((level: LogLine["level"], text: string) => {
    setLogs((prev) => [...prev.slice(-300), logLine(level, text)]);
  }, []);

  const applyTopo = useCallback(
    (next: TopologyState, mode: LayoutMode = layout) => {
      const laid = { ...next, nodes: applyLayout(next.nodes, next.links, mode) };
      topoRef.current = laid;
      setTopology(laid);
    },
    [layout],
  );

  const liveBase = useCallback(() => {
    const current = topoRef.current;
    return current.origin === "demo" ? emptyLiveTopology(context) : current;
  }, [context]);

  const detectContext = useCallback(async () => {
    pushLog("cmd", "Detectando contexto real del cliente…");
    const connection = readNavigatorConnection();
    const local = await guessLocalIp();
    try {
      const remote = await fetchJson<ClientNetworkContext & { aviso?: string; lookupError?: string }>("/api/contexto");
      const next: ClientNetworkContext = {
        ...remote,
        connection,
        localIpGuess: local.ip,
        localIpMethod: local.method,
        pageProtocol: window.location.protocol,
        userAgent: navigator.userAgent,
      };
      setContext(next);
      pushLog(
        "ok",
        `IP pública ${next.publicIp || "desconocida"} · ${next.isp || next.org || "operadora no identificada"} · ${next.asn || "ASN n/d"} · ${next.city || ""} ${next.country || ""}`.trim(),
      );
      if (connection) {
        pushLog(
          "info",
          `navigator.connection: tipo=${connection.type || "n/d"} effectiveType=${connection.effectiveType || "n/d"} rtt=${connection.rtt ?? "n/d"} downlink=${connection.downlink ?? "n/d"}`,
        );
      } else {
        pushLog("warn", "Este navegador no expone navigator.connection.");
      }
      pushLog("info", local.ip ? `IP local estimada ${local.ip} (${local.method})` : local.method);
      if (topology.origin !== "demo") {
        setTopology((prev) => {
          const nodes = prev.nodes.map((n) =>
            n.id === "local"
              ? {
                  ...n,
                  ip: local.ip || n.ip,
                  isp: next.isp,
                  asn: next.asn,
                  city: next.city,
                  country: next.country,
                  networkType: describeNetwork(next),
                }
              : n.id === "nube"
                ? { ...n, ip: next.publicIp, isp: next.isp, asn: next.asn }
                : n,
          );
          return { ...prev, nodes };
        });
      }
    } catch (error) {
      pushLog("error", error instanceof Error ? error.message : "No se pudo leer el contexto.");
    }
  }, [pushLog, topology.origin]);

  useEffect(() => {
    setLogs([
      logLine("info", "Mapa de Red listo. Está viendo el ejemplo «Wi-Fi Claro Hogar». Esos datos no son un escaneo real."),
      logLine("info", "Escriba help en la consola. El navegador no envía ICMP ni ARP; use el agente local para la LAN."),
    ]);
    void detectContext();
    // solo al montar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const probeHost = useCallback(
    async (raw: string) => {
      const target = normalizeTarget(raw);
      if (!target) {
        pushLog("warn", "Indique un host o una IP.");
        return;
      }
      pushLog("cmd", `Sonda hacia ${target}`);
      const base = liveBase();

      if (isIpv4(target) && classifyAddress(target) !== "publica") {
        pushLog("info", `${target} es local, CGNAT o reservada. El backend en la nube no puede alcanzarla.`);
        if (agentConnected) {
          try {
            const result = await agentPing(agentUrl, target);
            const next = applyAgentHosts(base, [result], {
              localIp: agentMeta?.ipsLocales?.[0],
              gateway: agentMeta?.puertaEnlace,
              origin: "agente",
            });
            applyTopo(next);
            pushLog(result.vivo ? "ok" : "warn", `Agente ICMP ${target}: ${result.vivo ? `${result.rttMs ?? "?"} ms` : "sin respuesta"}`);
            return;
          } catch (error) {
            pushLog("error", error instanceof Error ? error.message : "El agente no respondió.");
          }
        }
        const http = await browserHttpProbe(target);
        applyTopo(applyProbeToTopology(base, http));
        pushLog(http.reachable ? "ok" : "warn", `Navegador: ${http.detail}${http.blockedReason ? ` ${http.blockedReason}` : ""}`);
        return;
      }

      const http = await browserHttpProbe(target);
      pushLog(http.reachable ? "ok" : "warn", `Navegador: ${http.detail}`);
      try {
        const backend = await fetchJson<ProbeResult>("/api/sonda", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target }),
        });
        applyTopo(applyProbeToTopology(applyProbeToTopology(base, http), backend));
        pushLog(
          backend.reachable ? "ok" : "warn",
          `Backend (${backend.method}): ${backend.detail}`,
        );
        pushLog(backend.cdn?.detected ? "ok" : "info", describeCdn(backend.cdn));
      } catch (error) {
        applyTopo(applyProbeToTopology(base, http));
        pushLog("error", error instanceof Error ? error.message : "La sonda del backend falló.");
      }
    },
    [agentConnected, agentMeta, agentUrl, applyTopo, liveBase, pushLog],
  );

  const scanCidr = useCallback(async (overrideCidr?: string) => {
    const range = overrideCidr || cidr;
    const parsed = parseCidr(range);
    if (!parsed) {
      pushLog("error", "CIDR inválido. Ejemplo: 192.168.0.0/24");
      return;
    }
    cancelRef.current = false;
    setScanning(true);
    setProgress(0);
    pushLog("cmd", `scan ${range}`);
    if (overrideCidr) setCidr(overrideCidr);

    if (agentConnected) {
      try {
        setProgressText("El agente local está haciendo ICMP/ARP/TCP reales…");
        const result = await agentScan(agentUrl, range, (text) => pushLog("info", text));
        const base = liveBase();
        applyTopo(
          applyAgentHosts(base, result.hosts, {
            localIp: result.ipsLocales?.[0] || agentMeta?.ipsLocales?.[0],
            gateway: result.puertaEnlace || agentMeta?.puertaEnlace,
            origin: "agente",
          }),
        );
        pushLog("ok", `Agente: ${result.hosts.length} hosts vivos de ${parsed.size} direcciones en ${range}.`);
      } catch (error) {
        pushLog("error", error instanceof Error ? error.message : "El barrido del agente falló.");
      } finally {
        setScanning(false);
        setProgress(1);
      }
      return;
    }

    let hosts: string[] = [];
    try {
      hosts = expandCidr(range, 256);
    } catch (error) {
      pushLog("error", error instanceof Error ? error.message : "No se pudo expandir el CIDR.");
      setScanning(false);
      return;
    }

    pushLog(
      "warn",
      "Sin agente local: el navegador solo puede intentar HTTP hacia cada IP. Muchos equipos no tienen HTTP abierto; un fallo no prueba que el host esté apagado.",
    );
    let live = liveBase();
    const concurrency = 6;
    for (let i = 0; i < hosts.length; i += concurrency) {
      if (cancelRef.current) {
        pushLog("warn", "Escaneo detenido por el usuario.");
        break;
      }
      const slice = hosts.slice(i, i + concurrency);
      setProgressText(`Sonda HTTP del navegador ${Math.min(i + slice.length, hosts.length)}/${hosts.length}`);
      const results = await Promise.all(slice.map((ip) => browserHttpProbe(ip, 1600)));
      for (const result of results) {
        if (result.reachable) {
          live = applyProbeToTopology(live, result);
          pushLog("ok", `${result.target} respondió HTTP en ${Math.round(result.latencyMs ?? 0)} ms`);
        }
      }
      setProgress((i + slice.length) / hosts.length);
      applyTopo(live);
    }
    const found = live.nodes.filter((n) => n.ping?.method === "http-navegador" && n.ping.reachable).length;
    pushLog("info", `Barrido web terminado. Hosts con HTTP visible: ${found}. Para ICMP/ARP use el agente local.`);
    if (hosts[0] && classifyAddress(hosts[0]) === "publica") {
      const sample = hosts.slice(0, 8);
      pushLog("info", "Rango público: el backend revisa CDN (cabeceras, CNAME y ASN) en los primeros destinos.");
      for (const host of sample) {
        if (cancelRef.current) break;
        try {
          const backend = await fetchJson<ProbeResult>("/api/sonda", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ target: host }),
          });
          live = applyProbeToTopology(live, backend);
          pushLog(backend.cdn?.detected ? "ok" : "info", `${host}: ${describeCdn(backend.cdn)}`);
        } catch (error) {
          pushLog("warn", `${host}: ${error instanceof Error ? error.message : "sin sonda de CDN"}`);
        }
      }
      applyTopo(live);
    }
    setScanning(false);
  }, [agentConnected, agentMeta, agentUrl, applyTopo, cidr, liveBase, pushLog]);

  const connectAgent = useCallback(async () => {
    setAgentBusy(true);
    pushLog("cmd", `Conectando agente en ${agentUrl}`);
    try {
      await pingAgent(agentUrl);
      const info = await agentInfo(agentUrl);
      setAgentConnected(true);
      setAgentMeta(info);
      pushLog("ok", `Agente conectado: ${info.hostname} · ${info.ipsLocales?.join(", ") || "sin IP"} · gw ${info.puertaEnlace || "n/d"}`);
      const base = liveBase();
      applyTopo(
        applyAgentHosts(base, [], {
          localIp: info.ipsLocales?.[0],
          gateway: info.puertaEnlace,
          origin: "agente",
        }),
      );
    } catch (error) {
      setAgentConnected(false);
      pushLog(
        "error",
        `No se pudo conectar al agente. ${error instanceof Error ? error.message : ""} Si la página es HTTPS, el navegador bloquea localhost.`,
      );
    } finally {
      setAgentBusy(false);
    }
  }, [agentUrl, applyTopo, liveBase, pushLog]);

  const readArp = useCallback(async () => {
    setAgentBusy(true);
    try {
      const data = await fetchJson<{ hosts: { ip: string; mac?: string; vivo: boolean }[] }>(`${agentUrl.replace(/\/$/, "")}/arp`);
      const base = liveBase();
      applyTopo(
        applyAgentHosts(
          base,
          data.hosts.map((h) => ({ ...h, metodo: "arp" })),
          { localIp: agentMeta?.ipsLocales?.[0], gateway: agentMeta?.puertaEnlace, origin: "agente" },
        ),
      );
      pushLog("ok", `ARP del agente: ${data.hosts.length} entradas.`);
    } catch (error) {
      pushLog("error", error instanceof Error ? error.message : "No se pudo leer ARP.");
    } finally {
      setAgentBusy(false);
    }
  }, [agentMeta, agentUrl, applyTopo, liveBase, pushLog]);

  const parseImport = useCallback(() => {
    const parsed = parseNetworkOutput(importText);
    setImportSummary(`${parsed.rawSummary}. ${parsed.notes.join(" ")}`);
    applyTopo(applyParsedImport(liveBase(), parsed));
    pushLog("ok", `Importación: ${parsed.rawSummary}`);
    parsed.notes.forEach((note) => pushLog("info", note));
    setTab("mapa");
  }, [applyTopo, importText, liveBase, pushLog]);

  const loadDemo = (kind: "wifi" | "movil") => {
    const demo = kind === "wifi" ? DEMO_WIFI : DEMO_MOVIL;
    applyTopo(demo);
    setSelectedId(demo.nodes[0]?.id ?? null);
    pushLog("warn", `Modo Demo / Ejemplo: ${demo.title}. Los datos son ilustrativos y están marcados como demo.`);
  };

  const relayout = (mode: LayoutMode) => {
    setLayout(mode);
    setTopology((prev) => ({ ...prev, nodes: applyLayout(prev.nodes, prev.links, mode) }));
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ contexto: context, topologia: topology }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mapa-red.json";
    a.click();
    URL.revokeObjectURL(url);
    pushLog("ok", "Topología exportada a JSON.");
  };

  const exportPng = async () => {
    const svg = svgRef.current;
    if (!svg) return;
    const width = Math.max(svg.clientWidth, 800);
    const height = Math.max(svg.clientHeight, 500);
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(width));
    clone.setAttribute("height", String(height));
    clone.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const xml = new XMLSerializer().serializeToString(clone);
    const url = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }));
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#081824";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      try {
        canvas.toBlob((png) => {
          if (!png) {
            pushLog("error", "No se pudo generar el PNG.");
            return;
          }
          const href = URL.createObjectURL(png);
          const a = document.createElement("a");
          a.href = href;
          a.download = "mapa-red.png";
          a.click();
          URL.revokeObjectURL(href);
          pushLog("ok", "PNG del lienzo descargado.");
        });
      } catch (error) {
        pushLog("error", error instanceof Error ? error.message : "No se pudo exportar el PNG.");
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      pushLog("error", "El navegador no pudo rasterizar el mapa.");
    };
    img.src = url;
  };

  const simulatePdu = (node: DeviceNode) => {
    const success = node.ping?.reachable !== false;
    setPdu({
      fromId: "local",
      toId: node.id,
      startedAt: performance.now(),
      durationMs: 1400,
      success,
    });
    pushLog("info", `PDU de ejemplo visual hacia ${node.label}. La animación no es un paquete ICMP real.`);
    window.setTimeout(() => setPdu(null), 1600);
  };

  const tracerouteNode = async (node: DeviceNode) => {
    const target = node.ip || node.hostname;
    if (!target) {
      pushLog("warn", "El nodo no tiene IP ni hostname.");
      return;
    }
    if (agentConnected) {
      try {
        pushLog("cmd", `traceroute ${target}`);
        const result = await agentTraceroute(agentUrl, target);
        const parsed = {
          kind: "traceroute" as const,
          hosts: result.saltos.filter((s) => s.ip).map((s) => ({ ip: s.ip!, vivo: true, rttMs: s.rttMs, metodo: "traceroute" })),
          hops: result.saltos,
          localIps: agentMeta?.ipsLocales ?? [],
          gateway: agentMeta?.puertaEnlace ?? undefined,
          notes: [`Traceroute real del agente hacia ${target}`],
          rawSummary: `${result.saltos.length} saltos`,
        };
        applyTopo(applyParsedImport(liveBase(), parsed));
        pushLog("ok", `Traceroute del agente: ${result.saltos.length} saltos.`);
      } catch (error) {
        pushLog("error", error instanceof Error ? error.message : "Traceroute del agente falló.");
      }
      return;
    }
    pushLog(
      "warn",
      "El navegador no puede hacer traceroute. Conecte el agente local o pegue la salida de traceroute/tracert en Importar.",
    );
  };

  const onCommand = async (command: string) => {
    pushLog("cmd", command);
    const [verb, ...rest] = command.split(/\s+/);
    const arg = rest.join(" ");
    switch (verb.toLowerCase()) {
      case "help":
      case "ayuda":
        pushLog(
          "info",
          "Comandos: help, ping <host>, cdn <dominio>, scan <cidr>, traceroute <host>, contexto, demo wifi, demo movil, export json, export png, clear. cdn y ping público leen cabeceras HTTP, CNAME y ASN. Si no hay señales, el resultado es «Sin CDN detectado». Pruebe: cdn www.cloudflare.com",
        );
        break;
      case "clear":
      case "limpiar":
        setLogs([]);
        break;
      case "ping":
      case "cdn":
        if (!arg) pushLog("warn", verb.toLowerCase() === "cdn" ? "Uso: cdn <dominio>. Ejemplo: cdn www.cloudflare.com" : "Uso: ping <host>");
        else await probeHost(arg);
        break;
      case "scan":
        await scanCidr(arg || undefined);
        break;
      case "traceroute":
      case "tracert":
        if (!arg) pushLog("warn", "Uso: traceroute <host>");
        else await tracerouteNode({ id: "tmp", kind: "desconocido", label: arg, ip: isIpv4(arg) ? arg : undefined, hostname: arg, x: 0, y: 0, origen: "vivo" });
        break;
      case "contexto":
        await detectContext();
        break;
      case "demo":
        loadDemo(arg.includes("mov") ? "movil" : "wifi");
        break;
      case "export":
        if (arg.includes("png")) await exportPng();
        else exportJson();
        break;
      default:
        pushLog("warn", `Comando no reconocido: ${verb}. Escriba help.`);
    }
  };

  const bannerClass = topology.origin === "demo" ? "banner demo" : "banner vivo";
  const bannerText =
    topology.origin === "demo"
      ? `MODO DEMO / EJEMPLO — ${topology.title}. Los equipos, latencias y PDU son ilustrativos para explorar el mapa. No son un escaneo de su red.`
      : `DATOS EN VIVO / IMPORTADOS — ${topology.title}. Cada latencia indica su método real (HTTP del navegador, backend o agente).`;

  const panelKey = tab === "agente" || tab === "importar" || tab === "escaneo" ? tab : side;

  const leftPanel = useMemo(() => {
    if (panelKey === "agente") {
      return (
        <AgentPanel
          url={agentUrl}
          connected={agentConnected}
          info={agentMeta}
          busy={agentBusy}
          cidr={cidr}
          onUrl={setAgentUrl}
          onConnect={() => void connectAgent()}
          onScan={() => void scanCidr()}
          onArp={() => void readArp()}
        />
      );
    }
    if (panelKey === "importar") {
      return (
        <ImportPanel
          text={importText}
          summary={importSummary}
          onText={setImportText}
          onParse={parseImport}
          onFile={(file) => {
            void file.text().then((text) => {
              setImportText(text);
              setImportSummary(`Archivo ${file.name} cargado. Pulse Interpretar y dibujar.`);
            });
          }}
        />
      );
    }
    return (
      <ScanPanel
        cidr={cidr}
        customHost={customHost}
        scanning={scanning}
        progress={progress}
        progressText={progressText}
        context={context}
        onCidr={setCidr}
        onCustomHost={setCustomHost}
        onScanCidr={() => void scanCidr()}
        onProbeHost={(host) => void probeHost(host)}
        onDetectContext={() => void detectContext()}
        onCancel={() => {
          cancelRef.current = true;
        }}
      />
    );
  }, [
    panelKey,
    agentUrl,
    agentConnected,
    agentMeta,
    agentBusy,
    cidr,
    importText,
    importSummary,
    parseImport,
    customHost,
    scanning,
    progress,
    progressText,
    context,
    connectAgent,
    scanCidr,
    readArp,
    probeHost,
    detectContext,
  ]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="logo-mark">PT</div>
          <div>
            <h1>Mapa de Red · estilo Packet Tracer</h1>
            <p>Wi-Fi local y redes móviles Claro 4G/5G · sondas reales, sin resultados inventados</p>
          </div>
        </div>
        <div className="toolbar">
          <button className="btn" type="button" onClick={() => loadDemo("wifi")}>
            Ejemplo: Wi-Fi Claro Hogar
          </button>
          <button className="btn" type="button" onClick={() => loadDemo("movil")}>
            Ejemplo: Red Móvil Claro 4G/5G CGNAT
          </button>
          <button className={`chip ${layout === "jerarquico" ? "active" : ""}`} type="button" onClick={() => relayout("jerarquico")}>
            Jerárquico
          </button>
          <button className={`chip ${layout === "estrella" ? "active" : ""}`} type="button" onClick={() => relayout("estrella")}>
            Estrella
          </button>
          <button className={`chip ${layout === "traceroute" ? "active" : ""}`} type="button" onClick={() => relayout("traceroute")}>
            Ruta Traceroute
          </button>
          <button className={`chip ${soloCdn ? "active" : ""}`} type="button" onClick={() => setSoloCdn((value) => !value)}>
            {soloCdn ? "Ver toda la red" : "Filtrar CDN"}
          </button>
          <button className="btn" type="button" onClick={exportJson}>
            Exportar JSON
          </button>
          <button className="btn" type="button" onClick={() => void exportPng()}>
            Exportar PNG
          </button>
        </div>
      </header>

      <div className={bannerClass}>{bannerText}</div>

      <div className="workspace">
        <div className={`side-column ${tab === "escaneo" || tab === "agente" || tab === "importar" ? "show" : ""}`}>
          <div className="side-tabs">
            {(
              [
                ["escaneo", "Escaneo"],
                ["agente", "Agente"],
                ["importar", "Importar"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} className={`tab ${panelKey === id ? "active" : ""}`} type="button" onClick={() => setSide(id)}>
                {label}
              </button>
            ))}
          </div>
          {leftPanel}
        </div>
        <div className={tab === "mapa" ? "show" : ""}>
          <TopologyCanvas
            topology={topology}
            selectedId={selectedId}
            pdu={pdu}
            onSelect={setSelectedId}
            onMove={(id, x, y) =>
              setTopology((prev) => ({
                ...prev,
                nodes: prev.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
              }))
            }
            svgRef={svgRef}
            soloCdn={soloCdn}
          />
        </div>
        <div className={tab === "inspector" ? "show" : ""}>
          <InspectorPanel
            node={selected}
            onReping={(node) => void probeHost(node.ip || node.hostname || "")}
            onTraceroute={(node) => void tracerouteNode(node)}
            onPdu={simulatePdu}
          />
        </div>
      </div>

      <div className="statusbar">
        <span>
          <b>IP Local:</b>{" "}
          {topology.origin === "demo"
            ? `ejemplo ${topology.nodes.find((n) => n.id === "local")?.ip || ""}`.trim()
            : context?.localIpGuess || topology.nodes.find((n) => n.id === "local")?.ip || "n/d"}
        </span>
        <span>
          <b>IP Pública:</b> {context?.publicIp || "n/d"}
        </span>
        <span>
          <b>Operadora:</b> {context?.isp || context?.org || "n/d"}
        </span>
        <span>
          <b>Hosts activos:</b> {activos}
        </span>
        <span>
          <b>Latencia promedio:</b> {avg !== null ? `${avg.toFixed(1)} ms` : "n/d"}
        </span>
        <span>
          <b>Modo:</b> {topology.scanMode}
        </span>
        <span>
          <b>Agente:</b> {agentConnected ? "conectado" : "desconectado"}
        </span>
      </div>

      <CliDrawer open={cliOpen} lines={logs} onToggle={() => setCliOpen((v) => !v)} onCommand={(cmd) => void onCommand(cmd)} />

      <nav className="mobile-nav">
        {(
          [
            ["mapa", "Mapa"],
            ["escaneo", "Escaneo"],
            ["agente", "Agente"],
            ["importar", "Importar"],
            ["inspector", "Inspector"],
          ] as [MobileTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            className={`tab ${tab === id ? "active" : ""}`}
            type="button"
            onClick={() => {
              setTab(id);
              if (id === "escaneo" || id === "agente" || id === "importar") setSide(id);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
