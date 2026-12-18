import { NextRequest, NextResponse } from "next/server";
import { clientIpFromHeaders, rateLimit } from "@/lib/server/safe-target";
import { probePublicTarget } from "@/lib/server/probes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  const ip = clientIpFromHeaders(request.headers) || "anon";
  if (!rateLimit(`sonda:${ip}`, 50)) {
    return NextResponse.json({ error: "Demasiadas sondas. Espere un minuto." }, { status: 429 });
  }

  let body: { target?: string; ports?: number[] };
  try {
    body = (await request.json()) as { target?: string; ports?: number[] };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const target = body.target?.trim();
  if (!target) return NextResponse.json({ error: "Falta el destino." }, { status: 400 });

  try {
    const result = await probePublicTarget(target, body.ports);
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
