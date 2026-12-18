"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { GlyphShape } from "@/components/DeviceGlyph";
import { fitView } from "@/lib/layouts";
import { formatLatency, statusColor } from "@/lib/status";
import type { DeviceNode, PduAnimation, TopologyLink, TopologyState } from "@/lib/types";

interface Props {
  topology: TopologyState;
  selectedId: string | null;
  pdu: PduAnimation | null;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number) => void;
  svgRef: React.RefObject<SVGSVGElement | null>;
  soloCdn?: boolean;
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
  return <polygon points={`${p1} ${p2} ${p3}`} fill={color} stroke="#041018" strokeWidth="0.6" />;
}

const STRUCTURAL = new Set(["local", "acceso", "nube"]);

export function TopologyCanvas({ topology, selectedId, pdu, onSelect, onMove, svgRef, soloCdn = false }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const drag = useRef<{ mode: "pan" | "node"; id?: string; sx: number; sy: number; ox: number; oy: number } | null>(null);
  const [pduT, setPduT] = useState(0);

  const visibleNodes = useMemo(
    () => topology.nodes.filter((node) => !soloCdn || node.cdn?.detected || STRUCTURAL.has(node.id)),
    [soloCdn, topology.nodes],
  );
  const visibleIds = useMemo(() => new Set(visibleNodes.map((node) => node.id)), [visibleNodes]);
  const nodeMap = useMemo(() => new Map(visibleNodes.map((n) => [n.id, n])), [visibleNodes]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fitNow = () => {
      if (el.clientWidth < 40 || el.clientHeight < 40) return;
      setView(fitView(visibleNodes, el.clientWidth, el.clientHeight));
    };
    fitNow();
    const observer = new ResizeObserver(fitNow);
    observer.observe(el);
    return () => observer.disconnect();
    // Solo reencuadra al cambiar de topología, cantidad visible o filtro CDN, no al arrastrar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topology.title, topology.nodes.length, soloCdn, visibleNodes.length]);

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
      drag.current = { mode: "pan", sx: event.clientX, sy: event.clientY, ox: view.x, oy: view.y };
      onSelect(null);
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!drag.current) return;
    if (drag.current.mode === "pan") {
      setView((v) => ({
        ...v,
        x: drag.current!.ox + (event.clientX - drag.current!.sx),
        y: drag.current!.oy + (event.clientY - drag.current!.sy),
      }));
    } else if (drag.current.id) {
      const world = clientToWorld(event.clientX, event.clientY);
      onMove(drag.current.id, world.x, world.y);
    }
  };

  const onPointerUp = () => {
    drag.current = null;
  };

  const onWheel = (event: React.WheelEvent) => {
    event.preventDefault();
    const factor = event.deltaY > 0 ? 0.92 : 1.08;
    setView((v) => ({ ...v, scale: Math.min(2.4, Math.max(0.3, v.scale * factor)) }));
  };

  const fit = () => {
    const el = wrapRef.current;
    if (!el) return;
    setView(fitView(visibleNodes, el.clientWidth, el.clientHeight));
  };

  const pduNodeA = pdu ? nodeMap.get(pdu.fromId) : undefined;
  const pduNodeB = pdu ? nodeMap.get(pdu.toId) : undefined;

  return (
    <div className="canvas-wrap" ref={wrapRef} onWheel={onWheel}>
      <div style={{ position: "absolute", zIndex: 2, top: 8, left: 8, display: "flex", gap: 6 }}>
        <button className="btn" type="button" onClick={() => setView((v) => ({ ...v, scale: Math.min(2.4, v.scale * 1.15) }))}>
          Zoom +
        </button>
        <button className="btn" type="button" onClick={() => setView((v) => ({ ...v, scale: Math.max(0.3, v.scale * 0.87) }))}>
          Zoom −
        </button>
        <button className="btn" type="button" onClick={fit}>
          Ajustar
        </button>
      </div>
      {soloCdn && !topology.nodes.some((node) => node.cdn?.detected) && (
        <p className="muted" style={{ position: "absolute", zIndex: 2, top: 46, left: 8, right: 8 }}>
          Ningún CDN detectado en este mapa. Pruebe `cdn www.cloudflare.com` en la consola.
        </p>
      )}
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        width="100%"
        height="100%"
        style={{ width: "100%", height: "100%", display: "block" }}
        onPointerDown={(e) => onPointerDown(e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        <rect width="100%" height="100%" fill="transparent" />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          {topology.links.map((link) => {
            const a = nodeMap.get(link.from);
            const b = nodeMap.get(link.to);
            if (!a || !b || !visibleIds.has(a.id) || !visibleIds.has(b.id)) return null;
            return <LinkShape key={link.id} link={link} a={a} b={b} />;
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
              {selectedId === node.id && <circle r="36" fill="none" stroke="#62c7ee" strokeWidth="2" />}
              {node.cdn?.detected && <circle r="40" fill="none" stroke="#f5b942" strokeDasharray="4 3" strokeWidth="1.6" />}
              <g transform="translate(-27 -30) scale(0.84)">
                <GlyphShape kind={node.kind} />
              </g>
              <text y="40" textAnchor="middle" fill="#d7e6f0" fontSize="11">
                {node.label}
              </text>
              <text y="54" textAnchor="middle" fill="#8aa4b5" fontSize="10">
                {node.ip || node.hostname || ""}
              </text>
              {node.cdn?.badge && (
                <g transform="translate(0 -50)">
                  <rect x={-70} y={-12} width={140} height={18} rx={3} fill="#10243a" stroke="#f5b942" />
                  <text textAnchor="middle" y="2" fill="#ffd789" fontSize="11">
                    {node.cdn.badge}
                  </text>
                </g>
              )}
              {node.ping && (
                <g transform="translate(22 -28)">
                  <rect x="-2" y="-10" width="52" height="14" rx="3" fill="#07141f" stroke={statusColor(node.ping.reachable === false ? "timeout" : node.ping.avgMs && node.ping.avgMs > 80 ? "alto" : "ok")} />
                  <text x="24" y="1" textAnchor="middle" fill="#eaf6ff" fontSize="9">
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
              <rect x="-10" y="-7" width="20" height="14" rx="2" fill={pdu.success ? "#f5b942" : "#ef5350"} stroke="#041018" />
              <path d="M-10 -7 L0 2 L10 -7" fill="none" stroke="#041018" />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
}

function LinkShape({ link, a, b }: { link: TopologyLink; a: DeviceNode; b: DeviceNode }) {
  const { x1, y1, x2, y2 } = linkPoints(a, b);
  const color = statusColor(link.status);
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth="2.4" />
      {triangle(x1, y1, x2, y2, color)}
      {triangle(x2, y2, x1, y1, color)}
      <rect x={mx - 28} y={my - 16} width="56" height="14" rx="3" fill="#07141f" stroke={color} />
      <text x={mx} y={my - 5} textAnchor="middle" fill="#eaf6ff" fontSize="9">
        {formatLatency(link.latencyMs, link.status !== "timeout")}
      </text>
    </g>
  );
}
