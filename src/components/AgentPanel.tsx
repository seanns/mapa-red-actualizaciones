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
        <p className="muted">Un solo archivo, sin dependencias. En Termux: `pkg install python` y ejecute el .py.</p>
        <div className="btn-row">
          <a className="btn primary" href="/agente/agente_local.py" download>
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
{`python agente_local.py
python agente_local.py --json 192.168.0.0/24`}
        </pre>
      </div>
    </aside>
  );
}
