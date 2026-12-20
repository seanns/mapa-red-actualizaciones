import { NextRequest, NextResponse } from "next/server";
import { probePublicTarget } from "@/lib/server/probes";
import { leerJsonLimitado, puertosSonda, textoDestino } from "@/lib/server/request-guard";
import { rateLimit } from "@/lib/server/safe-target";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  if (!rateLimit("sonda", 50)) {
    return NextResponse.json({ error: "Demasiadas sondas. Espere un minuto." }, { status: 429 });
  }

  let body: { target?: string; ports?: number[] };
  try {
    body = await leerJsonLimitado<typeof body>(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "JSON inválido.";
    return NextResponse.json({ error: message.includes("JSON") ? "JSON inválido." : message }, { status: 400 });
  }

  const target = textoDestino(body.target);
  if (!target) return NextResponse.json({ error: "Falta el destino." }, { status: 400 });

  try {
    const result = await probePublicTarget(target, puertosSonda(body.ports));
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo sondear el destino.";
    return NextResponse.json(
      {
        target,
        method: "backend-dns",
        reachable: false,
        detail: message,
        blockedReason: message,
      },
      { status: 400 },
    );
  }
}
