const HOST_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|::1)(?::\d{1,5})?$/i;

export function hostEsLocal(hostHeader: string | null | undefined): boolean {
  if (!hostHeader) return false;
  return HOST_LOCAL.test(hostHeader.trim());
}

export function urlAgenteLocal(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    return url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]" || url.hostname === "::1";
  } catch {
    return false;
  }
}
