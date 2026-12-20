"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { GlyphShape } from "@/components/DeviceGlyph";
import { fitView } from "@/lib/layouts";
import { formatLatency, statusColor } from "@/lib/status";
import { paletaCanvas } from "@/lib/theme";
import type { DeviceNode, PduAnimation, TopologyLink, TopologyState, UiTheme } from "@/lib/types";

interface Props {
  topology: TopologyState;
  selectedId: string | null;
  pdu: PduAnimation | null;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number) => void;
  svgRef: React.RefObject<SVGSVGElement | null>;
  soloCdn?: boolean;
  mostrarRelaciones?: boolean;
  tema?: UiTheme;
  compacto?: boolean;
  legible?: boolean;
  layoutKey?: string;
  onOrdenar?: () => void;
}

function linkPoints(a: DeviceNode, b: DeviceNode) {
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}

function triangle(x: number, y: number, towardX: number, towardY: number, color: string) {
  const angle = Math.atan2(towardY - y, towardX - x);
  const size = 8;
  const p1 = `${x + Math.cos(angle) * 18},${y + Math.sin(angle) * 18}`;
  const p2 = `${x + Math.cos(angle + 2.5) * size + Math.cos(angle) * 10},${y + Math.sin(angle + 2.5) * size + Math.sin(angle) * 10}`;
  const p3 = `${x + Math.cos(angle - 2.5) * size + Math.cos(angle) * 10},${y + Math.sin(angle - 2.5) * size + Math.sin(angle) * 10}`;
  return <polygon points={`${p1} ${p2} ${p3}`} fill={color} stroke="#000000" strokeWidth="0.6" />;
}

const STRUCTURAL = new Set(["local", "acceso", "nube"]);

function nodoEstructural(id: string): boolean {
  return STRUCTURAL.has(id) || id.startsWith("svc-");
}

function nodoDeCamino(node: DeviceNode): boolean {
  return (
    STRUCTURAL.has(node.id) ||
    node.id === "ont" ||
    node.id === "antena" ||
    node.id === "cgnat" ||
    node.kind === "ont" ||
    node.kind === "router" ||
    node.kind === "cgnat" ||
    node.kind === "nube" ||
    node.kind === "antena"
  );
}

function pareceIp(value: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(value) || value.includes(":");
}

function etiquetaMapa(node: DeviceNode, corta: boolean): string {
  const preferido = node.label || node.hostname || "";
  if (!corta || nodoDeCamino(node) || node.id === "local") {
    return preferido.length > 28 ? `${preferido.slice(0, 27)}…` : preferido;
  }
  const raw = node.hostname || node.label;
  if (pareceIp(raw)) return node.label && !pareceIp(node.label) ? node.label : raw;
  const host = raw.replace(/\.$/, "");
  const parts = host.split(".").filter(Boolean);
  if (parts.length >= 2 && parts.every((part) => /^\d+$/.test(part))) return raw;
  if (parts.length >= 2) return parts[0];
  return host.length > 22 ? `${host.slice(0, 21)}…` : host;
}

export function TopologyCanvas({
  topology,
  selectedId,
  pdu,
  onSelect,
  onMove,
  svgRef,
  soloCdn = false,
  mostrarRelaciones = true,
  tema = "negro",
  compacto = false,
  legible = false,
  layoutKey = "",
  onOrdenar,
}: Props) {
  const denso = compacto || topology.nodes.length > 14;
  const vistaLegible = legible || denso;
  const paleta = paletaCanvas(tema);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [scroll, setScroll] = useState({ left: 0, top: 0 });
  const [marco, setMarco] = useState({ w: 800, h: 500 });
  const drag = useRef<{ mode: "pan" | "node"; id?: string; sx: number; sy: number; ox: number; oy: number } | null>(null);
  const [pduT, setPduT] = useState(0);

  const visibleNodes = useMemo(
    () => topology.nodes.filter((node) => !soloCdn || node.cdn?.detected || nodoEstructural(node.id)),
    [soloCdn, topology.nodes],
  );
  const visibleIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);
  const nodeMap = useMemo(() => new Map(visibleNodes.map((n) => [n.id, n])), [visibleNodes]);
  const mundo = useMemo(() => {
    if (!visibleNodes.length) return { minX: 0, minY: 0, width: marco.w, height: marco.h };
    const minX = Math.min(...visibleNodes.map((node) => node.x)) - 90;
    const minY = Math.min(...visibleNodes.map((node) => node.y)) - 86;
    const maxX = Math.max(...visibleNodes.map((node) => node.x)) + 90;
    const maxY = Math.max(...visibleNodes.map((node) => node.y)) + 96;
    return {
      minX,
      minY,
      width: Math.max(marco.w, (maxX - minX) * scale + 24),
      height: Math.max(marco.h, (maxY - minY) * scale + 64),
    };
  }, [marco.h, marco.w, scale, visibleNodes]);
  const view = {
    x: 12 - mundo.minX * scale - scroll.left,
    y: 52 - mundo.minY * scale - scroll.top,
    scale,
  };

  const encajar = () => {
    const el = wrapRef.current;
    if (!el || el.clientWidth < 40 || el.clientHeight < 40) return;
    const fitted = fitView(visibleNodes, el.clientWidth, el.clientHeight, vistaLegible ? { minScale: 0.45, align: "start" } : undefined);
    setMarco({ w: el.clientWidth, h: el.clientHeight });
    setScale(fitted.scale);
    el.scrollTo({ left: 0, top: 0 });
    setScroll({ left: 0, top: 0 });
  };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const medir = () => {
      if (el.clientWidth < 40 || el.clientHeight < 40) return;
      setMarco({ w: el.clientWidth, h: el.clientHeight });
    };
    encajar();
    const observer = new ResizeObserver(() => {
      medir();
      encajar();
    });
    observer.observe(el);
    return () => observer.disconnect();
    // Solo reencuadra al cambiar de topología, cantidad visible o filtro CDN, no al arrastrar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topology.title, topology.nodes.length, soloCdn, visibleNodes.length, layoutKey, vistaLegible]);

  useEffect(() => {
    if (!pdu) return;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - pdu.startedAt) / pdu.durationMs);
      setPduT(t);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [pdu]);

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - view.x) / view.scale,
      y: (clientY - rect.top - view.y) / view.scale,
    };
  };

  const onPointerDown = (event: React.PointerEvent, nodeId?: string) => {
    (event.target as Element).setPointerCapture?.(event.pointerId);
    if (nodeId) {
      const node = nodeMap.get(nodeId);
      if (!node) return;
      drag.current = { mode: "node", id: nodeId, sx: event.clientX, sy: event.clientY, ox: node.x, oy: node.y };
      onSelect(nodeId);
    } else {
      const el = wrapRef.current;
      drag.current = {
        mode: "pan",
        sx: event.clientX,
        sy: event.clientY,
        ox: el?.scrollLeft ?? 0,
        oy: el?.scrollTop ?? 0,
      };
      onSelect(null);
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const current = drag.current;
    if (!current) return;
    if (current.mode === "pan") {
      const el = wrapRef.current;
      if (!el) return;
      el.scrollLeft = current.ox - (event.clientX - current.sx);
      el.scrollTop = current.oy - (event.clientY - current.sy);
    } else if (current.id) {
      const world = clientToWorld(event.clientX, event.clientY);
      onMove(current.id, world.x, world.y);
    }
  };

  const onPointerUp = () => {
    drag.current = null;
  };

  const fit = () => {
    encajar();
  };

  const pduNodeA = pdu ? nodeMap.get(pdu.fromId) : undefined;
  const pduNodeB = pdu ? nodeMap.get(pdu.toId) : undefined;

  return (
    <div
      className="canvas-wrap"
      ref={wrapRef}
      onScroll={(event) => {
        const el = event.currentTarget;
        setScroll({ left: el.scrollLeft, top: el.scrollTop });
      }}
    >
      <div className="canvas-tools">
        <button className="btn" type="button" onClick={() => setScale((value) => Math.min(2.4, value * 1.15))}>
          Zoom +
        </button>
        <button className="btn" type="button" onClick={() => setScale((value) => Math.max(0.3, value * 0.87))}>
          Zoom −
        </button>
        <button className="btn" type="button" onClick={fit}>
          Ajustar
        </button>
        {onOrdenar && (
          <button className="btn primary" type="button" onClick={onOrdenar}>
            Ordenar
          </button>
        )}
      </div>
      {soloCdn && !topology.nodes.some((node) => node.cdn?.detected) && (
        <p className="muted" style={{ position: "absolute", zIndex: 2, top: 46, left: 8, right: 8 }}>
          Ningún CDN detectado en este mapa. Pruebe `cdn www.cloudflare.com` en la consola.
        </p>
      )}
      <div className="canvas-mundo" style={{ width: mundo.width, height: mundo.height }}>
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        width={marco.w}
        height={marco.h}
        style={{ width: marco.w, height: marco.h, display: "block", position: "sticky", top: 0, left: 0 }}
        onPointerDown={(e) => onPointerDown(e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        <rect width="100%" height="100%" fill="transparent" />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          {topology.links.map((link) => {
            if (!mostrarRelaciones && link.kind === "servicio") return null;
            const a = nodeMap.get(link.from);
            const b = nodeMap.get(link.to);
            if (!a || !b || !visibleIds.has(a.id) || !visibleIds.has(b.id)) return null;
            const tocaSeleccion = selectedId === link.from || selectedId === link.to;
            const enlaceCamino = nodoDeCamino(a) && nodoDeCamino(b);
            const relacionVisible = link.kind === "servicio" && mostrarRelaciones;
            if (vistaLegible && !enlaceCamino && !relacionVisible && !tocaSeleccion) return null;
            return (
              <LinkShape
                key={link.id}
                link={link}
                a={a}
                b={b}
                paleta={paleta}
                compacto={denso}
                tenue={Boolean(vistaLegible && selectedId && !tocaSeleccion && !enlaceCamino)}
              />
            );
          })}
          {visibleNodes.map((node) => (
            <g
              key={node.id}
              transform={`translate(${node.x} ${node.y})`}
              onPointerDown={(e) => {
                e.stopPropagation();
                onPointerDown(e, node.id);
              }}
              style={{ cursor: "grab" }}
            >
              {selectedId === node.id && <circle r="36" fill="none" stroke={paleta.select} strokeWidth="2" />}
              {node.cdn?.detected && (!vistaLegible || selectedId === node.id) && (
                <circle r="40" fill="none" stroke="#f5b942" strokeDasharray="4 3" strokeWidth="1.6" />
              )}
              <g transform="translate(-27 -30) scale(0.84)">
                <GlyphShape kind={node.kind} />
              </g>
              <text y="40" textAnchor="middle" fill={paleta.text} fontSize="12">
                {etiquetaMapa(node, vistaLegible && selectedId !== node.id)}
              </text>
              <text y="54" textAnchor="middle" fill={paleta.muted} fontSize="10">
                {vistaLegible && selectedId !== node.id ? node.ip || "" : node.ip || node.hostname || ""}
              </text>
              {node.servicios?.length && (!denso || selectedId === node.id) ? (
                <text y="68" textAnchor="middle" fill={paleta.service} fontSize="9">
                  {node.servicios.slice(0, 3).join(" · ")}
                </text>
              ) : null}
              {node.cdn?.badge && (!denso || selectedId === node.id) && (
                <g transform="translate(0 -50)">
                  <rect x={-70} y={-12} width={140} height={18} rx={3} fill={paleta.badgeFill} stroke="#f5b942" />
                  <text textAnchor="middle" y="2" fill={paleta.badgeText} fontSize="11">
                    {node.cdn.badge}
                  </text>
                </g>
              )}
              {node.ping && (!denso || selectedId === node.id) && (
                <g transform="translate(22 -28)">
                  <rect x="-2" y="-10" width="52" height="14" rx="3" fill={paleta.linkLabelFill} stroke={statusColor(node.ping.reachable === false ? "timeout" : node.ping.avgMs && node.ping.avgMs > 80 ? "alto" : "ok")} />
                  <text x="24" y="1" textAnchor="middle" fill={paleta.text} fontSize="9">
                    {formatLatency(node.ping.avgMs, node.ping.reachable)}
                  </text>
                </g>
              )}
            </g>
          ))}
          {pdu && pduNodeA && pduNodeB && (
            <g
              transform={`translate(${pduNodeA.x + (pduNodeB.x - pduNodeA.x) * pduT} ${pduNodeA.y + (pduNodeB.y - pduNodeA.y) * pduT})`}
            >
              <rect x="-10" y="-7" width="20" height="14" rx="2" fill={pdu.success ? "#f5b942" : "#ef5350"} stroke="#000000" />
              <path d="M-10 -7 L0 2 L10 -7" fill="none" stroke="#000000" />
            </g>
          )}
        </g>
      </svg>
      </div>
    </div>
  );
}

function LinkShape({
  link,
  a,
  b,
  paleta,
  compacto = false,
  tenue = false,
}: {
  link: TopologyLink;
  a: DeviceNode;
  b: DeviceNode;
  paleta: ReturnType<typeof paletaCanvas>;
  compacto?: boolean;
  tenue?: boolean;
}) {
  const { x1, y1, x2, y2 } = linkPoints(a, b);
  const servicio = link.kind === "servicio";
  const color = servicio ? paleta.service : statusColor(link.status);
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const etiqueta = servicio ? link.relacion || link.label || "servicio" : formatLatency(link.latencyMs, link.status !== "timeout");
  const ancho = Math.max(56, etiqueta.length * 6.2);
  return (
    <g opacity={tenue ? 0.28 : servicio && compacto ? 0.82 : 1}>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={color}
        strokeWidth={servicio ? (compacto ? 1.2 : 1.6) : 2.4}
        strokeDasharray={servicio ? "6 4" : undefined}
      />
      {!servicio && triangle(x1, y1, x2, y2, color)}
      {!servicio && triangle(x2, y2, x1, y1, color)}
      {!compacto && (
        <>
          <rect x={mx - ancho / 2} y={my - 16} width={ancho} height="14" rx="3" fill={paleta.linkLabelFill} stroke={color} />
          <text x={mx} y={my - 5} textAnchor="middle" fill={paleta.text} fontSize="9">
            {etiqueta}
          </text>
        </>
      )}
    </g>
  );
}
