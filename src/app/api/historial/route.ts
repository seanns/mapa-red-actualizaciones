import { NextRequest, NextResponse } from "next/server";
import { hostEsLocal } from "@/lib/local-host";
import { idTareaValido } from "@/lib/historial";
import { leerJsonLimitado } from "@/lib/server/request-guard";
import { rateLimit } from "@/lib/server/safe-target";
import { trabajosDominiosParaHistorial } from "@/lib/server/escaneo-dominios-job";
import { guardarTareaCliente, leerHistorial, listarHistorial } from "@/lib/server/historial-tareas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function rechazoHost() {
  return NextResponse.json({ error: "El historial de tareas solo responde en localhost." }, { status: 403 });
}

export async function GET(request: NextRequest) {
  if (!hostEsLocal(request.headers.get("host"))) return rechazoHost();
  if (!rateLimit("historial-leer", 90)) {
    return NextResponse.json({ error: "Demasiadas consultas del historial. Espere un momento." }, { status: 429 });
  }
  const trabajos = trabajosDominiosParaHistorial();
  const idParam = request.nextUrl.searchParams.get("id");
  if (!idParam) {
    const tareas = await listarHistorial(trabajos);
    return NextResponse.json({ tareas });
  }
  const id = idTareaValido(idParam);
  if (!id) return NextResponse.json({ error: "Falta el identificador de la tarea." }, { status: 400 });
  const tarea = await leerHistorial(id, trabajos);
  if (!tarea) return NextResponse.json({ error: "Esa tarea ya no está en el historial." }, { status: 404 });
  return NextResponse.json(tarea);
}

export async function POST(request: NextRequest) {
  if (!hostEsLocal(request.headers.get("host"))) return rechazoHost();
  if (!rateLimit("historial-guardar", 30)) {
    return NextResponse.json({ error: "Demasiadas tareas guardadas. Espere un momento." }, { status: 429 });
  }
  let body: { tipo?: string; detalleMapa?: unknown; detalleDiagnostico?: unknown };
  try {
    body = await leerJsonLimitado<typeof body>(request, 2_000_000);
  } catch (error) {
    const message = error instanceof Error ? error.message : "JSON inválido.";
    return NextResponse.json({ error: message.includes("JSON") ? "JSON inválido." : message }, { status: 400 });
  }
  if (body.tipo !== "escaneo" && body.tipo !== "diagnostico") {
    return NextResponse.json({ error: "Ese tipo de tarea no se guarda desde el navegador." }, { status: 400 });
  }
  try {
    const tarea = await guardarTareaCliente({
      tipo: body.tipo,
      detalleMapa: body.detalleMapa,
      detalleDiagnostico: body.detalleDiagnostico,
    });
    return NextResponse.json(tarea);
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo guardar la tarea.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
