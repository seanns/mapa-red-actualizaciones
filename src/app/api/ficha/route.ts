import { NextRequest, NextResponse } from "next/server";
import { construirFichaPublica } from "@/lib/server/ficha-host";
import { leerJsonLimitado, textoDestino } from "@/lib/server/request-guard";
import { rateLimit } from "@/lib/server/safe-target";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  if (!rateLimit("ficha", 20)) {
    return NextResponse.json({ error: "Demasiadas fichas. Espere un minuto." }, { status: 429 });
  }

  let body: { target?: string };
  try {
    body = await leerJsonLimitado<typeof body>(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "JSON inválido.";
    return NextResponse.json({ error: message.includes("JSON") ? "JSON inválido." : message }, { status: 400 });
  }

  const target = textoDestino(body.target);
  if (!target) return NextResponse.json({ error: "Falta el destino." }, { status: 400 });

  try {
    const ficha = await construirFichaPublica(target);
    return NextResponse.json(ficha);
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo armar la ficha.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
