import { NextResponse } from "next/server";
import { lookupIpContext } from "@/lib/server/probes";
import { rateLimit } from "@/lib/server/safe-target";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!rateLimit("contexto", 30)) {
    return NextResponse.json({ error: "Demasiadas consultas de contexto." }, { status: 429 });
  }
  const context = await lookupIpContext();
  return NextResponse.json({
    ...context,
    observedIp: null,
    aviso:
      "La IP pública y la operadora se obtienen del lado del servidor a partir de la conexión de este equipo. No es un escaneo de su LAN.",
  });
}
