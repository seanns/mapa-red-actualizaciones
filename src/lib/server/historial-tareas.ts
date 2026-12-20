import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DiagnosticoConexion } from "../diagnostico";
import type { EscaneoDominios } from "../dominios";
import {
  idTareaValido,
  resumenDiagnostico,
  resumenEscaneoDominios,
  resumenMapa,
  type EstadoTarea,
  type ResumenTarea,
  type TareaHistorial,
  type TipoTarea,
} from "../historial";
import type { TopologyState } from "../types";

const MAX_TAREAS = 80;
const MAX_BYTES = 12_000_000;

export interface EscaneoDominioMemoria {
  id: string;
  dominio: string;
  estado: "corriendo" | "esperando-extension" | "listo" | "error";
  creadoEn: number;
  report?: EscaneoDominios;
  parcial?: EscaneoDominios;
  error?: string;
}

function carpeta(): string {
  return process.env.MAPA_HISTORIAL_DIR || path.join(process.cwd(), ".datos", "historial");
}

function rutaTarea(id: string): string {
  return path.join(carpeta(), `${id}.json`);
}

async function asegurarCarpeta() {
  await mkdir(carpeta(), { recursive: true });
}

function resumenDe(tarea: TareaHistorial): ResumenTarea {
  return {
    id: tarea.id,
    tipo: tarea.tipo,
    titulo: tarea.titulo,
    estado: tarea.estado,
    creadoEn: tarea.creadoEn,
    terminadoEn: tarea.terminadoEn,
    resumen: tarea.resumen,
  };
}

async function leerArchivo(id: string): Promise<TareaHistorial | null> {
  try {
    const raw = await readFile(rutaTarea(id), "utf8");
    const parsed = JSON.parse(raw) as TareaHistorial;
    if (!parsed || parsed.id !== id || !parsed.tipo) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function recortar() {
  const nombres = (await readdir(carpeta())).filter((name) => name.endsWith(".json"));
  if (nombres.length <= MAX_TAREAS) return;
  const tareas = (
    await Promise.all(
      nombres.map(async (name) => {
        const id = name.slice(0, -5);
        const tarea = idTareaValido(id) ? await leerArchivo(id) : null;
        return tarea ? { id, creadoEn: Date.parse(tarea.creadoEn) || 0 } : null;
      }),
    )
  )
    .filter((item): item is { id: string; creadoEn: number } => Boolean(item))
    .sort((a, b) => a.creadoEn - b.creadoEn);
  const sobran = tareas.length - MAX_TAREAS;
  for (const item of tareas.slice(0, Math.max(0, sobran))) {
    await unlink(rutaTarea(item.id)).catch(() => undefined);
  }
}

export async function guardarTarea(tarea: TareaHistorial): Promise<void> {
  if (!idTareaValido(tarea.id)) throw new Error("Identificador de tarea no válido.");
  const texto = JSON.stringify(tarea);
  if (texto.length > MAX_BYTES) throw new Error("La tarea es demasiado grande para guardarla.");
  await asegurarCarpeta();
  await writeFile(rutaTarea(tarea.id), texto, "utf8");
  await recortar();
}

export async function guardarEscaneoDominios(input: {
  id: string;
  dominio: string;
  creadoEn: number;
  estado: "listo" | "error";
  report?: EscaneoDominios;
  error?: string;
}): Promise<void> {
  const report = input.report;
  const tarea: TareaHistorial = {
    id: input.id,
    tipo: "dominios",
    titulo: report?.apex || input.dominio,
    estado: input.estado,
    creadoEn: new Date(input.creadoEn).toISOString(),
    terminadoEn: new Date().toISOString(),
    resumen: report ? resumenEscaneoDominios(report) : input.error || "El escaneo de dominios falló.",
    detalleDominios: report,
    error: input.error,
  };
  await guardarTarea(tarea);
}

function tareaDesdeMemoria(trabajo: EscaneoDominioMemoria): TareaHistorial {
  const report = trabajo.estado === "listo" ? trabajo.report : trabajo.parcial || trabajo.report;
  const enCurso = trabajo.estado === "corriendo" || trabajo.estado === "esperando-extension";
  const estado: EstadoTarea = enCurso ? "en-curso" : trabajo.estado === "error" ? "error" : "listo";
  return {
    id: trabajo.id,
    tipo: "dominios",
    titulo: report?.apex || trabajo.dominio,
    estado,
    creadoEn: new Date(trabajo.creadoEn).toISOString(),
    terminadoEn: enCurso ? undefined : new Date().toISOString(),
    resumen: report
      ? resumenEscaneoDominios(report)
      : enCurso
        ? "Escaneo de dominios en curso."
        : trabajo.error || "El escaneo de dominios falló.",
    detalleDominios: report,
    error: trabajo.error,
  };
}

export async function sincronizarEscaneosDominios(trabajos: EscaneoDominioMemoria[]): Promise<void> {
  for (const trabajo of trabajos) {
    if (trabajo.estado !== "listo" && trabajo.estado !== "error") continue;
    const existente = await leerArchivo(trabajo.id);
    if (existente?.estado === "listo" || existente?.estado === "error") continue;
    await guardarEscaneoDominios({
      id: trabajo.id,
      dominio: trabajo.dominio,
      creadoEn: trabajo.creadoEn,
      estado: trabajo.estado,
      report: trabajo.report || trabajo.parcial,
      error: trabajo.error,
    }).catch(() => undefined);
  }
}

export async function listarHistorial(trabajos: EscaneoDominioMemoria[]): Promise<ResumenTarea[]> {
  await sincronizarEscaneosDominios(trabajos);
  await asegurarCarpeta();
  const nombres = (await readdir(carpeta())).filter((name) => name.endsWith(".json"));
  const guardadas = (
    await Promise.all(
      nombres.map(async (name) => {
        const id = name.slice(0, -5);
        return idTareaValido(id) ? leerArchivo(id) : null;
      }),
    )
  ).filter((item): item is TareaHistorial => Boolean(item));

  const porId = new Map<string, ResumenTarea>();
  for (const tarea of guardadas) porId.set(tarea.id, resumenDe(tarea));
  for (const trabajo of trabajos) {
    if (trabajo.estado === "corriendo" || trabajo.estado === "esperando-extension") {
      porId.set(trabajo.id, resumenDe(tareaDesdeMemoria(trabajo)));
    } else if (!porId.has(trabajo.id)) {
      porId.set(trabajo.id, resumenDe(tareaDesdeMemoria(trabajo)));
    }
  }
  return [...porId.values()].sort((a, b) => Date.parse(b.creadoEn) - Date.parse(a.creadoEn));
}

export async function leerHistorial(id: string, trabajos: EscaneoDominioMemoria[]): Promise<TareaHistorial | null> {
  const vivo = trabajos.find((trabajo) => trabajo.id === id);
  if (vivo && (vivo.estado === "corriendo" || vivo.estado === "esperando-extension")) return tareaDesdeMemoria(vivo);
  const guardada = await leerArchivo(id);
  if (guardada) return guardada;
  if (vivo) {
    if (vivo.estado === "listo" || vivo.estado === "error") {
      await guardarEscaneoDominios({
        id: vivo.id,
        dominio: vivo.dominio,
        creadoEn: vivo.creadoEn,
        estado: vivo.estado,
        report: vivo.report || vivo.parcial,
        error: vivo.error,
      }).catch(() => undefined);
    }
    return tareaDesdeMemoria(vivo);
  }
  return null;
}

function mapaValido(value: unknown): value is TopologyState {
  if (!value || typeof value !== "object") return false;
  const mapa = value as TopologyState;
  return (
    typeof mapa.title === "string" &&
    Array.isArray(mapa.nodes) &&
    Array.isArray(mapa.links) &&
    mapa.nodes.length <= 800 &&
    mapa.links.length <= 3000
  );
}

function diagnosticoValido(value: unknown): value is DiagnosticoConexion {
  if (!value || typeof value !== "object") return false;
  const report = value as DiagnosticoConexion;
  return report.modo === "Diagnóstico de mi conexión" && typeof report.generadoEn === "string" && Array.isArray(report.sondas);
}

export async function guardarTareaCliente(input: {
  tipo: TipoTarea;
  detalleMapa?: unknown;
  detalleDiagnostico?: unknown;
}): Promise<ResumenTarea> {
  if (input.tipo === "escaneo") {
    if (!mapaValido(input.detalleMapa)) throw new Error("El mapa de esa tarea no es válido.");
    const tarea: TareaHistorial = {
      id: randomUUID(),
      tipo: "escaneo",
      titulo: input.detalleMapa.title.slice(0, 120) || "Escaneo de red",
      estado: "listo",
      creadoEn: new Date().toISOString(),
      terminadoEn: new Date().toISOString(),
      resumen: resumenMapa(input.detalleMapa),
      detalleMapa: input.detalleMapa,
    };
    await guardarTarea(tarea);
    return resumenDe(tarea);
  }
  if (input.tipo === "diagnostico") {
    if (!diagnosticoValido(input.detalleDiagnostico)) throw new Error("El diagnóstico de esa tarea no es válido.");
    const tarea: TareaHistorial = {
      id: randomUUID(),
      tipo: "diagnostico",
      titulo: "Diagnóstico de mi conexión",
      estado: "listo",
      creadoEn: input.detalleDiagnostico.generadoEn,
      terminadoEn: new Date().toISOString(),
      resumen: resumenDiagnostico(input.detalleDiagnostico),
      detalleDiagnostico: input.detalleDiagnostico,
    };
    await guardarTarea(tarea);
    return resumenDe(tarea);
  }
  throw new Error("Ese tipo de tarea no se guarda desde el navegador.");
}
