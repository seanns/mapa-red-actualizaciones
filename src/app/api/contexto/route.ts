import { NextRequest, NextResponse } from "next/server";
import { isPrivateOrReservedIpv4 } from "@/lib/ip";
import { clientIpFromHeaders } from "@/lib/server/safe-target";
import { lookupIpContext } from "@/lib/server/probes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const observed = clientIpFromHeaders(request.headers);
  const usable = observed && !observed.includes(":") && !isPrivateOrReservedIpv4(observed) ? observed : undefined;
  const context = await lookupIpContext(usable);
  return NextResponse.json({
    ...context,
    observedIp: observed ?? null,
    aviso:
      "La IP pública y la operadora se obtienen del lado del servidor a partir de la conexión del cliente. No es un escaneo de su LAN.",
  });
}
