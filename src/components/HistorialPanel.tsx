"use client";

import { etiquetaEstado, etiquetaTipo, type ResumenTarea } from "@/lib/historial";

interface Props {
  tareas: ResumenTarea[];
  activaId: string | null;
  cargando: boolean;
  error: string;
  onActualizar: () => void;
  onAbrir: (id: string) => void;
}

function fecha(iso: string): string {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return iso;
  return value.toLocaleString("es");
}

export function HistorialPanel({ tareas, activaId, cargando, error, onActualizar, onAbrir }: Props) {
  return (
    <aside className="panel show">
      <div className="panel-section">
        <h2>Historial de tareas</h2>
        <p className="honesty">
          Aquí quedan los escaneos de dominios, los escaneos de red y los diagnósticos hechos en este equipo. Pulse una
          tarea para volver a ver el informe, el mapa, los dominios, el CDN y los asociados.
        </p>
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn" type="button" onClick={onActualizar} disabled={cargando}>
            {cargando ? "Cargando…" : "Actualizar"}
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}
      </div>
      <div className="panel-section">
        {!tareas.length && !cargando ? (
          <p className="muted">Todavía no hay tareas guardadas. Un escaneo de dominios, como el de Claro, aparece aquí al terminar o mientras sigue en curso.</p>
        ) : (
          <div className="historial-lista">
            {tareas.map((tarea) => (
              <button
                key={tarea.id}
                className={`historial-item ${activaId === tarea.id ? "active" : ""}`}
                type="button"
                onClick={() => onAbrir(tarea.id)}
              >
                <span className="historial-meta">
                  {etiquetaTipo(tarea.tipo)} · {etiquetaEstado(tarea.estado)}
                </span>
                <strong>{tarea.titulo}</strong>
                <span>{tarea.resumen}</span>
                <span className="muted">{fecha(tarea.creadoEn)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
