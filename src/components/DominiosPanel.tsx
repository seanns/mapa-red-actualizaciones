"use client";

interface Props {
  dominio: string;
  autorizado: boolean;
  running: boolean;
  error: string;
  onDominio: (value: string) => void;
  onAutorizado: (value: boolean) => void;
  onRun: () => void;
}

export function DominiosPanel({ dominio, autorizado, running, error, onDominio, onAutorizado, onRun }: Props) {
  return (
    <aside className="panel show">
      <div className="panel-section">
        <h2>Escáner de dominios y subdominios</h2>
        <p className="honesty">
          Inventario de un dominio público autorizado: DNS, subdominios y certificados. Si confirma el alcance, también
          busca dominios asociados de la misma marca u otra evidencia pública y repite el proceso hasta que no quede
          otro asociado, con un tope de 2000 dominios y un límite de una hora. GET/HEAD solo para ver HTTP y CDN.
        </p>
        <label className="check-row" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={autorizado} onChange={(e) => onAutorizado(e.target.checked)} />
          <span>
            Confirmo que este dominio es mío o que tengo autorización para inventariar sus subdominios y dominios
            asociados públicos con DNS, certificados y GET/HEAD.
          </span>
        </label>
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn primary" type="button" onClick={onRun} disabled={running}>
            {running ? "Escaneando dominio…" : "Escanear dominio"}
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}
        {!autorizado && (
          <p className="muted">Sin confirmación solo se resuelve el DNS del dominio principal y del nombre indicado.</p>
        )}
      </div>
      <div className="panel-section">
        <h3>Dominio</h3>
        <input
          type="text"
          value={dominio}
          onChange={(e) => onDominio(e.target.value)}
          placeholder="cloudflare.com o www.cloudflare.com"
        />
        <p className="muted">Acepta el dominio principal o un subdominio. Las IP y los nombres locales se rechazan.</p>
      </div>
    </aside>
  );
}
