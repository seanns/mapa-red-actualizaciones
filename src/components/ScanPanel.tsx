"use client";

import { CDN_PRESETS, CIDR_PRESETS, CLARO_ROUTER_PRESETS, PUBLIC_PRESETS } from "@/lib/ip";
import type { ClientNetworkContext } from "@/lib/types";

interface Props {
  cidr: string;
  customHost: string;
  scanning: boolean;
  progress: number;
  progressText: string;
  context: ClientNetworkContext | null;
  onCidr: (value: string) => void;
  onCustomHost: (value: string) => void;
  onScanCidr: () => void;
  onProbeHost: (host: string) => void;
  onDetectContext: () => void;
  onCancel: () => void;
}

export function ScanPanel({
  cidr,
  customHost,
  scanning,
  progress,
  progressText,
  context,
  onCidr,
  onCustomHost,
  onScanCidr,
  onProbeHost,
  onDetectContext,
  onCancel,
}: Props) {
  return (
    <aside className="panel show">
      <div className="panel-section">
        <h2>Escaneo real desde navegador</h2>
        <p className="honesty">
          El navegador no puede enviar ICMP ni ARP. Aquí se mide contexto real (IP pública, operadora, ASN,
          `navigator.connection`) y tiempos HTTP/HTTPS. Los destinos públicos también se prueban con TCP/HTTP/DNS/ICMP
          del backend. La LAN se confirma con el agente local.
        </p>
      </div>
      <div className="panel-section">
        <h3>Contexto del cliente</h3>
        <div className="kv">
          <span>IP pública</span>
          <b>{context?.publicIp || "Pendiente"}</b>
          <span>Operadora</span>
          <b>{context?.isp || context?.org || "Pendiente"}</b>
          <span>ASN</span>
          <b>{context?.asn || "—"}</b>
          <span>Ciudad</span>
          <b>{[context?.city, context?.country].filter(Boolean).join(", ") || "—"}</b>
          <span>Conexión</span>
          <b>
            {context?.connection
              ? `${context.connection.type || "?"} · ${context.connection.effectiveType || "?"} · RTT ${context.connection.rtt ?? "—"} ms`
              : "API no disponible"}
          </b>
          <span>IP local</span>
          <b>{context?.localIpGuess || "No expuesta por el navegador"}</b>
        </div>
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn primary" type="button" onClick={onDetectContext}>
            Detectar contexto
          </button>
        </div>
      </div>
      <div className="panel-section">
        <h3>Rango local / CIDR</h3>
        <input type="text" value={cidr} onChange={(e) => onCidr(e.target.value)} placeholder="192.168.0.0/24" />
        <div className="btn-row" style={{ marginTop: 8 }}>
          {CIDR_PRESETS.map((item) => (
            <button key={item} className="chip" type="button" onClick={() => onCidr(item)}>
              {item}
            </button>
          ))}
        </div>
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn primary" type="button" disabled={scanning} onClick={onScanCidr}>
            Escanear rango
          </button>
          {scanning && (
            <button className="btn danger" type="button" onClick={onCancel}>
              Detener
            </button>
          )}
        </div>
        {scanning && (
          <div style={{ marginTop: 8 }}>
            <div className="progress">
              <i style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <p className="muted">{progressText}</p>
          </div>
        )}
      </div>
      <div className="panel-section">
        <h3>Routers / ONT Claro</h3>
        <div className="btn-row">
          {CLARO_ROUTER_PRESETS.map((item) => (
            <button key={item.ip} className="chip" type="button" onClick={() => onProbeHost(item.ip)}>
              {item.ip}
            </button>
          ))}
        </div>
      </div>
      <div className="panel-section">
        <h3>Host, DNS o portal</h3>
        <input
          type="text"
          value={customHost}
          onChange={(e) => onCustomHost(e.target.value)}
          placeholder="www.cloudflare.com, 8.8.8.8 o un dominio"
        />
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn primary" type="button" onClick={() => onProbeHost(customHost)}>
            Probar destino
          </button>
        </div>
        <p className="muted">La sonda pública revisa cabeceras, CNAME y ASN para detectar CDN. Prueba rápida en la consola: `cdn www.cloudflare.com`.</p>
        <div className="btn-row" style={{ marginTop: 8 }}>
          {CDN_PRESETS.map((item) => (
            <button key={item.host} className="chip" type="button" onClick={() => onProbeHost(item.host)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="btn-row" style={{ marginTop: 8 }}>
          {PUBLIC_PRESETS.map((item) => (
            <button key={item.host} className="chip" type="button" onClick={() => onProbeHost(item.host)}>
              {item.label}
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}
