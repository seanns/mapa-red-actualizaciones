"use client";

import type { EscaneoDominios } from "@/lib/dominios";

interface Props {
  report: EscaneoDominios | null;
  running: boolean;
  progreso?: string;
  onExport: () => void;
  onExportTxt?: () => void;
  onExportExcel?: () => void;
  onShowMap?: () => void;
}

export function DominiosVista({ report, running, progreso, onExport, onExportTxt, onExportExcel, onShowMap }: Props) {
  if (running && !report) {
    return (
      <section className="diag-report">
        <h2>Escáner de dominios y subdominios</h2>
        <p className="muted">{progreso || "Consultando DNS, certificados públicos y, si autorizó, GET/HEAD…"}</p>
      </section>
    );
  }

  if (running && report) {
    return (
      <section className="diag-report">
        <div className="diag-head">
          <div>
            <h2>Informe parcial · {report.apex}</h2>
            <p className="muted">{progreso || "El escaneo sigue. Los nombres aparecen a medida que se confirman."}</p>
          </div>
          <div className="btn-row">
            {onShowMap && (
              <button className="btn primary" type="button" onClick={onShowMap}>
                Ver en el mapa
              </button>
            )}
          </div>
        </div>
        <article className="diag-card">
          <h3>Nombres hallados hasta ahora</h3>
          <p className="muted">
            {report.subdominios.length} nombres · asociados {report.asociados?.length ?? 0}
          </p>
          <ul className="diag-list">
            {report.subdominios.map((item) => (
              <li key={item.nombre}>
                {item.nombre}
                {item.a[0] ? ` · ${item.a[0]}` : ""}
              </li>
            ))}
          </ul>
        </article>
        {report.asociados?.length ? (
          <article className="diag-card">
            <h3>Dominios asociados</h3>
            <ul className="diag-list">
              {report.asociados.map((item) => (
                <li key={item.apex}>
                  {item.apex} · desde {item.desde} · {item.evidencia}
                </li>
              ))}
            </ul>
          </article>
        ) : null}
        {report.certificados?.length ? (
          <article className="diag-card">
            <h3>Certificados observados</h3>
            <ul className="diag-list">
              {report.certificados.map((item) => (
                <li key={item.host}>
                  {item.host}
                  {item.organizacion ? ` · titular ${item.organizacion}` : ""}
                  {item.nombres.length ? ` · ${item.nombres.slice(0, 8).join(", ")}` : ""}
                </li>
              ))}
            </ul>
          </article>
        ) : null}
      </section>
    );
  }

  if (!report) {
    return (
      <section className="diag-report">
        <h2>Escáner de dominios y subdominios</h2>
        <p className="honesty">
          Indique un dominio autorizado y pulse «Escanear dominio». El resultado muestra DNS, subdominios hallados y CDN
          cuando hay respuesta HTTP.
        </p>
      </section>
    );
  }

  return (
    <section className="diag-report">
      <div className="diag-head">
        <div>
          <h2>Informe · {report.apex}</h2>
          <p className="muted">
            {report.generadoEn} · entrada {report.entrada} · {report.subdominios.length} nombres · asociados{" "}
            {report.asociados?.length ?? 0} · DNS habitual {report.fuentes.dnsComun} · CT {report.fuentes.certificados}
          </p>
        </div>
        <div className="btn-row">
          {onShowMap && (
            <button className="btn primary" type="button" onClick={onShowMap}>
              Ver en el mapa
            </button>
          )}
          <button className="btn" type="button" onClick={onExport}>
            Exportar JSON
          </button>
          {onExportTxt && (
            <button className="btn" type="button" onClick={onExportTxt}>
              TXT
            </button>
          )}
          {onExportExcel && (
            <button className="btn" type="button" onClick={onExportExcel}>
              Excel
            </button>
          )}
        </div>
      </div>

      <article className="diag-card">
        <h3>DNS del dominio principal</h3>
        <div className="kv">
          <span>A</span>
          <b>{report.dnsApex.a.join(", ") || "—"}</b>
          <span>AAAA</span>
          <b>{report.dnsApex.aaaa.join(", ") || "—"}</b>
          <span>CNAME</span>
          <b>{report.dnsApex.cname.join(", ") || "—"}</b>
          <span>NS</span>
          <b>{report.dnsApex.ns.join(", ") || "—"}</b>
          <span>MX</span>
          <b>{report.dnsApex.mx.join(", ") || "—"}</b>
        </div>
        {report.dnsApex.error && <p className="muted">{report.dnsApex.error}</p>}
      </article>

      <article className="diag-card">
        <h3>Subdominios y nombres hallados</h3>
        <div className="table-wrap">
          <table className="diag-table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Fuente</th>
                <th>IP</th>
                <th>HTTP</th>
                <th>CDN</th>
              </tr>
            </thead>
            <tbody>
              {report.subdominios.map((item) => (
                <tr key={item.nombre}>
                  <td>{item.nombre}</td>
                  <td>{item.fuente}</td>
                  <td>{item.a.join(", ") || "—"}</td>
                  <td>{item.httpStatus ?? "—"}</td>
                  <td>{item.cdn?.badge || (item.cdn ? "Sin CDN detectado" : "—")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>

      {report.asociados?.length ? (
        <article className="diag-card">
          <h3>Dominios asociados</h3>
          <ul className="diag-list">
            {report.asociados.map((item) => (
              <li key={item.apex}>
                {item.apex} · desde {item.desde} · {item.evidencia}
              </li>
            ))}
          </ul>
        </article>
      ) : null}

      {report.certificados?.length ? (
        <article className="diag-card">
          <h3>Certificados observados</h3>
          <ul className="diag-list">
            {report.certificados.map((item) => (
              <li key={item.host}>
                {item.host}
                {item.organizacion ? ` · titular ${item.organizacion}` : ""}
                {item.nombres.length ? ` · ${item.nombres.join(", ")}` : ""}
              </li>
            ))}
          </ul>
        </article>
      ) : null}

      {report.servidores?.length ? (
        <article className="diag-card">
          <h3>Servidores hallados</h3>
          <ul className="diag-list">
            {report.servidores.map((item) => (
              <li key={`${item.rol}-${item.nombre}`}>
                {item.rol.toUpperCase()} · {item.nombre}
                {item.a.length ? ` · ${item.a.join(", ")}` : ""}
                {item.cdn?.badge ? ` · ${item.cdn.badge}` : ""}
              </li>
            ))}
          </ul>
        </article>
      ) : null}

      <article className="diag-card">
        <h3>Limitaciones</h3>
        <ul className="diag-list">
          {report.limitaciones.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </article>
    </section>
  );
}
