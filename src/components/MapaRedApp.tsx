"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActualizacionPanel, type EstadoActualizacionVista } from "@/components/ActualizacionPanel";
import { AgentPanel } from "@/components/AgentPanel";
import { CliDrawer } from "@/components/CliDrawer";
import { DiagnosticoPanel } from "@/components/DiagnosticoPanel";
import { DiagnosticoVista } from "@/components/DiagnosticoVista";
import { DominiosPanel } from "@/components/DominiosPanel";
import { DominiosVista } from "@/components/DominiosVista";
import { HistorialPanel } from "@/components/HistorialPanel";
import { ImportPanel } from "@/components/ImportPanel";
import { InicioDashboard } from "@/components/InicioDashboard";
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
import { fichaDesdeTopologia, fusionarFicha, objetivoFicha, type FichaHost } from "@/lib/ficha";
import { classifyAddress, expandCidr, ipv4EnCidr, isIpv4, normalizeTarget, parseCidr } from "@/lib/ip";
import { urlAgenteLocal } from "@/lib/local-host";
import { applyLayout } from "@/lib/layouts";
import type { DiagnosticoConexion, RedLocalSnapshot } from "@/lib/diagnostico";
import { parseListaDominios } from "@/lib/diagnostico";
import type { EscaneoDominios, VistaEscaneoDominios } from "@/lib/dominios";
import type { ResumenTarea, TareaHistorial } from "@/lib/historial";
import { esDominioEscaneable, normalizarDominio } from "@/lib/dominios";
import { parseNetworkOutput } from "@/lib/parser";
import { uid } from "@/lib/status";
import {
  activePingHosts,
  applyAgentHosts,
  applyDiagnosticoToTopology,
  applyDominiosToTopology,
  applyParsedImport,
  applyProbeToTopology,
  applyRedLocalToTopology,
  averageLatency,
  describeNetwork,
  emptyLiveTopology,
  enriquecerRelacionesServicio,
} from "@/lib/topology";
import { filasDesdeEscaneo, filasDesdeMapa, inventarioExcel, inventarioTxt } from "@/lib/exportar-inventario";
import { TEMA_STORAGE, TEMAS, temaValido } from "@/lib/theme";
import type {
  AgentInfo,
  ClientNetworkContext,
  DeviceNode,
  LayoutMode,
  LogLine,
  PduAnimation,
  ProbeResult,
  TopologyState,
  UiTheme,
} from "@/lib/types";

type MobileTab = "mapa" | "escaneo" | "diagnostico" | "dominios" | "historial" | "actualizar" | "agente" | "importar" | "inspector";
type SideTab = "escaneo" | "diagnostico" | "dominios" | "historial" | "actualizar" | "agente" | "importar";

function logLine(level: LogLine["level"], text: string): LogLine {
  return { id: uid("log"), ts: Date.now(), level, text };
}

export function MapaRedApp() {
  const [topology, setTopology] = useState<TopologyState>(() => emptyLiveTopology());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inicio, setInicio] = useState(true);
  const [inspectorAbierto, setInspectorAbierto] = useState(true);
  const [ficha, setFicha] = useState<FichaHost | null>(null);
  const fichaSeq = useRef(0);
  const [layout, setLayout] = useState<LayoutMode>("jerarquico");
  const [vistaTick, setVistaTick] = useState(0);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [cliOpen, setCliOpen] = useState(true);
  const [tab, setTab] = useState<MobileTab>("mapa");
  const [side, setSide] = useState<SideTab>("escaneo");
  const [diagDominios, setDiagDominios] = useState("www.cloudflare.com");
  const [diagTraceroute, setDiagTraceroute] = useState("www.cloudflare.com");
  const [diagAutorizado, setDiagAutorizado] = useState(false);
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagError, setDiagError] = useState("");
  const [diagReport, setDiagReport] = useState<DiagnosticoConexion | null>(null);
  const [scanDominio, setScanDominio] = useState("cloudflare.com");
  const [scanDominioAutorizado, setScanDominioAutorizado] = useState(false);
  const [scanDominioRunning, setScanDominioRunning] = useState(false);
  const [scanDominioError, setScanDominioError] = useState("");
  const [scanDominioReport, setScanDominioReport] = useState<EscaneoDominios | null>(null);
  const [scanDominioProgreso, setScanDominioProgreso] = useState("");
  const [preguntaTiempo, setPreguntaTiempo] = useState<"inicio" | "vencido" | null>(null);
  const scanDominioJobRef = useRef<string | null>(null);
  const viendoHistorialRef = useRef(false);
  const cargarHistorialRef = useRef<() => Promise<void>>(async () => undefined);
  const [historial, setHistorial] = useState<ResumenTarea[]>([]);
  const [historialError, setHistorialError] = useState("");
  const [historialCargando, setHistorialCargando] = useState(false);
  const [tareaHistorialId, setTareaHistorialId] = useState<string | null>(null);
  const [actualizacion, setActualizacion] = useState<EstadoActualizacionVista | null>(null);
  const [actualizacionError, setActualizacionError] = useState("");
  const [actualizacionOcupada, setActualizacionOcupada] = useState(false);
  const [cidr, setCidr] = useState("192.168.0.0/24");
  const [customHost, setCustomHost] = useState("8.8.8.8");
  const [context, setContext] = useState<ClientNetworkContext | null>(null);
  const [redLocal, setRedLocal] = useState<RedLocalSnapshot | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressText, setProgressText] = useState("");
  const cancelRef = useRef(false);
  const sesionRef = useRef(0);
  const [agentUrl, setAgentUrl] = useState(DEFAULT_AGENT_URL);
  const [agentConnected, setAgentConnected] = useState(false);
  const [agentMeta, setAgentMeta] = useState<AgentInfo | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const [importText, setImportText] = useState("");
  const [importSummary, setImportSummary] = useState("");
  const [pdu, setPdu] = useState<PduAnimation | null>(null);
  const [soloCdn, setSoloCdn] = useState(false);
  const [mostrarRelaciones, setMostrarRelaciones] = useState(true);
  const [tema, setTema] = useState<UiTheme>("negro");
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
      const enriched = enriquecerRelacionesServicio(next);
      const laid = { ...enriched, nodes: applyLayout(enriched.nodes, enriched.links, mode) };
      topoRef.current = laid;
      setTopology(laid);
    },
    [layout],
  );

  const liveBase = useCallback(() => {
    const current = topoRef.current;
    return current.origin === "demo" ? emptyLiveTopology(context) : current;
  }, [context]);

  const cargarHistorial = useCallback(async () => {
    setHistorialCargando(true);
    setHistorialError("");
    try {
      const data = await fetchJson<{ tareas: ResumenTarea[] }>("/api/historial");
      setHistorial(data.tareas || []);
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo leer el historial.";
      setHistorialError(message);
    } finally {
      setHistorialCargando(false);
    }
  }, []);
  cargarHistorialRef.current = cargarHistorial;

  const guardarTareaLocal = useCallback(
    async (tipo: "escaneo" | "diagnostico", detalle: TopologyState | DiagnosticoConexion) => {
      try {
        await fetchJson<ResumenTarea>("/api/historial", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            tipo === "escaneo" ? { tipo, detalleMapa: detalle } : { tipo, detalleDiagnostico: detalle },
          ),
        });
        void cargarHistorial();
      } catch (error) {
        pushLog("warn", error instanceof Error ? error.message : "No se pudo guardar la tarea en el historial.");
      }
    },
    [cargarHistorial, pushLog],
  );

  const cargarActualizacion = useCallback(async () => {
    try {
      const estado = await fetchJson<EstadoActualizacionVista>("/api/actualizacion");
      setActualizacion(estado);
      setActualizacionError("");
    } catch (error) {
      setActualizacionError(error instanceof Error ? error.message : "No se pudo leer la actualización.");
    }
  }, []);

  const pedirCodigoGithub = useCallback(async () => {
    setActualizacionOcupada(true);
    try {
      const estado = await fetchJson<EstadoActualizacionVista>("/api/actualizacion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "login" }),
      });
      setActualizacion(estado);
      setActualizacionError("");
      if (estado.codigo) pushLog("info", `Código de GitHub: ${estado.codigo}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo pedir el código de GitHub.";
      setActualizacionError(message);
      pushLog("error", message);
    } finally {
      setActualizacionOcupada(false);
    }
  }, [pushLog]);

  const revisarActualizacion = useCallback(async () => {
    setActualizacionOcupada(true);
    try {
      const estado = await fetchJson<EstadoActualizacionVista>("/api/actualizacion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "revisar" }),
      });
      setActualizacion(estado);
      setActualizacionError("");
      pushLog("ok", "Se revisó el repositorio de actualización.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo revisar la actualización.";
      setActualizacionError(message);
      pushLog("error", message);
    } finally {
      setActualizacionOcupada(false);
    }
  }, [pushLog]);

  const abrirActualizacion = useCallback(() => {
    setInicio(false);
    setSide("actualizar");
    setTab("actualizar");
    void cargarActualizacion();
  }, [cargarActualizacion]);

  const abrirHistorial = useCallback(() => {
    setInicio(false);
    setSide("historial");
    setTab("historial");
    void cargarHistorial();
  }, [cargarHistorial]);

  useEffect(() => {
    if (tab !== "actualizar" && side !== "actualizar") return;
    void cargarActualizacion();
    const timer = window.setInterval(() => void cargarActualizacion(), 2500);
    return () => window.clearInterval(timer);
  }, [tab, side, cargarActualizacion]);

  const abrirTarea = useCallback(
    async (id: string) => {
      try {
        const tarea = await fetchJson<TareaHistorial>(`/api/historial?id=${encodeURIComponent(id)}`);
        setTareaHistorialId(tarea.id);
        setInicio(false);
        setSide("historial");
        setScanDominioError("");
        setDiagError("");
        if (tarea.tipo === "dominios") {
          const report = tarea.detalleDominios;
          if (!report) throw new Error(tarea.error || "Esa tarea de dominios no tiene informe.");
          viendoHistorialRef.current = scanDominioJobRef.current !== tarea.id;
          setScanDominio(report.entrada || report.apex);
          setScanDominioReport(report);
          const mapa = applyDominiosToTopology(report, context);
          if (mapa.nodes.length > 12) {
            setLayout("legible");
            setMostrarRelaciones(true);
            applyTopo(mapa, "legible");
          } else {
            applyTopo(mapa);
          }
          setTab("dominios");
          pushLog("ok", `Historial: se abrió el escaneo de ${report.apex}.`);
          return;
        }
        viendoHistorialRef.current = true;
        if (tarea.tipo === "diagnostico") {
          const report = tarea.detalleDiagnostico;
          if (!report) throw new Error(tarea.error || "Esa tarea de diagnóstico no tiene informe.");
          setDiagReport(report);
          applyTopo(applyDiagnosticoToTopology(report, context));
          setTab("diagnostico");
          pushLog("ok", "Historial: se abrió el diagnóstico de mi conexión.");
          return;
        }
        const mapa = tarea.detalleMapa;
        if (!mapa) throw new Error(tarea.error || "Esa tarea de escaneo no tiene mapa.");
        applyTopo(mapa);
        setTab("mapa");
        setInspectorAbierto(true);
        pushLog("ok", `Historial: se abrió ${mapa.title}.`);
      } catch (error) {
        const message = error instanceof Error ? error.message : "No se pudo abrir la tarea.";
        setHistorialError(message);
        pushLog("error", message);
      }
    },
    [applyTopo, context, pushLog],
  );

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

  const loadRedLocal = useCallback(async () => {
    try {
      const local = await fetchJson<RedLocalSnapshot>("/api/red-local");
      setRedLocal(local);
      if (local.cidrSugerido) {
        setCidr((current) => (current === "192.168.0.0/24" ? local.cidrSugerido! : current));
      }
      setContext((prev) =>
        prev
          ? {
              ...prev,
              localIpGuess: local.interfazActiva?.ipv4 || prev.localIpGuess,
              localIpMethod: local.interfazActiva?.ipv4 ? "Sistema operativo de este equipo" : prev.localIpMethod,
            }
          : prev,
      );
      pushLog(
        "ok",
        `Red local: ${local.interfazActiva?.ipv4 || "sin IP"} · gw ${local.puertaEnlace || "n/d"} · DNS ${local.dnsConfigurados.join(", ") || "n/d"} · CIDR ${local.cidrSugerido || "n/d"}`,
      );
      return local;
    } catch (error) {
      pushLog("warn", error instanceof Error ? error.message : "No se pudo leer la red local de este equipo.");
      return null;
    }
  }, [pushLog]);

  useEffect(() => {
    const guardado = temaValido(window.localStorage.getItem(TEMA_STORAGE));
    setTema(guardado);
    document.documentElement.setAttribute("data-theme", guardado);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", tema);
    window.localStorage.setItem(TEMA_STORAGE, tema);
  }, [tema]);

  useEffect(() => {
    setLogs([
      logLine("info", "Mapa de Red listo. El inicio muestra cómo funciona el software. Los ejemplos son demostraciones."),
      logLine("info", "Escriba help en la consola. El navegador no envía ICMP ni ARP; use el agente local para la LAN."),
    ]);
    void (async () => {
      await detectContext();
      await loadRedLocal();
      await connectAgent(true);
    })();
    // solo al montar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inspeccionarNodo = useCallback(
    async (id: string | null) => {
      setSelectedId(id);
      if (id) setInspectorAbierto(true);
      if (id && typeof window !== "undefined" && window.matchMedia("(max-width: 980px)").matches) {
        setTab("inspector");
      }
      if (!id) {
        setFicha(null);
        return;
      }
      const node = topoRef.current.nodes.find((item) => item.id === id);
      if (!node) {
        setFicha(null);
        return;
      }
      const base = fichaDesdeTopologia(node, topoRef.current, redLocal, context);
      const target = objetivoFicha(node);
      setFicha(target ? { ...base, cargando: true } : base);
      if (!target) return;
      const seq = ++fichaSeq.current;
      pushLog("cmd", `Ficha de ${node.label} · ${target}`);
      try {
        const remota = await fetchJson<Partial<FichaHost>>("/api/ficha", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target }),
        });
        if (seq !== fichaSeq.current) return;
        setFicha(fusionarFicha(base, remota));
        pushLog(
          "ok",
          `Ficha ${node.label}: ${remota.tls?.usaTls ? `TLS ${remota.tls.version || "sí"}` : "sin TLS en 443"} · ${remota.cdn?.label || "CDN sin dato"}`,
        );
      } catch (error) {
        if (seq !== fichaSeq.current) return;
        setFicha({
          ...base,
          cargando: false,
          error: error instanceof Error ? error.message : "No se pudo completar la ficha en vivo.",
        });
      }
    },
    [context, pushLog, redLocal],
  );

  useEffect(() => {
    void inspeccionarNodo(selectedId);
    // Solo al cambiar de nodo; el arrastre no debe relanzar la sonda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const node = topoRef.current.nodes.find((item) => item.id === selectedId);
    if (!node || objetivoFicha(node)) return;
    setFicha(fichaDesdeTopologia(node, topoRef.current, redLocal, context));
  }, [context, redLocal, selectedId]);

  const probeHost = useCallback(
    async (raw: string) => {
      const target = normalizeTarget(raw);
      if (!target) {
        pushLog("warn", "Indique un host o una IP.");
        return;
      }
      setInicio(false);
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

  const marcarMixto = (next: TopologyState): TopologyState => ({
    ...next,
    origin: next.origin === "demo" ? "vivo" : next.origin === "agente" ? "mixto" : next.origin,
    title: "Escaneo de LAN, DNS e Internet",
    scanMode: "Mixto",
  });

  const enriquecerCaminoPublico = useCallback(
    async (base: TopologyState, local: RedLocalSnapshot | null) => {
      const destinos = [
        ...(local?.dnsConfigurados ?? []),
        "1.1.1.1",
        "8.8.8.8",
        "www.cloudflare.com",
        "dns.google",
      ].filter((item, index, list) => item && list.indexOf(item) === index);
      let live = base;
      setProgressText("Comprobando DNS del proveedor y destinos públicos con CDN…");
      pushLog("info", `Salida por el proveedor: ${destinos.join(", ")}`);
      for (const target of destinos.slice(0, 8)) {
        if (cancelRef.current) break;
        try {
          const backend = await fetchJson<ProbeResult>("/api/sonda", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ target }),
          });
          live = applyProbeToTopology(live, backend);
          pushLog(backend.reachable ? "ok" : "warn", `${target}: ${backend.detail}`);
          pushLog(backend.cdn?.detected ? "ok" : "info", `${target}: ${describeCdn(backend.cdn)}`);
        } catch (error) {
          pushLog("warn", `${target}: ${error instanceof Error ? error.message : "sin sonda pública"}`);
        }
        applyTopo(marcarMixto(live));
      }
      return live;
    },
    [applyTopo, pushLog],
  );

  const scanCidr = useCallback(async (overrideCidr?: string) => {
    cancelRef.current = false;
    setInicio(false);
    setScanning(true);
    setProgress(0);
    setProgressText("Leyendo la red local de este equipo…");

    const local = (await loadRedLocal()) || redLocal;
    let range = overrideCidr || cidr;
    const localIp = local?.interfazActiva?.ipv4;
    if (
      !overrideCidr &&
      local?.cidrSugerido &&
      localIp &&
      range === "192.168.0.0/24" &&
      !ipv4EnCidr(localIp, range)
    ) {
      pushLog("warn", `El rango por defecto 192.168.0.0/24 no es la LAN de este equipo (${localIp}). Se usa ${local.cidrSugerido}.`);
      range = local.cidrSugerido;
      setCidr(range);
    }
    if (overrideCidr) setCidr(overrideCidr);

    const parsed = parseCidr(range);
    if (!parsed) {
      pushLog("error", "CIDR inválido. Ejemplo: 10.0.0.0/24");
      setScanning(false);
      return;
    }

    pushLog("cmd", `scan ${range}`);
    const ctx: ClientNetworkContext | null = context
      ? {
          ...context,
          localIpGuess: localIp || context.localIpGuess,
          localIpMethod: localIp ? "Sistema operativo de este equipo" : context.localIpMethod,
        }
      : localIp
        ? { source: "red-local", localIpGuess: localIp, localIpMethod: "Sistema operativo de este equipo" }
        : context;
    let live = applyRedLocalToTopology(emptyLiveTopology(ctx), local ?? {});
    applyTopo(marcarMixto(live));

    let agentOk = agentConnected;
    let meta = agentMeta;
    if (!agentOk) {
      try {
        await pingAgent(agentUrl);
        meta = await agentInfo(agentUrl);
        agentOk = true;
        setAgentConnected(true);
        setAgentMeta(meta);
        pushLog("ok", `Agente reconectado para el escaneo: ${meta.hostname} · gw ${meta.puertaEnlace || "n/d"}`);
      } catch {
        pushLog("warn", "Agente local no disponible. La LAN se verá solo si algún equipo responde HTTP. DNS y destinos públicos sí se comprueban.");
      }
    }

    const gateway = local?.puertaEnlace || local?.interfazActiva?.puertaEnlace || meta?.puertaEnlace;
    if (gateway) {
      if (agentOk) {
        try {
          const pingGw = await agentPing(agentUrl, gateway);
          live = applyAgentHosts(live, [pingGw], { localIp: localIp || meta?.ipsLocales?.[0], gateway, origin: "agente" });
          pushLog(pingGw.vivo ? "ok" : "warn", `Puerta de enlace ${gateway}: ${pingGw.vivo ? `${pingGw.rttMs ?? "?"} ms` : "sin respuesta ICMP"}`);
        } catch (error) {
          pushLog("warn", error instanceof Error ? error.message : "No se pudo pingar la puerta de enlace.");
        }
      } else {
        const httpGw = await browserHttpProbe(gateway);
        if (httpGw.reachable) live = applyProbeToTopology(live, httpGw);
        pushLog(httpGw.reachable ? "ok" : "warn", `Puerta de enlace ${gateway}: ${httpGw.detail}`);
      }
      applyTopo(marcarMixto(live));
    }

    live = await enriquecerCaminoPublico(live, local);
    applyTopo(marcarMixto(live));

    if (agentOk) {
      try {
        setProgressText("El agente local está haciendo ICMP/ARP/TCP reales en la LAN…");
        const result = await agentScan(agentUrl, range, (text) => pushLog("info", text));
        live = applyAgentHosts(live, result.hosts, {
          localIp: result.ipsLocales?.[0] || localIp || meta?.ipsLocales?.[0],
          gateway: result.puertaEnlace || gateway || meta?.puertaEnlace,
          origin: "agente",
        });
        live = applyRedLocalToTopology(live, local ?? {});
        applyTopo(marcarMixto(live));
        pushLog("ok", `Agente: ${result.hosts.length} hosts vivos de ${parsed.size} direcciones en ${range}.`);
      } catch (error) {
        pushLog("error", error instanceof Error ? error.message : "El barrido del agente falló.");
      }
      setScanning(false);
      setProgress(1);
      void guardarTareaLocal("escaneo", topoRef.current);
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
      applyTopo(marcarMixto(live));
    }
    const found = live.nodes.filter((n) => n.ping?.method === "http-navegador" && n.ping.reachable).length;
    pushLog("info", `Barrido web terminado. Hosts con HTTP visible: ${found}. DNS y destinos públicos ya están en el mapa.`);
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
      applyTopo(marcarMixto(live));
    }
    setScanning(false);
    void guardarTareaLocal("escaneo", topoRef.current);
  }, [
    agentConnected,
    agentMeta,
    agentUrl,
    applyTopo,
    cidr,
    context,
    enriquecerCaminoPublico,
    guardarTareaLocal,
    loadRedLocal,
    pushLog,
    redLocal,
  ]);

  const connectAgent = useCallback(async (silent = false) => {
    if (!urlAgenteLocal(agentUrl)) {
      setAgentConnected(false);
      if (!silent) pushLog("error", "La URL del agente debe ser localhost, 127.0.0.1 o ::1.");
      return;
    }
    if (!silent) setAgentBusy(true);
    if (!silent) pushLog("cmd", `Conectando agente en ${agentUrl}`);
    try {
      await pingAgent(agentUrl);
      const info = await agentInfo(agentUrl);
      setAgentConnected(true);
      setAgentMeta(info);
      pushLog("ok", `Agente conectado: ${info.hostname} · ${info.ipsLocales?.join(", ") || "sin IP"} · gw ${info.puertaEnlace || "n/d"}`);
      if (!silent) {
        const base = liveBase();
        applyTopo(
          applyAgentHosts(base, [], {
            localIp: info.ipsLocales?.[0],
            gateway: info.puertaEnlace,
            origin: "agente",
          }),
        );
      }
    } catch (error) {
      setAgentConnected(false);
      if (silent) return;
      const detalle = error instanceof Error ? error.message : "";
      const httpsBloquea =
        typeof window !== "undefined" && window.location.protocol === "https:" && window.location.hostname !== "localhost";
      pushLog(
        "error",
        httpsBloquea
          ? `No se pudo conectar al agente. ${detalle} Esta página está en HTTPS y el navegador bloquea http://localhost.`
          : `No se pudo conectar al agente. ${detalle} El agente no está en ejecución en ${agentUrl}. En Windows ejecute: py -3 public\\agente\\agente_local.py`,
      );
    } finally {
      if (!silent) setAgentBusy(false);
    }
  }, [agentUrl, applyTopo, liveBase, pushLog]);

  const readArp = useCallback(async () => {
    setAgentBusy(true);
    try {
      if (!urlAgenteLocal(agentUrl)) throw new Error("La URL del agente debe ser local.");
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

  const runDiagnostico = useCallback(async () => {
    const sesion = sesionRef.current;
    setDiagRunning(true);
    viendoHistorialRef.current = false;
    setTareaHistorialId(null);
    setDiagError("");
    setInicio(false);
    setTab("diagnostico");
    setSide("diagnostico");
    pushLog("cmd", "diagnostico de mi conexión");
    try {
      const dominios = parseListaDominios(diagDominios);
      const report = await fetchJson<DiagnosticoConexion>("/api/diagnostico", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dominios,
          traceroute: diagTraceroute,
          autorizacionConfirmada: diagAutorizado,
          alcance: dominios,
        }),
      });
      if (sesion !== sesionRef.current) return;
      setDiagReport(report);
      applyTopo(applyDiagnosticoToTopology(report, context));
      void guardarTareaLocal("diagnostico", report);
      pushLog(
        "ok",
        `Diagnóstico listo. IP pública ${report.salida.ipPublica || "n/d"} · Wi-Fi ${report.equipo.wifi.ssid || "n/d"} · sondas ${report.sondas.length}. El mapa ya tiene puerta de enlace, DNS, saltos y destinos.`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "El diagnóstico falló.";
      setDiagError(message);
      pushLog("error", message);
    } finally {
      setDiagRunning(false);
    }
  }, [applyTopo, context, diagAutorizado, diagDominios, diagTraceroute, guardarTareaLocal, pushLog]);

  const exportDiagnostico = () => {
    if (!diagReport) return;
    const blob = new Blob([JSON.stringify(diagReport, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "diagnostico-conexion.json";
    a.click();
    URL.revokeObjectURL(url);
    pushLog("ok", "Informe de diagnóstico exportado.");
  };

  const runEscaneoDominios = useCallback(async (override?: string) => {
    const sesion = sesionRef.current;
    const raw = override || scanDominio;
    if (override) setScanDominio(override);
    const parsed = esDominioEscaneable(raw);
    if (!parsed.ok) {
      setScanDominioError(parsed.motivo || "Dominio no válido.");
      pushLog("warn", parsed.motivo || "Dominio no válido.");
      return;
    }
    setScanDominioRunning(true);
    viendoHistorialRef.current = false;
    setTareaHistorialId(null);
    detenerDominioRef.current = false;
    setScanDominioError("");
    setScanDominioReport(null);
    setScanDominioProgreso("Iniciando el escaneo de dominios…");
    setPreguntaTiempo(scanDominioAutorizado ? "inicio" : null);
    setInicio(false);
    setTab("dominios");
    setSide("dominios");
    pushLog("cmd", `dominios ${normalizarDominio(raw)}`);
    try {
      const inicio = await fetchJson<VistaEscaneoDominios>("/api/dominios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dominio: raw,
          autorizacionConfirmada: scanDominioAutorizado,
        }),
      });
      scanDominioJobRef.current = inicio.id;
      if (detenerDominioRef.current) {
        await fetchJson("/api/dominios", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: inicio.id, accion: "terminar" }),
        });
      }
      let vista = inicio;
      let firmaParcial = "";
      while (vista.estado === "corriendo" || vista.estado === "esperando-extension") {
        if (sesion !== sesionRef.current) {
          const id = scanDominioJobRef.current;
          if (id) {
            void fetchJson("/api/dominios", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ id, accion: "terminar" }),
            }).catch(() => undefined);
          }
          return;
        }
        if (vista.progreso) {
          setScanDominioProgreso(
            `Revisando ${vista.progreso.apexActual} · ${vista.progreso.dominios} dominios · ${vista.progreso.nombres} nombres · ${vista.progreso.asociados} asociados.`,
          );
        }
        if (vista.report && !viendoHistorialRef.current) {
          setScanDominioReport(vista.report);
          const firma = `${vista.report.subdominios.length}:${vista.report.asociados?.length ?? 0}:${vista.report.servidores?.length ?? 0}`;
          if (firma !== firmaParcial) {
            firmaParcial = firma;
            const mapaParcial = applyDominiosToTopology(vista.report, context);
            if (mapaParcial.nodes.length > 12) {
              setLayout("legible");
              setMostrarRelaciones(true);
              applyTopo(mapaParcial, "legible");
            } else {
              applyTopo(mapaParcial);
            }
          }
        }
        if (vista.estado === "esperando-extension") setPreguntaTiempo("vencido");
        if (vista.sinLimiteTiempo) setPreguntaTiempo(null);
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        vista = await fetchJson<VistaEscaneoDominios>(`/api/dominios?id=${encodeURIComponent(inicio.id)}`);
      }
      if (sesion !== sesionRef.current) return;
      if (vista.estado === "error" || !vista.report) {
        throw new Error(vista.error || "El escaneo de dominio falló.");
      }
      const report = vista.report;
      setPreguntaTiempo(null);
      if (!viendoHistorialRef.current) {
        setScanDominioReport(report);
        const mapa = applyDominiosToTopology(report, context);
        if (mapa.nodes.length > 12) {
          setLayout("legible");
          setMostrarRelaciones(true);
          applyTopo(mapa, "legible");
        } else {
          applyTopo(mapa);
        }
      }
      pushLog(
        "ok",
        `Dominio ${report.apex}: ${report.subdominios.length} nombres · ${report.asociados?.length ?? 0} asociados. DNS habitual ${report.fuentes.dnsComun} · CT ${report.fuentes.certificados}. Quedó en el historial.`,
      );
      void cargarHistorialRef.current();
    } catch (error) {
      const message = error instanceof Error ? error.message : "El escaneo de dominio falló.";
      setScanDominioError(message);
      setPreguntaTiempo(null);
      pushLog("error", message);
    } finally {
      if (sesion === sesionRef.current) {
        setScanDominioRunning(false);
        setScanDominioProgreso("");
        scanDominioJobRef.current = null;
      }
    }
  }, [applyTopo, context, pushLog, scanDominio, scanDominioAutorizado]);

  const detenerDominioRef = useRef(false);

  const responderLimiteTiempo = async (accion: "extender" | "mantener" | "terminar") => {
    const id = scanDominioJobRef.current;
    if (accion === "mantener") {
      setPreguntaTiempo(null);
      pushLog("info", "El escaneo de dominios sigue con el límite de una hora.");
      return;
    }
    if (accion === "terminar") detenerDominioRef.current = true;
    if (!id) return;
    try {
      await fetchJson<VistaEscaneoDominios>("/api/dominios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, accion: accion === "extender" ? "extender" : "terminar" }),
      });
      setPreguntaTiempo(null);
      pushLog(
        "info",
        accion === "extender"
          ? "El escaneo de dominios continúa sin límite de tiempo."
          : "El escaneo de dominios se detuvo. El mapa muestra lo hallado hasta ahora.",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo responder el límite de tiempo.";
      setScanDominioError(message);
      pushLog("error", message);
    }
  };

  const descargar = (nombre: string, contenido: string, tipo: string) => {
    const blob = new Blob([contenido], { type: tipo });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombre;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filasInventario = () => (scanDominioReport ? filasDesdeEscaneo(scanDominioReport) : filasDesdeMapa(topology));

  const exportarInventario = (formato: "txt" | "excel") => {
    const filas = filasInventario();
    if (!filas.length) {
      pushLog("warn", "No hay dominios, CDN ni asociados para exportar.");
      return;
    }
    const titulo = scanDominioReport?.apex || topology.title;
    if (formato === "txt") {
      descargar("mapa-red-dominios.txt", inventarioTxt(filas, titulo), "text/plain;charset=utf-8");
      pushLog("ok", "Dominios, CDN y asociados exportados a TXT.");
      return;
    }
    descargar("mapa-red-dominios.xls", inventarioExcel(filas), "application/vnd.ms-excel");
    pushLog("ok", "Dominios, CDN y asociados exportados a Excel.");
  };

  const exportDominios = () => {
    if (!scanDominioReport) return;
    const blob = new Blob([JSON.stringify(scanDominioReport, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "escaneo-dominios.json";
    a.click();
    URL.revokeObjectURL(url);
    pushLog("ok", "Informe de dominios exportado.");
  };

  const parseImport = useCallback(() => {
    const parsed = parseNetworkOutput(importText);
    setImportSummary(`${parsed.rawSummary}. ${parsed.notes.join(" ")}`);
    applyTopo(applyParsedImport(liveBase(), parsed));
    setInicio(false);
    pushLog("ok", `Importación: ${parsed.rawSummary}`);
    parsed.notes.forEach((note) => pushLog("info", note));
    setTab("mapa");
  }, [applyTopo, importText, liveBase, pushLog]);

  const loadDemo = (kind: "wifi" | "movil") => {
    const demo = kind === "wifi" ? DEMO_WIFI : DEMO_MOVIL;
    applyTopo(demo);
    setInicio(false);
    setSelectedId(demo.nodes[0]?.id ?? null);
    setInspectorAbierto(true);
    setTab("mapa");
    pushLog("warn", `Modo Demo / Ejemplo: ${demo.title}. Los datos son ilustrativos y están marcados como demo.`);
  };

  const nuevoEscaneo = () => {
    sesionRef.current += 1;
    cancelRef.current = true;
    const trabajoDominios = scanDominioJobRef.current;
    if (trabajoDominios) {
      void fetchJson("/api/dominios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: trabajoDominios, accion: "terminar" }),
      }).catch(() => undefined);
      scanDominioJobRef.current = null;
    }
    setScanning(false);
    setScanDominioRunning(false);
    viendoHistorialRef.current = false;
    setTareaHistorialId(null);
    setPreguntaTiempo(null);
    setScanDominioProgreso("");
    setDiagRunning(false);
    setScanDominioReport(null);
    setDiagReport(null);
    setScanDominioError("");
    setDiagError("");
    setSelectedId(null);
    setFicha(null);
    setPdu(null);
    setInicio(false);
    setInspectorAbierto(true);
    setLayout("jerarquico");
    applyTopo(emptyLiveTopology(context), "jerarquico");
    setSide("escaneo");
    setTab("escaneo");
    pushLog("info", "Nuevo escaneo: el mapa quedó vacío y listo para escanear.");
  };

  const relayout = (mode: LayoutMode) => {
    setLayout(mode);
    setVistaTick((value) => value + 1);
    setTopology((prev) => {
      const next = { ...prev, nodes: applyLayout(prev.nodes, prev.links, mode) };
      topoRef.current = next;
      return next;
    });
  };

  const ordenarMapa = () => {
    setLayout("legible");
    setVistaTick((value) => value + 1);
    setMostrarRelaciones(true);
    applyTopo(topoRef.current, "legible");
    pushLog("info", "Mapa ordenado: camino a la izquierda, hosts en grilla, concentradores debajo y relaciones visibles.");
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
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#000000";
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
          "Comandos: help, ping <host>, cdn <dominio>, scan <cidr>, traceroute <host>, contexto, diagnostico, dominios <dominio>, demo wifi, demo movil, export json, export png, clear. El diagnóstico y el escáner de dominios no prueban payloads ni evaden firewall o WAF.",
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
      case "diagnostico":
      case "diagnóstico":
        await runDiagnostico();
        break;
      case "dominios":
      case "dominio":
        if (!arg) pushLog("warn", "Uso: dominios cloudflare.com");
        else await runEscaneoDominios(arg);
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

  const diagnosticoActivo = tab === "diagnostico";
  const dominiosActivo = tab === "dominios";
  const informeActivo = diagnosticoActivo || dominiosActivo;
  const inspectorVisible = inspectorAbierto && !informeActivo && !inicio;
  const bannerClass = inicio ? "banner" : informeActivo ? "banner warn" : topology.origin === "demo" ? "banner demo" : "banner vivo";
  const bannerText = inicio
    ? "INICIO — Así funciona Mapa de Red. Los ejemplos son demostraciones y no representan su red."
    : diagnosticoActivo
    ? "DIAGNÓSTICO DE MI CONEXIÓN — Solo este equipo y destinos públicos o autorizados. Visible desde mi equipo no significa autorizado para acceder. Sin payloads ni evasión de firewall o WAF."
    : dominiosActivo
      ? "ESCÁNER DE DOMINIOS — Solo dominios públicos autorizados. Hasta 2000 dominios y una hora, extensible sin límite. DNS, certificados públicos y GET/HEAD."
      : tab === "actualizar"
        ? "ACTUALIZACIÓN — El código de GitHub aparece en el panel para crear el repositorio que el actualizador escucha."
        : tab === "historial"
        ? "HISTORIAL — Elija una tarea terminada para analizar sus dominios, CDN, asociados, IPs y el mapa."
        : topology.origin === "demo"
          ? `MODO DEMO / EJEMPLO — ${topology.title}. Los equipos, latencias y PDU son ilustrativos para explorar el mapa. No son un escaneo de su red.`
          : `DATOS EN VIVO / IMPORTADOS — ${topology.title}. Cada latencia indica su método real (HTTP del navegador, backend o agente).`;

  const panelKey =
    side === "actualizar" || tab === "actualizar"
      ? "actualizar"
      : side === "historial" || tab === "historial"
        ? "historial"
        : tab === "agente" || tab === "importar" || tab === "escaneo" || tab === "diagnostico" || tab === "dominios"
          ? tab
          : side;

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
    if (panelKey === "diagnostico") {
      return (
        <DiagnosticoPanel
          dominios={diagDominios}
          traceroute={diagTraceroute}
          autorizado={diagAutorizado}
          running={diagRunning}
          error={diagError}
          onDominios={setDiagDominios}
          onTraceroute={setDiagTraceroute}
          onAutorizado={setDiagAutorizado}
          onRun={() => void runDiagnostico()}
        />
      );
    }
    if (panelKey === "actualizar") {
      return (
        <ActualizacionPanel
          estado={actualizacion}
          error={actualizacionError}
          ocupado={actualizacionOcupada}
          onCodigo={() => void pedirCodigoGithub()}
          onRevisar={() => void revisarActualizacion()}
        />
      );
    }
    if (panelKey === "historial") {
      return (
        <HistorialPanel
          tareas={historial}
          activaId={tareaHistorialId}
          cargando={historialCargando}
          error={historialError}
          onActualizar={() => void cargarHistorial()}
          onAbrir={(id) => void abrirTarea(id)}
        />
      );
    }
    if (panelKey === "dominios") {
      return (
        <DominiosPanel
          dominio={scanDominio}
          autorizado={scanDominioAutorizado}
          running={scanDominioRunning}
          error={scanDominioError}
          onDominio={setScanDominio}
          onAutorizado={setScanDominioAutorizado}
          onRun={() => void runEscaneoDominios()}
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
        redLocal={redLocal}
        onCidr={setCidr}
        onCustomHost={setCustomHost}
        onScanCidr={() => void scanCidr()}
        onProbeHost={(host) => void probeHost(host)}
        onDetectContext={() => {
          void detectContext().then(() => loadRedLocal());
        }}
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
    diagDominios,
    diagTraceroute,
    diagAutorizado,
    diagRunning,
    diagError,
    runDiagnostico,
    scanDominio,
    scanDominioAutorizado,
    scanDominioRunning,
    scanDominioError,
    runEscaneoDominios,
    historial,
    tareaHistorialId,
    historialCargando,
    historialError,
    cargarHistorial,
    abrirTarea,
    actualizacion,
    actualizacionError,
    actualizacionOcupada,
    pedirCodigoGithub,
    revisarActualizacion,
    customHost,
    scanning,
    progress,
    progressText,
    context,
    redLocal,
    loadRedLocal,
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
          <div className="logo-mark">MR</div>
          <div>
            <p className="kicker">Consola de topología</p>
            <h1>Mapa de Red</h1>
            <p>Alcance real de Wi-Fi y redes móviles · sondas verificables</p>
          </div>
        </div>
        <div className="toolbar">
          <div className="tool-group">
            <span className="tool-group-label">Sesión</span>
            <button className={`btn ${inicio ? "primary" : ""}`} type="button" onClick={() => setInicio(true)}>
              Inicio
            </button>
            <button className="btn primary" type="button" onClick={nuevoEscaneo}>
              Nuevo escaneo
            </button>
            <button className={`btn ${side === "historial" || tab === "historial" ? "primary" : ""}`} type="button" onClick={abrirHistorial}>
              Historial
            </button>
            <button className={`btn ${side === "actualizar" || tab === "actualizar" ? "primary" : ""}`} type="button" onClick={abrirActualizacion}>
              Actualizar
            </button>
          </div>
          <div className="tool-group">
            <span className="tool-group-label">Vista</span>
            <button className={`chip ${layout === "jerarquico" ? "active" : ""}`} type="button" onClick={() => relayout("jerarquico")}>
              Jerárquico
            </button>
            <button className={`chip ${layout === "estrella" ? "active" : ""}`} type="button" onClick={() => relayout("estrella")}>
              Estrella
            </button>
            <button className={`chip ${layout === "traceroute" ? "active" : ""}`} type="button" onClick={() => relayout("traceroute")}>
              Traceroute
            </button>
            <button className={`chip ${layout === "legible" ? "active" : ""}`} type="button" onClick={ordenarMapa}>
              Ordenar
            </button>
            <button className={`chip ${soloCdn ? "active" : ""}`} type="button" onClick={() => setSoloCdn((value) => !value)}>
              {soloCdn ? "Toda la red" : "CDN"}
            </button>
            <button
              className={`chip ${mostrarRelaciones ? "active" : ""}`}
              type="button"
              onClick={() => setMostrarRelaciones((value) => !value)}
            >
              Relaciones
            </button>
          </div>
          <label className="theme-field">
            <span>Colores</span>
            <select value={tema} onChange={(event) => setTema(temaValido(event.target.value))} title="Cambiar colores de la interfaz">
              {TEMAS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <div className="tool-group">
            <span className="tool-group-label">Exportar</span>
            <button className="btn" type="button" onClick={exportJson}>
              JSON
            </button>
            <button className="btn" type="button" onClick={() => void exportPng()}>
              PNG
            </button>
            <button className="btn" type="button" onClick={() => exportarInventario("txt")}>
              TXT
            </button>
            <button className="btn" type="button" onClick={() => exportarInventario("excel")}>
              Excel
            </button>
          </div>
        </div>
      </header>

      <div className={bannerClass}>{bannerText}</div>

      {(scanDominioRunning || preguntaTiempo) && (
        <aside className="banner-esquina" role="dialog" aria-labelledby="pregunta-tiempo-titulo">
          <p id="pregunta-tiempo-titulo">
            {preguntaTiempo === "vencido"
              ? "El escaneo de dominios llegó al límite de una hora y todavía quedan hosts por revisar. ¿Continuar sin límite de tiempo?"
              : preguntaTiempo === "inicio"
                ? "El escaneo de dominios tiene un tope de 2000 dominios y un límite de una hora. ¿Extenderlo sin límite de tiempo?"
                : "El escaneo de dominios está en curso."}
          </p>
          <div className="btn-row">
            <button className="btn" type="button" onClick={() => void responderLimiteTiempo("terminar")}>
              Detener escaneo
            </button>
            {preguntaTiempo === "inicio" && (
              <button className="btn" type="button" onClick={() => void responderLimiteTiempo("mantener")}>
                Mantener 1 hora
              </button>
            )}
            {(preguntaTiempo === "inicio" || preguntaTiempo === "vencido") && (
              <button className="btn primary" type="button" onClick={() => void responderLimiteTiempo("extender")}>
                Sin límite de tiempo
              </button>
            )}
          </div>
        </aside>
      )}

      <div className={`workspace ${informeActivo ? "diag-mode" : ""} ${!inspectorVisible ? "sin-inspector" : ""}`}>
        <div className={`side-column ${tab === "escaneo" || tab === "diagnostico" || tab === "dominios" || tab === "historial" || tab === "actualizar" || tab === "agente" || tab === "importar" ? "show" : ""}`}>
          <div className="side-tabs">
            {(
              [
                ["escaneo", "Escaneo"],
                ["diagnostico", "Diagnóstico"],
                ["dominios", "Dominios"],
                ["historial", "Historial"],
                ["actualizar", "Actualizar"],
                ["agente", "Agente"],
                ["importar", "Importar"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                className={`tab ${panelKey === id ? "active" : ""}`}
                type="button"
                onClick={() => {
                  setInicio(false);
                  setSide(id);
                  if (id === "historial") {
                    setTab("historial");
                    void cargarHistorial();
                  } else if (id === "actualizar") {
                    setTab("actualizar");
                    void cargarActualizacion();
                  } else if (id === "diagnostico" || id === "dominios") setTab(id);
                  else if (tab === "diagnostico" || tab === "dominios" || tab === "historial" || tab === "actualizar") setTab("mapa");
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {leftPanel}
        </div>
        <div className={inicio || tab === "mapa" || tab === "diagnostico" || tab === "dominios" || tab === "historial" || tab === "actualizar" ? "show" : ""}>
          {inicio ? (
            <InicioDashboard
              onEjemplo={loadDemo}
              onEscanear={nuevoEscaneo}
              onDiagnostico={() => {
                setInicio(false);
                setSide("diagnostico");
                setTab("diagnostico");
              }}
              onDominios={() => {
                setInicio(false);
                setSide("dominios");
                setTab("dominios");
              }}
            />
          ) : tab === "diagnostico" ? (
            <DiagnosticoVista
              report={diagReport}
              running={diagRunning}
              onExport={exportDiagnostico}
              onShowMap={() => {
                setTab("mapa");
                setSide("escaneo");
              }}
            />
          ) : tab === "actualizar" ? (
            <section className="diag-report">
              <h2>Repositorio de actualización</h2>
              {actualizacion?.codigo ? (
                <>
                  <p className="muted">Escriba este código en GitHub para autorizar el repositorio:</p>
                  <p className="codigo-github">{actualizacion.codigo}</p>
                  <p>
                    <a href={actualizacion.urlCodigo || "https://github.com/login/device"} target="_blank" rel="noreferrer">
                      https://github.com/login/device
                    </a>
                  </p>
                </>
              ) : (
                <p className="honesty">{actualizacion?.detalleLogin || "Abra el panel Actualizar para ver el código y el repositorio."}</p>
              )}
              <p className="muted">{actualizacion?.repositorio ? `Repositorio: ${actualizacion.repositorio}` : "El repositorio se crea cuando GitHub queda autorizado."}</p>
            </section>
          ) : tab === "historial" ? (
            <section className="diag-report">
              <h2>Historial de tareas</h2>
              <p className="honesty">
                Pulse una tarea de la lista para analizarla. Un escaneo de dominios, como el de Claro, vuelve a mostrar
                nombres, CDN, asociados, servidores y el mapa.
              </p>
            </section>
          ) : tab === "dominios" ? (
            <DominiosVista
              report={scanDominioReport}
              running={scanDominioRunning && (!tareaHistorialId || tareaHistorialId === scanDominioJobRef.current)}
              progreso={scanDominioProgreso}
              onExport={exportDominios}
              onExportTxt={() => exportarInventario("txt")}
              onExportExcel={() => exportarInventario("excel")}
              onShowMap={() => {
                setTab("mapa");
                setSide(tareaHistorialId ? "historial" : "dominios");
              }}
            />
          ) : (
          <TopologyCanvas
            topology={topology}
            selectedId={selectedId}
            pdu={pdu}
            onSelect={(id) => void inspeccionarNodo(id)}
            onMove={(id, x, y) =>
              setTopology((prev) => ({
                ...prev,
                nodes: prev.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
              }))
            }
            svgRef={svgRef}
            soloCdn={soloCdn}
            mostrarRelaciones={mostrarRelaciones}
            tema={tema}
            compacto={layout === "legible" || topology.nodes.length > 14}
            legible={layout === "legible"}
            layoutKey={`${layout}-${vistaTick}-${topology.nodes.length}`}
            onOrdenar={ordenarMapa}
          />
          )}
        </div>
        <div
          className={inspectorVisible && (tab === "inspector" || tab === "mapa") ? "show" : ""}
          style={!inspectorVisible ? { display: "none" } : undefined}
        >
          <InspectorPanel
            node={selected}
            ficha={ficha}
            links={topology.links}
            nodes={topology.nodes}
            onReping={(node) => void probeHost(node.ip || node.hostname || "")}
            onTraceroute={(node) => void tracerouteNode(node)}
            onPdu={simulatePdu}
            onCerrar={() => {
              setInspectorAbierto(false);
              if (tab === "inspector") setTab("mapa");
            }}
          />
        </div>
      </div>

      <div className="statusbar">
        <span className="stat">
          Local <b>
            {topology.origin === "demo"
              ? `ejemplo ${topology.nodes.find((n) => n.id === "local")?.ip || ""}`.trim()
              : topology.nodes.find((n) => n.id === "local")?.ip || context?.localIpGuess || "n/d"}
          </b>
        </span>
        <span className="stat">
          Pública <b>{context?.publicIp || "n/d"}</b>
        </span>
        <span className="stat">
          Operadora <b>{context?.isp || context?.org || "n/d"}</b>
        </span>
        <span className="stat">
          Hosts <b>{activos}</b>
        </span>
        <span className="stat">
          Latencia <b>{avg !== null ? `${avg.toFixed(1)} ms` : "n/d"}</b>
        </span>
        <span className="stat">
          Modo <b>{topology.scanMode}</b>
        </span>
        <span className={`stat ${agentConnected ? "ok" : "warn"}`}>
          Agente <b>{agentConnected ? "conectado" : "desconectado"}</b>
        </span>
      </div>

      <CliDrawer open={cliOpen} lines={logs} onToggle={() => setCliOpen((v) => !v)} onCommand={(cmd) => void onCommand(cmd)} />

      <nav className="mobile-nav">
        {(
          [
            ["mapa", "Mapa"],
            ["escaneo", "Escaneo"],
            ["diagnostico", "Diag."],
            ["dominios", "DNS"],
            ["historial", "Historial"],
            ["actualizar", "Actualizar"],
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
              if (id === "inspector") setInspectorAbierto(true);
              else setInicio(false);
              setTab(id);
              if (id === "historial") void cargarHistorial();
              if (id === "actualizar") void cargarActualizacion();
              if (id === "escaneo" || id === "diagnostico" || id === "dominios" || id === "historial" || id === "actualizar" || id === "agente" || id === "importar") setSide(id);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
