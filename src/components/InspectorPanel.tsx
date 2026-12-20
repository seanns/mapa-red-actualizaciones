"use client";

import { useEffect, useState } from "react";
import { formatLatency, methodLabel } from "@/lib/status";
import type { FichaHost } from "@/lib/ficha";
import type { DeviceNode, TopologyLink } from "@/lib/types";

interface Props {
  node: DeviceNode | null;
  ficha?: FichaHost | null;
  links?: TopologyLink[];
  nodes?: DeviceNode[];
  onReping: (node: DeviceNode) => void;
  onTraceroute: (node: DeviceNode) => void;
  onPdu: (node: DeviceNode) => void;
  onCerrar?: () => void;
}

function Row({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <>
      <span>{label}</span>
      <b>{value === undefined || value === null || value === "" ? "—" : String(value)}</b>
    </>
  );
}

export function InspectorPanel({ node, ficha, links = [], nodes = [], onReping, onTraceroute, onPdu, onCerrar }: Props) {
  const [listo, setListo] = useState(false);
  const [aviso, setAviso] = useState(true);
  useEffect(() => {
    setListo(true);
  }, []);
  const detalle = listo ? ficha : null;

  const cabecera = (
    <div className="inspector-head">
      <h2>Inspector</h2>
      {onCerrar && (
        <button className="btn" type="button" onClick={onCerrar} aria-label="Cerrar inspector">
          Cerrar
        </button>
      )}
    </div>
  );

  const mensaje = aviso ? (
    <div className="aviso">
      <p>
        {node
          ? detalle?.cargando
            ? "Consultando ficha en vivo…"
            : detalle?.origenConsulta === "vivo"
              ? "Ficha con consulta en vivo."
              : "Ficha armada con los datos del mapa."
          : "Pulse un nodo del mapa para ver conexión, IP, rangos, DNS, TLS, CDN, tecnologías y destinos relacionados."}
      </p>
      <button className="btn" type="button" onClick={() => setAviso(false)} aria-label="Borrar mensaje">
        Borrar
      </button>
    </div>
  ) : null;

  if (!node) {
    return (
      <aside className="panel right show">
        <div className="panel-section">
          {cabecera}
          {mensaje}
        </div>
      </aside>
    );
  }

  const relaciones = links.filter((link) => link.kind === "servicio" && (link.from === node.id || link.to === node.id));

  return (
    <aside className="panel right show">
      <div className="panel-section">
        {cabecera}
        {mensaje}
        {detalle?.error && <p className="error-text">{detalle.error}</p>}
        <div className="kv">
          <Row label="Nombre" value={node.label} />
          <Row label="Tipo" value={node.kind} />
          <Row label="IP" value={detalle?.ip || node.ip} />
          <Row label="Otras IP" value={detalle?.ips?.filter((ip) => ip !== (detalle.ip || node.ip)).join(", ")} />
          <Row label="Rangos" value={detalle?.rangos?.join(" · ")} />
          <Row label="Host" value={detalle?.hostname || node.hostname} />
          <Row label="ASN" value={detalle?.asn || node.asn} />
          <Row label="Operadora" value={detalle?.operadora || node.isp} />
          <Row label="Ubicación" value={[detalle?.ciudad || node.city, detalle?.pais || node.country].filter(Boolean).join(", ")} />
          <Row label="Red" value={detalle?.red || node.networkType} />
          <Row label="MAC" value={detalle?.mac || node.mac} />
          <Row label="Origen" value={node.origen === "demo" ? "Demo / ejemplo" : node.origen} />
        </div>
      </div>

      <div className="panel-section">
        <h3>Conexión</h3>
        <div className="kv">
          <Row
            label="Estado"
            value={
              detalle?.conexion.alcanzable === true
                ? "Responde / visible"
                : detalle?.conexion.alcanzable === false
                  ? "Sin respuesta"
                  : "Desconocido"
            }
          />
          <Row label="Latencia" value={formatLatency(detalle?.conexion.latenciaMs ?? node.ping?.avgMs, detalle?.conexion.alcanzable ?? node.ping?.reachable)} />
          <Row label="Método" value={detalle?.conexion.metodo ? methodLabel(detalle.conexion.metodo as never) : node.ping ? methodLabel(node.ping.method) : undefined} />
          <Row label="HTTP" value={detalle?.conexion.httpStatus} />
          <Row label="Redirección" value={detalle?.conexion.redireccion} />
          <Row label="Visible aquí" value={detalle?.conexion.visibleDesdeEquipo === true ? "Sí" : detalle?.conexion.visibleDesdeEquipo === false ? "No" : "Sin dato"} />
        </div>
        <p className="muted">{detalle?.conexion.detalle || node.ping?.detail || "Todavía no hay una medición real para este nodo."}</p>
        {node.notes && <p className="muted">{node.notes}</p>}
      </div>

      <div className="panel-section">
        <h3>DNS</h3>
        <div className="kv">
          <Row label="A" value={detalle?.dns.a.join(", ")} />
          <Row label="AAAA" value={detalle?.dns.aaaa.join(", ")} />
          <Row label="CNAME" value={detalle?.dns.cname.join(" → ")} />
          <Row label="MX" value={detalle?.dns.mx.join(", ")} />
          <Row label="NS" value={detalle?.dns.ns.join(", ")} />
        </div>
      </div>

      <div className="panel-section">
        <h3>TLS</h3>
        {!detalle?.tls && <p className="muted">TLS no medido para este nodo. En destinos locales el backend no abre la conexión.</p>}
        {detalle?.tls && !detalle.tls.usaTls && <p className="muted">No se observó TLS en el puerto 443. {detalle.tls.error || ""}</p>}
        {detalle?.tls?.usaTls && (
          <div className="kv">
            <Row label="Usa TLS" value="Sí" />
            <Row label="Versión" value={detalle.tls.version} />
            <Row label="Cifrado" value={detalle.tls.cipher} />
            <Row label="ALPN" value={detalle.tls.alpn} />
            <Row label="Sujeto" value={detalle.tls.sujeto} />
            <Row label="Emisor" value={detalle.tls.emisor} />
            <Row label="Válido hasta" value={detalle.tls.validoHasta} />
            <Row label="CA" value={detalle.tls.autorizadoPorCa ? "Cadena aceptada" : "No validada por esta sonda"} />
          </div>
        )}
        {detalle?.tls?.nombres?.length ? <p className="muted">Nombres del certificado: {detalle.tls.nombres.slice(0, 8).join(", ")}</p> : null}
      </div>

      <div className="panel-section">
        <h3>CDN / Edge</h3>
        {!(detalle?.cdn || node.cdn) && <p className="muted">Sin consulta de CDN para este nodo.</p>}
        {(detalle?.cdn || node.cdn) && !(detalle?.cdn || node.cdn)?.detected && (
          <p className="muted">Sin CDN detectado. No aparecieron cabeceras, CNAME ni ASN de un CDN conocido.</p>
        )}
        {(detalle?.cdn || node.cdn)?.detected && (
          <div className="kv">
            <Row label="Proveedor" value={(detalle?.cdn || node.cdn)?.provider} />
            <Row label="PoP / borde" value={(detalle?.cdn || node.cdn)?.pop || "No expuesto"} />
            <Row label="Confianza" value={(detalle?.cdn || node.cdn)?.confidence} />
          </div>
        )}
        {(detalle?.cdn || node.cdn)?.evidence?.length ? (
          <ul className="muted">
            {(detalle?.cdn || node.cdn)?.evidence.map((item) => (
              <li key={`${item.source}-${item.signal}-${item.detail}`}>
                {item.source}: {item.detail}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="panel-section">
        <h3>Tecnologías observadas</h3>
        {detalle?.tecnologias?.length ? (
          <ul className="muted">
            {detalle.tecnologias.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">No se observaron tecnologías en cabeceras o servicios de esta ficha.</p>
        )}
        {detalle?.cabeceras?.length ? (
          <ul className="muted">
            {detalle.cabeceras.map((item) => (
              <li key={item.nombre}>
                {item.nombre}: {item.valor}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="panel-section">
        <h3>Destinos relacionados</h3>
        <p className="muted">Hosts y dominios conectados a este nodo en el mapa. No es una lista de permisos de acceso.</p>
        {detalle?.destinosRelacionados?.length ? (
          <ul className="muted">
            {detalle.destinosRelacionados.map((item) => (
              <li key={`${item.label}-${item.via}`}>
                {item.label}
                {item.hostname ? ` · ${item.hostname}` : ""}
                {item.ip ? ` · ${item.ip}` : ""} · {item.via}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No hay destinos relacionados dibujados para este nodo.</p>
        )}
      </div>

      <div className="panel-section">
        <h3>Relaciones de servicio</h3>
        {node.servicios?.length ? <p className="muted">Servicios: {node.servicios.join(" · ")}</p> : null}
        {relaciones.length ? (
          <ul className="muted">
            {relaciones.map((link) => {
              const otherId = link.from === node.id ? link.to : link.from;
              const other = nodes.find((item) => item.id === otherId);
              return (
                <li key={link.id}>
                  {link.relacion || "servicio"} → {other?.label || otherId}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted">No hay relaciones de servicio dibujadas para este nodo.</p>
        )}
        {detalle?.vecinos?.length ? (
          <ul className="muted">
            {detalle.vecinos.map((item) => (
              <li key={`${item.id}-${item.relacion}`}>
                {item.relacion}: {item.label}
                {item.ip ? ` · ${item.ip}` : ""}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="panel-section">
        <h3>Puertos / servicios</h3>
        {(detalle?.puertos?.length ? detalle.puertos : node.ports)?.length ? (
          <ul className="muted">
            {(detalle?.puertos?.length ? detalle.puertos : node.ports || []).map((p) => (
              <li key={`${p.port}-${"protocol" in p ? p.protocol ?? "tcp" : "tcp"}`}>
                {p.port}/tcp {p.open ? "abierto" : "cerrado o filtrado"} {p.service ? `· ${p.service}` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No hay puertos detectados en esta sesión.</p>
        )}
      </div>

      {detalle?.limitaciones?.length ? (
        <div className="panel-section">
          <h3>Límites de la ficha</h3>
          <ul className="muted">
            {detalle.limitaciones.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}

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
