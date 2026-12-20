import type { DiagnosticoConexion } from "./diagnostico";
import type { EscaneoDominios } from "./dominios";
import type { TopologyState } from "./types";

export type TipoTarea = "dominios" | "escaneo" | "diagnostico";
export type EstadoTarea = "en-curso" | "listo" | "error";

export interface ResumenTarea {
  id: string;
  tipo: TipoTarea;
  titulo: string;
  estado: EstadoTarea;
  creadoEn: string;
  terminadoEn?: string;
  resumen: string;
}

export interface TareaHistorial extends ResumenTarea {
  detalleDominios?: EscaneoDominios;
  detalleDiagnostico?: DiagnosticoConexion;
  detalleMapa?: TopologyState;
  error?: string;
}

const ID_TAREA = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function idTareaValido(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return ID_TAREA.test(id) ? id : null;
}

export function resumenEscaneoDominios(report: EscaneoDominios): string {
  const nombres = report.subdominios.length;
  const asociados = report.asociados?.length ?? 0;
  const servidores = report.servidores?.length ?? 0;
  const cdn = report.subdominios.filter((item) => item.cdn?.detected).length;
  return `${nombres} nombres · ${asociados} asociados · ${servidores} servidores · ${cdn} con CDN`;
}

export function resumenMapa(topology: TopologyState): string {
  return `${topology.nodes.length} nodos · ${topology.links.length} enlaces · ${topology.scanMode}`;
}

export function resumenDiagnostico(report: DiagnosticoConexion): string {
  const ip = report.salida.ipPublica || "IP pública n/d";
  const isp = report.salida.isp || report.salida.org || "operadora n/d";
  return `${ip} · ${isp} · ${report.sondas.length} sondas`;
}

export function etiquetaTipo(tipo: TipoTarea): string {
  if (tipo === "dominios") return "Dominios";
  if (tipo === "diagnostico") return "Diagnóstico";
  return "Escaneo";
}

export function etiquetaEstado(estado: EstadoTarea): string {
  if (estado === "en-curso") return "En curso";
  if (estado === "error") return "Error";
  return "Terminada";
}
