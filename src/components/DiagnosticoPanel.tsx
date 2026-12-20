"use client";

interface Props {
  dominios: string;
  traceroute: string;
  autorizado: boolean;
  running: boolean;
  error: string;
  onDominios: (value: string) => void;
  onTraceroute: (value: string) => void;
  onAutorizado: (value: boolean) => void;
  onRun: () => void;
}

export function DiagnosticoPanel({
  dominios,
  traceroute,
  autorizado,
  running,
  error,
  onDominios,
  onTraceroute,
  onAutorizado,
  onRun,
}: Props) {
  return (
    <aside className="panel show">
      <div className="panel-section">
        <h2>Diagnóstico de mi conexión</h2>
        <p className="honesty">
          Analiza únicamente este equipo y destinos públicos o autorizados. No escanea la LAN, no prueba payloads y no
          intenta saltar firewall, WAF, CAPTCHA ni autenticación. Las consultas externas usan DNS y GET/HEAD.
        </p>
        <label className="check-row" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={autorizado} onChange={(e) => onAutorizado(e.target.checked)} />
          <span>
            Confirmo que estos destinos son públicos o que tengo autorización para consultarlos con GET/HEAD, TLS y
            traceroute. Entiendo que «visible desde mi equipo» no equivale a «autorizado para acceder».
          </span>
        </label>
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn primary" type="button" onClick={onRun} disabled={running}>
            {running ? "Diagnosticando…" : "Ejecutar diagnóstico"}
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}
        {!autorizado && (
          <p className="muted">
            Sin confirmación se lee el estado local, la salida a Internet y el portal cautivo. DNS de los dominios se
            resuelve; TLS, cabeceras y traceroute esperan la autorización.
          </p>
        )}
      </div>
      <div className="panel-section">
        <h3>Qué se recopila</h3>
        <p className="muted">
          Wi-Fi (SSID, BSSID, canal, señal, seguridad), interfaz, IP, máscara, puerta de enlace, DHCP, DNS, rutas, IP
          pública, ISP, ASN, portal cautivo y, si confirma, DNS/TLS/CDN/WAF de los dominios indicados.
        </p>
      </div>
      <div className="panel-section">
        <h3>Dominios o IP públicas</h3>
        <textarea
          value={dominios}
          onChange={(e) => onDominios(e.target.value)}
          placeholder="www.cloudflare.com dns.google 1.1.1.1"
        />
        <p className="muted">Máximo 6 destinos. Las IP privadas, CGNAT y otros equipos de la red se rechazan.</p>
        <h3 style={{ marginTop: 10 }}>Traceroute público</h3>
        <input
          type="text"
          value={traceroute}
          onChange={(e) => onTraceroute(e.target.value)}
          placeholder="www.cloudflare.com"
        />
      </div>
    </aside>
  );
}
