import { NextRequest, NextResponse } from "next/server";
import { hostEsLocal } from "@/lib/local-host";
import { leerJsonLimitado, textoDestino } from "@/lib/server/request-guard";
import { rateLimit } from "@/lib/server/safe-target";
import {
  controlarEscaneoDominios,
  idEscaneoValido,
  iniciarEscaneoDominios,
  leerEscaneoDominios,
} from "@/lib/server/escaneo-dominios-job";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

function rechazoHost() {
  return NextResponse.json({ error: "El escáner de dominios solo responde en localhost." }, { status: 403 });
}

export async function GET(request: NextRequest) {
  if (!hostEsLocal(request.headers.get("host"))) return rechazoHost();
  if (!rateLimit("dominios-estado", 120)) {
    return NextResponse.json({ error: "Demasiadas consultas del escaneo. Espere un momento." }, { status: 429 });
  }
  const id = idEscaneoValido(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Falta el identificador del escaneo." }, { status: 400 });
  const vista = leerEscaneoDominios(id);
  if (!vista) return NextResponse.json({ error: "Ese escaneo ya no está disponible." }, { status: 404 });
  return NextResponse.json(vista);
}

export async function POST(request: NextRequest) {
  if (!hostEsLocal(request.headers.get("host"))) return rechazoHost();

  let body: { dominio?: string; autorizacionConfirmada?: boolean; id?: string; accion?: string };
  try {
    body = await leerJsonLimitado<typeof body>(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "JSON inválido.";
    return NextResponse.json({ error: message.includes("JSON") ? "JSON inválido." : message }, { status: 400 });
  }

  if (body.accion) {
    if (!rateLimit("dominios-control", 30)) {
      return NextResponse.json({ error: "Demasiadas órdenes sobre el escaneo. Espere un momento." }, { status: 429 });
    }
    const id = idEscaneoValido(body.id);
    if (!id) return NextResponse.json({ error: "Falta el identificador del escaneo." }, { status: 400 });
    if (body.accion !== "extender" && body.accion !== "terminar") {
      return NextResponse.json({ error: "La orden del escaneo no es válida." }, { status: 400 });
    }
    const vista = controlarEscaneoDominios(id, body.accion);
    if (!vista) return NextResponse.json({ error: "Ese escaneo ya no está disponible." }, { status: 404 });
    return NextResponse.json(vista);
  }

  if (!rateLimit("dominios", 6)) {
    return NextResponse.json({ error: "Demasiados escaneos de dominios. Espere un minuto." }, { status: 429 });
  }

  const dominio = textoDestino(body.dominio);
  if (!dominio) return NextResponse.json({ error: "Falta el dominio." }, { status: 400 });

  try {
    const vista = iniciarEscaneoDominios({
      dominio,
      autorizacionConfirmada: Boolean(body.autorizacionConfirmada),
    });
    return NextResponse.json(vista);
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo escanear el dominio.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
