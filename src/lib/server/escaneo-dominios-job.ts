import { randomUUID } from "node:crypto";
import type { AvanceEscaneoDominios, EscaneoDominios, VistaEscaneoDominios } from "../dominios";
import { ejecutarEscaneoDominios, type DecisionTiempo } from "./escaner-dominios";
import { guardarEscaneoDominios, type EscaneoDominioMemoria } from "./historial-tareas";

export type EstadoEscaneoDominios = "corriendo" | "esperando-extension" | "listo" | "error";

interface Trabajo {
  id: string;
  dominio: string;
  estado: EstadoEscaneoDominios;
  sinLimiteTiempo: boolean;
  cancelado: boolean;
  progreso: AvanceEscaneoDominios | null;
  parcial?: EscaneoDominios;
  report?: EscaneoDominios;
  error?: string;
  resolver?: (decision: DecisionTiempo) => void;
  creadoEn: number;
}

const globalTrabajos = globalThis as typeof globalThis & {
  __mapaEscaneosDominios?: Map<string, Trabajo>;
};

function trabajos(): Map<string, Trabajo> {
  if (!globalTrabajos.__mapaEscaneosDominios) globalTrabajos.__mapaEscaneosDominios = new Map();
  return globalTrabajos.__mapaEscaneosDominios;
}

function limpiarViejos() {
  const limite = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, trabajo] of trabajos()) {
    if (trabajo.creadoEn < limite && trabajo.estado !== "corriendo" && trabajo.estado !== "esperando-extension") {
      trabajos().delete(id);
    }
  }
}

function vista(trabajo: Trabajo): VistaEscaneoDominios {
  return {
    id: trabajo.id,
    estado: trabajo.estado,
    sinLimiteTiempo: trabajo.sinLimiteTiempo,
    progreso: trabajo.progreso,
    report: trabajo.estado === "listo" ? trabajo.report : trabajo.parcial,
    error: trabajo.error,
  };
}

export function idEscaneoValido(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

export function leerEscaneoDominios(id: string): VistaEscaneoDominios | null {
  const trabajo = trabajos().get(id);
  return trabajo ? vista(trabajo) : null;
}

export function trabajosDominiosParaHistorial(): EscaneoDominioMemoria[] {
  return [...trabajos().values()].map((trabajo) => ({
    id: trabajo.id,
    dominio: trabajo.dominio || trabajo.report?.entrada || trabajo.parcial?.entrada || "dominio",
    estado: trabajo.estado,
    creadoEn: trabajo.creadoEn,
    report: trabajo.report,
    parcial: trabajo.parcial,
    error: trabajo.error,
  }));
}

function archivarTrabajo(trabajo: Trabajo) {
  if (trabajo.estado !== "listo" && trabajo.estado !== "error") return;
  void guardarEscaneoDominios({
    id: trabajo.id,
    dominio: trabajo.dominio || trabajo.report?.entrada || "dominio",
    creadoEn: trabajo.creadoEn,
    estado: trabajo.estado,
    report: trabajo.report || trabajo.parcial,
    error: trabajo.error,
  }).catch(() => undefined);
}

export function controlarEscaneoDominios(id: string, accion: "extender" | "terminar"): VistaEscaneoDominios | null {
  const trabajo = trabajos().get(id);
  if (!trabajo) return null;
  if (accion === "extender") {
    trabajo.sinLimiteTiempo = true;
    if (trabajo.estado === "esperando-extension") {
      trabajo.estado = "corriendo";
      trabajo.resolver?.("extender");
      trabajo.resolver = undefined;
    }
  } else {
    trabajo.cancelado = true;
    if (trabajo.estado === "esperando-extension") {
      trabajo.estado = "corriendo";
      trabajo.resolver?.("terminar");
      trabajo.resolver = undefined;
    }
  }
  return vista(trabajo);
}

function cancelarActivos() {
  for (const trabajo of trabajos().values()) {
    if (trabajo.estado !== "corriendo" && trabajo.estado !== "esperando-extension") continue;
    trabajo.cancelado = true;
    if (trabajo.estado === "esperando-extension") {
      trabajo.estado = "corriendo";
      trabajo.resolver?.("terminar");
      trabajo.resolver = undefined;
    }
  }
}

export function iniciarEscaneoDominios(input: {
  dominio: string;
  autorizacionConfirmada: boolean;
}): VistaEscaneoDominios {
  limpiarViejos();
  cancelarActivos();
  const trabajo: Trabajo = {
    id: randomUUID(),
    dominio: input.dominio,
    estado: "corriendo",
    sinLimiteTiempo: false,
    cancelado: false,
    progreso: null,
    creadoEn: Date.now(),
  };
  trabajos().set(trabajo.id, trabajo);

  void ejecutarEscaneoDominios({
    dominio: input.dominio,
    autorizacionConfirmada: input.autorizacionConfirmada,
    control: {
      sinLimiteTiempo: () => trabajo.sinLimiteTiempo,
      cancelado: () => trabajo.cancelado,
      onAvance: (avance) => {
        trabajo.progreso = avance;
      },
      onParcial: (report) => {
        trabajo.parcial = report;
        trabajo.progreso = {
          apexActual: trabajo.progreso?.apexActual || report.apex,
          dominios: 1 + (report.asociados?.length ?? 0),
          nombres: report.subdominios.length,
          asociados: report.asociados?.length ?? 0,
        };
      },
      alPedirExtension: () =>
        new Promise<DecisionTiempo>((resolve) => {
          if (trabajo.cancelado) {
            resolve("terminar");
            return;
          }
          if (trabajo.sinLimiteTiempo) {
            resolve("extender");
            return;
          }
          trabajo.estado = "esperando-extension";
          trabajo.resolver = resolve;
        }),
    },
  })
    .then((report) => {
      trabajo.report = report;
      trabajo.estado = "listo";
      trabajo.resolver = undefined;
      archivarTrabajo(trabajo);
    })
    .catch((error: unknown) => {
      trabajo.estado = "error";
      trabajo.error = error instanceof Error ? error.message : "No se pudo escanear el dominio.";
      trabajo.resolver = undefined;
      archivarTrabajo(trabajo);
    });

  return vista(trabajo);
}
