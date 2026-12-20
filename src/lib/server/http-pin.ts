import http from "node:http";
import https from "node:https";
import { isIpv4, isPrivateOrReservedIpv4 } from "../ip";

export interface HttpPinResult {
  ok: boolean;
  statusCode?: number;
  headers: Record<string, string>;
  body: string;
  latencyMs: number;
  error?: string;
}

function headersToRecord(headers: http.IncomingHttpHeaders): Record<string, string> {
  const record: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value == null) continue;
    record[key.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value);
  }
  return record;
}

export function requestPinned(input: {
  protocol: "http" | "https";
  hostname: string;
  ip: string;
  method?: "GET" | "HEAD";
  path?: string;
  timeoutMs?: number;
  maxBytes?: number;
  userAgent?: string;
}): Promise<HttpPinResult> {
  const timeoutMs = input.timeoutMs ?? 4000;
  const maxBytes = input.maxBytes ?? 0;
  const method = input.method ?? "GET";

  return new Promise((resolve) => {
    const start = Date.now();
    let settled = false;
    const finish = (result: HttpPinResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const path = input.path && input.path.startsWith("/") && !/[\s\r\n]/.test(input.path) ? input.path : "/";

    if (!isIpv4(input.ip) || isPrivateOrReservedIpv4(input.ip)) {
      finish({
        ok: false,
        headers: {},
        body: "",
        latencyMs: 0,
        error: "La sonda solo conecta a la IP pública ya validada.",
      });
      return;
    }

    const lib = input.protocol === "https" ? https : http;
    const req = lib.request(
      {
        host: input.ip,
        port: input.protocol === "https" ? 443 : 80,
        path,
        method,
        timeout: timeoutMs,
        servername: input.protocol === "https" && !isIpv4(input.hostname) ? input.hostname : undefined,
        headers: {
          Host: input.hostname,
          "User-Agent": input.userAgent ?? "MapaRedPacketTracer/1.0 (sonda de alcance)",
          Accept: "*/*",
          "Accept-Encoding": "identity",
        },
      },
      (res) => {
        const headers = headersToRecord(res.headers);
        if (maxBytes <= 0) {
          res.resume();
          finish({
            ok: true,
            statusCode: res.statusCode,
            headers,
            body: "",
            latencyMs: Date.now() - start,
          });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          if (size >= maxBytes) return;
          const slice = chunk.subarray(0, Math.max(0, maxBytes - size));
          chunks.push(slice);
          size += slice.length;
          if (size >= maxBytes) res.destroy();
        });
        const done = () => {
          finish({
            ok: true,
            statusCode: res.statusCode,
            headers,
            body: Buffer.concat(chunks).toString("utf8"),
            latencyMs: Date.now() - start,
          });
        };
        res.on("end", done);
        res.on("close", done);
      },
    );
    req.on("timeout", () => {
      req.destroy();
      finish({ ok: false, headers: {}, body: "", latencyMs: Date.now() - start, error: "timeout" });
    });
    req.on("error", (error) => {
      finish({ ok: false, headers: {}, body: "", latencyMs: Date.now() - start, error: error.message });
    });
    req.end();
  });
}
