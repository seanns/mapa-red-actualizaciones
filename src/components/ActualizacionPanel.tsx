"use client";

export interface EstadoActualizacionVista {
  repositorio: string;
  rama: string;
  intervaloSegundos: number;
  versionLocal: string;
  escuchando: boolean;
  githubInstalado: boolean;
  sesionGithub: boolean;
  usuarioGithub: string;
  codigo: string;
  urlCodigo: string;
  login: "inactivo" | "esperando" | "listo" | "error";
  detalleLogin: string;
  registros: string[];
}

interface Props {
  estado: EstadoActualizacionVista | null;
  error: string;
  ocupado: boolean;
  onCodigo: () => void;
  onRevisar: () => void;
}

export function ActualizacionPanel({ estado, error, ocupado, onCodigo, onRevisar }: Props) {
  return (
    <aside className="panel show">
      <div className="panel-section">
        <h2>Actualización</h2>
        <p className="honesty">
          El actualizador escucha el repositorio público y aplica un commit nuevo. El código de GitHub aparece aquí para
          autorizar la creación de ese repositorio.
        </p>
      </div>
      <div className="panel-section">
        <h3>Código de GitHub</h3>
        {estado?.codigo ? (
          <>
            <p className="codigo-github">{estado.codigo}</p>
            <p className="muted">
              Ábralo en{" "}
              <a href={estado.urlCodigo || "https://github.com/login/device"} target="_blank" rel="noreferrer">
                github.com/login/device
              </a>
            </p>
          </>
        ) : (
          <p className="muted">{estado?.detalleLogin || "Pulse para obtener el código."}</p>
        )}
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn primary" type="button" onClick={onCodigo} disabled={ocupado || Boolean(estado?.sesionGithub)}>
            {estado?.sesionGithub ? "GitHub conectado" : "Mostrar código"}
          </button>
        </div>
      </div>
      <div className="panel-section">
        <h3>Repositorio</h3>
        <p>{estado?.repositorio || "Todavía no hay repositorio de actualización."}</p>
        <p className="muted">
          Rama {estado?.rama || "main"} · cada {estado?.intervaloSegundos || 180} s ·{" "}
          {estado?.escuchando ? "escuchando" : "en espera"}
        </p>
        {estado?.versionLocal ? <p className="muted">Versión instalada {estado.versionLocal.slice(0, 12)}</p> : null}
        {estado?.usuarioGithub ? <p className="muted">Cuenta {estado.usuarioGithub}</p> : null}
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn" type="button" onClick={onRevisar} disabled={ocupado || !estado?.repositorio}>
            Buscar actualización
          </button>
        </div>
        {error ? <p className="error-text">{error}</p> : null}
      </div>
      {estado?.registros?.length ? (
        <div className="panel-section">
          <h3>Últimas revisiones</h3>
          <ul className="diag-list">
            {estado.registros.map((linea) => (
              <li key={linea}>{linea}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </aside>
  );
}
