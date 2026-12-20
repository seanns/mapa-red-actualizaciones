import dns from "node:dns/promises";
import { NextRequest, NextResponse } from "next/server";
import { isIpv4, isPrivateOrReservedIpv4 } from "@/lib/ip";
import { textoDestino } from "@/lib/server/request-guard";
import { rateLimit, resolvePublicTarget } from "@/lib/server/safe-target";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!rateLimit("dns", 60)) {
    return NextResponse.json({ error: "Demasiadas consultas DNS." }, { status: 429 });
  }
  const host = textoDestino(request.nextUrl.searchParams.get("host"));
  if (!host) return NextResponse.json({ error: "Falta host." }, { status: 400 });
  try {
    const resolved = await resolvePublicTarget(host);
    const a = (await dns.resolve4(resolved.hostname).catch(() => resolved.publicAddresses)).filter(
      (ip) => isIpv4(ip) && !isPrivateOrReservedIpv4(ip),
    );
    const aaaa = await dns.resolve6(resolved.hostname).catch(() => []);
    return NextResponse.json({ host: resolved.hostname, a, aaaa, method: "backend-dns" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "DNS falló";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
