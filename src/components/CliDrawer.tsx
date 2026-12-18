"use client";

import { useEffect, useRef, useState } from "react";
import type { LogLine } from "@/lib/types";

interface Props {
  open: boolean;
  lines: LogLine[];
  onToggle: () => void;
  onCommand: (command: string) => void;
}

function formatTime(ts: number): string {
  const date = new Date(ts);
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function CliDrawer({ open, lines, onToggle, onCommand }: Props) {
  const [value, setValue] = useState("");
  const [mounted, setMounted] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [lines, open]);

  return (
    <section className="cli">
      <div className="btn-row" style={{ padding: "6px 8px", justifyContent: "space-between" }}>
        <b style={{ fontSize: 12 }}>Consola CLI / Log en vivo</b>
        <button className="btn" type="button" onClick={onToggle}>
          {open ? "Ocultar" : "Mostrar"}
        </button>
      </div>
      {open && (
        <>
          <div className="cli-log" ref={logRef}>
            {lines.map((line) => (
              <div key={line.id} className={line.level}>
                {mounted ? `${formatTime(line.ts)} · ` : ""}
                {line.text}
              </div>
            ))}
          </div>
          <form
            className="cli-input"
            onSubmit={(e) => {
              e.preventDefault();
              if (!value.trim()) return;
              onCommand(value.trim());
              setValue("");
            }}
          >
            <span className="muted">mapa&gt;</span>
            <input
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="cdn www.cloudflare.com · ping 1.1.1.1 · help"
            />
            <button className="btn primary" type="submit">
              Enviar
            </button>
          </form>
        </>
      )}
    </section>
  );
}
