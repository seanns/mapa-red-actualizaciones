import { NextRequest, NextResponse } from "next/server";
import { parseListaDominios } from "@/lib/diagnostico";
import { hostEsLocal } from "@/lib/local-host";
import { ejecutarDiagnostico } from "@/lib/server/local-diagnostico";
import { leerJsonLimitado, textoDestino } from "@/lib/server/request-guard";
import { rateLimit } from "@/lib/server/safe-target";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  if (!hostEsLocal(request.headers.get("host"))) {
    return NextResponse.json(
      {
        error:
          "El diagnóstico del equipo local solo corre cuando la app se abre en localhost. En un servidor remoto no se leen el Wi-Fi, DHCP ni la tabla de rutas de su PC.",
      },
      { status: 403 },
    );
  }

  if (!rateLimit("diagnostico", 8)) {
    return NextResponse.json({ error: "Demasiados diagnósticos. Espere un minuto." }, { status: 429 });
  }

  let body: {
    dominios?: string[] | string;
    traceroute?: string;
    autorizacionConfirmada?: boolean;
    alcance?: string[] | string;
  };
  try {
    body = await leerJsonLimitado<typeof body>(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "JSON inválido.";
    return NextResponse.json({ error: message.includes("JSON") ? "JSON inválido." : message }, { status: 400 });
  }

  const lista = (value: string[] | string | undefined) => {
    if (Array.isArray(value)) return value.slice(0, 12).flatMap((item) => parseListaDominios(String(item)));
    return parseListaDominios(typeof value === "string" ? value : "");
  };
  const dominios = lista(body.dominios).slice(0, 6);
  const alcance = (body.alcance == null ? dominios : lista(body.alcance)).slice(0, 6);
  const traceroute = body.traceroute == null ? undefined : textoDestino(body.traceroute) ?? undefined;

  try {
    const report = await ejecutarDiagnostico({
      dominios,
      traceroute,
      autorizacionConfirmada: Boolean(body.autorizacionConfirmada),
      alcance: alcance.length ? alcance : dominios,
    });
    return NextResponse.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo completar el diagnóstico.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
