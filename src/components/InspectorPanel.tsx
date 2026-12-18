"use client";

import { formatLatency, methodLabel } from "@/lib/status";
import type { DeviceNode } from "@/lib/types";

interface Props {
  node: DeviceNode | null;
  onReping: (node: DeviceNode) => void;
  onTraceroute: (node: DeviceNode) => void;
  onPdu: (node: DeviceNode) => void;
}

export function InspectorPanel({ node, onReping, onTraceroute, onPdu }: Props) {
  if (!node) {
    return (
      <aside className="panel right show">
        <div className="panel-section">
          <h2>Inspector de dispositivo</h2>
          <p className="muted">Seleccione un nodo del mapa para ver IP, ASN, ping, puertos y el método real de la medición.</p>
        </div>
      </aside>
    );
  }

  return (
    <aside className="panel right show">
      <div className="panel-section">
        <h2>Inspector de dispositivo</h2>
        <div className="kv">
          <span>Nombre</span>
          <b>{node.label}</b>
          <span>Tipo</span>
          <b>{node.kind}</b>
          <span>IP</span>
          <b>{node.ip || "No disponible"}</b>
          <span>Host / ASN</span>
          <b>{[node.hostname, node.asn].filter(Boolean).join(" · ") || "—"}</b>
          <span>Red</span>
          <b>{node.networkType || "—"}</b>
          <span>Operadora</span>
          <b>{node.isp || "—"}</b>
          <span>Salto</span>
          <b>{node.hop ?? "—"}</b>
          <span>MAC</span>
          <b>{node.mac || "—"}</b>
          <span>Origen</span>
          <b>{node.origen === "demo" ? "Demo / ejemplo" : node.origen}</b>
        </div>
      </div>
      <div className="panel-section">
        <h3>Estado de ping</h3>
        {node.ping ? (
          <div className="kv">
            <span>Alcance</span>
            <b>{node.ping.reachable === true ? "Responde" : node.ping.reachable === false ? "Sin respuesta" : "Desconocido"}</b>
            <span>Mín / med / máx</span>
            <b>
              {formatLatency(node.ping.minMs, node.ping.reachable)} / {formatLatency(node.ping.avgMs, node.ping.reachable)} /{" "}
              {formatLatency(node.ping.maxMs, node.ping.reachable)}
            </b>
            <span>Pérdida</span>
            <b>{node.ping.lossPct !== undefined ? `${Math.round(node.ping.lossPct)} %` : "—"}</b>
            <span>Método</span>
            <b>{methodLabel(node.ping.method)}</b>
          </div>
        ) : (
          <p className="muted">Todavía no hay una medición real para este nodo.</p>
        )}
        {node.ping?.detail && <p className="muted">{node.ping.detail}</p>}
        {node.notes && <p className="muted">{node.notes}</p>}
      </div>
      <div className="panel-section">
        <h3>CDN / Edge</h3>
        {!node.cdn && <p className="muted">Sin consulta de CDN para este nodo. En un destino público use Re-Ping o el comando `cdn &lt;dominio&gt;`.</p>}
        {node.cdn && !node.cdn.detected && <p className="muted">Sin CDN detectado. No aparecieron cabeceras, CNAME ni ASN de un CDN conocido.</p>}
        {node.cdn?.detected && (
          <div className="kv">
            <span>Proveedor</span>
            <b>{node.cdn.provider}</b>
            <span>PoP / borde</span>
            <b>{node.cdn.pop || "No expuesto"}</b>
            <span>Confianza</span>
            <b>{node.cdn.confidence}</b>
          </div>
        )}
        {node.cdn?.evidence?.length ? (
          <ul className="muted">
            {node.cdn.evidence.map((item) => (
              <li key={`${item.source}-${item.signal}-${item.detail}`}>
                {item.source}: {item.detail}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="panel-section">
        <h3>Puertos / servicios</h3>
        {node.ports?.length ? (
          <ul className="muted">
            {node.ports.map((p) => (
              <li key={`${p.port}-${p.protocol ?? "tcp"}`}>
                {p.port}/{p.protocol ?? "tcp"} {p.open ? "abierto" : "cerrado o filtrado"} {p.service ? `· ${p.service}` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No hay puertos detectados en esta sesión.</p>
        )}
      </div>
      <div className="panel-section btn-row">
        <button className="btn primary" type="button" onClick={() => onReping(node)}>
          Re-Ping
        </button>
        <button className="btn" type="button" onClick={() => onTraceroute(node)}>
          Traceroute
        </button>
        <button className="btn" type="button" onClick={() => onPdu(node)}>
          Simular PDU / Ping
        </button>
      </div>
    </aside>
  );
}
