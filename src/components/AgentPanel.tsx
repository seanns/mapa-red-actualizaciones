"use client";

import { agentConnectionHint } from "@/lib/agent-client";
import type { AgentInfo } from "@/lib/types";

interface Props {
  url: string;
  connected: boolean;
  info: AgentInfo | null;
  busy: boolean;
  cidr: string;
  onUrl: (value: string) => void;
  onConnect: () => void;
  onScan: () => void;
  onArp: () => void;
}

export function AgentPanel({ url, connected, info, busy, cidr, onUrl, onConnect, onScan, onArp }: Props) {
  const hint = agentConnectionHint();
  return (
    <aside className="panel show">
      <div className="panel-section">
        <h2>Agente local / Termux</h2>
        <p className="honesty">
          El agente corre en su PC o en Android Termux. Hace ICMP, ARP, TCP y traceroute de verdad y entrega JSON.
          En HTTPS público el navegador no puede hablar con localhost: descargue el script y pegue el JSON.
        </p>
        {hint && <p className="muted">{hint}</p>}
        {!connected && (
          <p className="muted">
            Antes de pulsar Conectar, arranque el agente en este PC. En Windows: `py -3 public\agente\agente_local.py`
            o `public\agente\iniciar_agente.bat`. Debe quedar escuchando en http://127.0.0.1:8765.
          </p>
        )}
      </div>
      <div className="panel-section">
        <h3>Conectar</h3>
        <input type="url" value={url} onChange={(e) => onUrl(e.target.value)} />
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn primary" type="button" onClick={onConnect} disabled={busy}>
            {connected ? "Reconectar" : "Conectar agente"}
          </button>
          <button className="btn" type="button" onClick={onScan} disabled={!connected || busy}>
            Barrer {cidr}
          </button>
          <button className="btn" type="button" onClick={onArp} disabled={!connected || busy}>
            Leer ARP
          </button>
        </div>
        {info && (
          <div className="kv" style={{ marginTop: 8 }}>
            <span>Equipo</span>
            <b>{info.hostname}</b>
            <span>Sistema</span>
            <b>{info.sistema}</b>
            <span>IP locales</span>
            <b>{info.ipsLocales?.join(", ") || "—"}</b>
            <span>Gateway</span>
            <b>{info.puertaEnlace || "—"}</b>
          </div>
        )}
      </div>
      <div className="panel-section">
        <h3>Descargar script</h3>
        <p className="muted">
          El agente usa solo la biblioteca estándar: no hace falta pip ni npm. El lanzador de primer arranque
          busca Python y, si faltan, intenta instalar ping, traceroute/tracert, arp e ip. Si hace falta sudo
          o administrador, imprime la orden exacta de una línea.
        </p>
        <div className="btn-row">
          <a className="btn primary" href="/agente/iniciar_agente.sh" download>
            Lanzador Linux / Termux
          </a>
          <a className="btn primary" href="/agente/iniciar_agente.bat" download>
            Lanzador Windows
          </a>
          <a className="btn" href="/agente/agente_local.py" download>
            Python (PC y Termux)
          </a>
          <a className="btn" href="/agente/agente_local.mjs" download>
            Node.js
          </a>
          <a className="btn" href="/agente/LEEME.txt" download>
            Instrucciones
          </a>
        </div>
        <pre className="muted" style={{ whiteSpace: "pre-wrap" }}>
{`# Primer arranque, un solo comando
bash iniciar_agente.sh
iniciar_agente.bat

python agente_local.py
python agente_local.py --cdn www.cloudflare.com
python agente_local.py --json 192.168.0.0/24`}
        </pre>
        <p className="muted">
          Si el puerto 80 o 443 responde, el agente lee cabeceras HTTP y busca CNAME para detectar CDN.
          Si no hay señales, el JSON dice «Sin CDN detectado». La app web se arranca con ./start.sh en
          Linux, macOS o Termux, y con start.bat o .\start.ps1 en Windows.
        </p>
      </div>
    </aside>
  );
}
