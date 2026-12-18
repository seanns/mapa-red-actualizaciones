"use client";

interface Props {
  text: string;
  summary: string;
  onText: (value: string) => void;
  onParse: () => void;
  onFile: (file: File) => void;
}

export function ImportPanel({ text, summary, onText, onParse, onFile }: Props) {
  return (
    <aside className="panel show">
      <div className="panel-section">
        <h2>Parser / Importador</h2>
        <p className="honesty">
          Pegue salida real de `ping`, `traceroute`/`tracert`, `arp -a`, `ip addr`, `ipconfig` o `nmap`. El mapa se
          llena solo con hosts, saltos y latencias que aparezcan en ese texto. No se completan datos faltantes.
        </p>
      </div>
      <div className="panel-section">
        <textarea
          value={text}
          onChange={(e) => onText(e.target.value)}
          placeholder="Pegue aquí la salida de ping, traceroute, arp -a, nmap o el JSON del agente…"
        />
        <div className="btn-row" style={{ marginTop: 8 }}>
          <button className="btn primary" type="button" onClick={onParse}>
            Interpretar y dibujar
          </button>
          <label className="btn">
            Subir archivo
            <input
              type="file"
              accept=".txt,.log,.json,.nmap"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onFile(file);
              }}
            />
          </label>
        </div>
        {summary && <p className="muted">{summary}</p>}
      </div>
    </aside>
  );
}
