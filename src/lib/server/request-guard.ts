const MAX_JSON_BYTES = 16_384;

export async function leerJsonLimitado<T>(request: Request, maxBytes = MAX_JSON_BYTES): Promise<T> {
  const declared = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error("El cuerpo de la petición es demasiado grande.");
  }
  const text = await request.text();
  if (text.length > maxBytes) {
    throw new Error("El cuerpo de la petición es demasiado grande.");
  }
  if (!text.trim()) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("JSON inválido.");
  }
}

export function textoDestino(value: unknown, max = 253): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

export function puertosSonda(input: unknown, fallback = [443, 80, 53]): number[] {
  if (input == null) return fallback;
  if (!Array.isArray(input)) throw new Error("La lista de puertos no es válida.");
  const out: number[] = [];
  for (const item of input) {
    const port = typeof item === "number" ? item : Number(item);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("Hay un puerto fuera del rango 1-65535.");
    }
    if (!out.includes(port)) out.push(port);
    if (out.length >= 8) break;
  }
  if (!out.length) throw new Error("Indique al menos un puerto TCP válido.");
  return out;
}
