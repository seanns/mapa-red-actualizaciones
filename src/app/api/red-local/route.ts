import { NextRequest, NextResponse } from "next/server";
import { hostEsLocal } from "@/lib/local-host";
import { leerRedLocal } from "@/lib/server/local-diagnostico";
import { rateLimit } from "@/lib/server/safe-target";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!hostEsLocal(request.headers.get("host"))) {
    return NextResponse.json(
      { error: "La lectura de la red local solo corre cuando la app se abre en localhost." },
      { status: 403 },
    );
  }
  if (!rateLimit("red-local", 30)) {
    return NextResponse.json({ error: "Demasiadas lecturas de red local." }, { status: 429 });
  }
  try {
    return NextResponse.json(await leerRedLocal());
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo leer la red local.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
