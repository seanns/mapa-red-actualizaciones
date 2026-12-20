import { NextRequest, NextResponse } from "next/server";
import { hostEsLocal } from "@/lib/local-host";
import { iniciarLoginGithub, leerEstadoActualizacion, revisarActualizacion } from "@/lib/server/actualizacion";
import { leerJsonLimitado } from "@/lib/server/request-guard";
import { rateLimit } from "@/lib/server/safe-target";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function rechazoHost() {
  return NextResponse.json({ error: "La actualización solo responde en localhost." }, { status: 403 });
}

export async function GET(request: NextRequest) {
  if (!hostEsLocal(request.headers.get("host"))) return rechazoHost();
  if (!rateLimit("actualizacion-leer", 60)) {
    return NextResponse.json({ error: "Demasiadas consultas de actualización. Espere un momento." }, { status: 429 });
  }
  try {
    return NextResponse.json(leerEstadoActualizacion());
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo leer el estado de actualización.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  if (!hostEsLocal(request.headers.get("host"))) return rechazoHost();
  if (!rateLimit("actualizacion-accion", 8)) {
    return NextResponse.json({ error: "Demasiadas órdenes de actualización. Espere un momento." }, { status: 429 });
  }
  let body: { accion?: string };
  try {
    body = await leerJsonLimitado<typeof body>(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "JSON inválido.";
    return NextResponse.json({ error: message.includes("JSON") ? "JSON inválido." : message }, { status: 400 });
  }
  try {
    if (body.accion === "login") return NextResponse.json(iniciarLoginGithub());
    if (body.accion === "revisar") return NextResponse.json(revisarActualizacion());
    return NextResponse.json({ error: "La orden de actualización no es válida." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo completar la actualización.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
