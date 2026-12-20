"use client";

import type { DiagnosticoConexion } from "@/lib/diagnostico";

interface Props {
  report: DiagnosticoConexion | null;
  running: boolean;
  onExport: () => void;
  onShowMap?: () => void;
}

function Row({ label, value }: { label: string; value?: string | number | null }) {
  return (
    <>
      <span>{label}</span>
      <b>{value === undefined || value === null || value === "" ? "n/d" : String(value)}</b>
    </>
  );
}

export function DiagnosticoVista({ report, running, onExport, onShowMap }: Props) {
  if (running && !report) {
    return (
      <section className="diag-report">
        <h2>Diagnóstico de mi conexión</h2>
        <p className="muted">Recopilando datos reales de este equipo y de los destinos autorizados…</p>
      </section>
    );
  }

  if (!report) {
    return (
      <section className="diag-report">
        <h2>Diagnóstico de mi conexión</h2>
        <p className="honesty">
          Pulse «Ejecutar diagnóstico». El informe distingue lo visible desde este equipo y lo autorizado para acceder.
          No hay pruebas de evasión de firewall ni de payloads.
        </p>
      </section>
    );
  }

  const wifi = report.equipo.wifi;
  const activa = report.equipo.interfazActiva;

  return (
    <section className="diag-report">
      <div className="diag-head">
        <div>
          <h2>Informe · Diagnóstico de mi conexión</h2>
          <p className="muted">{report.generadoEn} · {report.equipo.hostname} · {report.equipo.sistema}</p>
        </div>
        <div className="btn-row">
          {onShowMap && (
            <button className="btn primary" type="button" onClick={onShowMap}>
              Ver en el mapa
            </button>
          )}
          <button className="btn" type="button" onClick={onExport}>
            Exportar informe JSON
          </button>
        </div>
      </div>

      <article className="diag-card">
        <h3>Autorización</h3>
        <p>{report.autorizacion.notaVisibleVsAutorizado}</p>
        <div className="kv">
          <Row label="Confirmada" value={report.autorizacion.confirmada ? "sí" : "no"} />
          <Row label="Alcance" value={report.autorizacion.alcance.join(", ") || "solo equipo local"} />
        </div>
      </article>

      <article className="diag-card">
        <h3>Conexión local</h3>
        <div className="kv">
          <Row label="SSID" value={wifi.ssid} />
          <Row label="BSSID" value={wifi.bssid} />
          <Row label="Canal" value={wifi.canal} />
          <Row label="Banda" value={wifi.banda} />
          <Row label="Señal" value={wifi.senal || wifi.rssi} />
          <Row label="Seguridad" value={[wifi.autenticacion, wifi.cifrado].filter(Boolean).join(" · ")} />
          <Row label="Radio" value={wifi.radio} />
          <Row label="Interfaz" value={activa?.nombre || wifi.interfaz} />
          <Row label="IP local" value={activa?.ipv4} />
          <Row label="Máscara" value={activa?.mascara} />
          <Row label="Puerta de enlace" value={activa?.puertaEnlace} />
        </div>
        {!wifi.conectado && <p className="muted">{wifi.detalle || "No hay Wi-Fi conectado; puede ser Ethernet u otra interfaz."}</p>}
      </article>

      <article className="diag-card">
        <h3>DNS y DHCP</h3>
        <div className="kv">
          <Row label="DHCP" value={report.equipo.dhcpServidores.join(", ")} />
          <Row label="DNS" value={report.equipo.dnsConfigurados.join(", ")} />
        </div>
      </article>

      <article className="diag-card">
        <h3>Ruta de salida a Internet</h3>
        <div className="table-wrap">
          <table className="diag-table">
            <thead>
              <tr>
                <th>Destino</th>
                <th>Máscara</th>
                <th>Puerta</th>
                <th>Interfaz</th>
                <th>Métrica</th>
              </tr>
            </thead>
            <tbody>
              {report.equipo.rutas.slice(0, 16).map((ruta) => (
                <tr key={`${ruta.destino}-${ruta.interfaz}-${ruta.puertaEnlace}`}>
                  <td>{ruta.destino}</td>
                  <td>{ruta.mascara}</td>
                  <td>{ruta.puertaEnlace}</td>
                  <td>{ruta.interfaz}</td>
                  <td>{ruta.metrica}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>

      <article className="diag-card">
        <h3>IP pública, ISP y ASN</h3>
        <div className="kv">
          <Row label="IP pública" value={report.salida.ipPublica} />
          <Row label="ISP" value={report.salida.isp || report.salida.org} />
          <Row label="ASN" value={report.salida.asn} />
          <Row label="Ubicación" value={[report.salida.ciudad, report.salida.pais].filter(Boolean).join(", ")} />
          <Row label="Fuente" value={report.salida.fuente} />
        </div>
      </article>

      <article className="diag-card">
        <h3>Portal cautivo</h3>
        <p>{report.portalCautivo.detalle}</p>
        <ul className="diag-list">
          {report.portalCautivo.checks.map((check) => (
            <li key={check.url}>
              {check.coincide ? "Coincide" : "No coincide"} · {check.detalle}
            </li>
          ))}
        </ul>
      </article>

      <article className="diag-card">
        <h3>Dominios consultados</h3>
        {report.dns.length === 0 && <p className="muted">No se consultaron dominios en esta ejecución.</p>}
        {report.dns.map((item) => (
          <div key={item.dominio} className="diag-sub">
            <b>{item.dominio}</b>
            <p className="muted">
              A {item.a.join(", ") || "—"} · AAAA {item.aaaa.join(", ") || "—"} · CNAME {item.cname.join(", ") || "—"} · NS{" "}
              {item.ns.join(", ") || "—"} · MX {item.mx.join(", ") || "—"}
            </p>
            {item.txt.length > 0 && <p className="muted">TXT {item.txt.slice(0, 4).join(" | ")}</p>}
            {item.error && <p className="muted">{item.error}</p>}
          </div>
        ))}
      </article>

      <article className="diag-card">
        <h3>CDN, WAF, certificados, latencia y redirecciones</h3>
        {report.sondas.length === 0 && (
          <p className="muted">Las sondas GET/HEAD, TLS y CDN se ejecutan cuando confirma la autorización.</p>
        )}
        {report.sondas.map((sonda) => (
          <div key={sonda.dominio} className="diag-sub">
            <b>{sonda.dominio}</b>
            <p>
              <span className="tag-visible">{sonda.visibleDesdeEquipo ? "Visible desde mi equipo" : "No visible desde mi equipo"}</span>
              {" · "}
              <span className="tag-auth">{sonda.autorizadoParaAcceder ? "En alcance autorizado" : "Fuera del alcance autorizado"}</span>
            </p>
            <p className="muted">{sonda.detalle}</p>
            <div className="kv">
              <Row label="HTTP" value={sonda.statusCode ? `${sonda.metodo} ${sonda.statusCode}` : "sin respuesta"} />
              <Row label="Latencia" value={sonda.latencyMs != null ? `${sonda.latencyMs} ms` : undefined} />
              <Row label="Redirección" value={sonda.redireccion} />
              <Row label="CDN" value={sonda.cdn?.label || "Sin CDN detectado"} />
              <Row label="WAF / borde" value={sonda.waf?.label} />
              <Row label="ASN" value={sonda.asn} />
              <Row label="TLS" value={sonda.tls?.sujeto ? `${sonda.tls.sujeto} · ${sonda.tls.emisor || ""} · hasta ${sonda.tls.validoHasta || "n/d"}` : sonda.tls?.error} />
            </div>
            {sonda.tecnologias.length > 0 && <p className="muted">{sonda.tecnologias.join(" · ")}</p>}
          </div>
        ))}
      </article>

      <article className="diag-card">
        <h3>Traceroute</h3>
        {!report.traceroute && <p className="muted">El traceroute público se ejecuta tras confirmar la autorización.</p>}
        {report.traceroute && (
          <>
            <p>{report.traceroute.detalle}</p>
            <ul className="diag-list">
              {report.traceroute.saltos.map((salto) => (
                <li key={salto.hop}>
                  Salto {salto.hop}: {salto.ip || (salto.timeout ? "sin respuesta" : "n/d")}
                  {salto.rttMs != null ? ` · ${salto.rttMs} ms` : ""}
                </li>
              ))}
            </ul>
          </>
        )}
      </article>

      <article className="diag-card">
        <h3>Hallazgos</h3>
        <ul className="diag-list">
          {report.hallazgos.map((item) => (
            <li key={`${item.severidad}-${item.titulo}`}>
              <b>{item.severidad.toUpperCase()}</b> · {item.titulo}. {item.evidencia}
            </li>
          ))}
        </ul>
      </article>

      <article className="diag-card">
        <h3>Limitaciones y advertencias</h3>
        <ul className="diag-list">
          {report.limitaciones.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </article>
    </section>
  );
}
