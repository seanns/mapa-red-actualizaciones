import type { WafDeteccion } from "./diagnostico";

const NONE: WafDeteccion = {
  detected: false,
  provider: null,
  label: "Sin WAF o balanceador identificado",
  evidence: [],
};

function headersOf(input?: Record<string, string | undefined | null>): Map<string, string> {
  const map = new Map<string, string>();
  for (const [key, raw] of Object.entries(input ?? {})) {
    if (raw == null) continue;
    const value = String(raw).trim();
    if (!value) continue;
    map.set(key.toLowerCase(), value);
  }
  return map;
}

export function detectWaf(headersInput?: Record<string, string | undefined | null>): WafDeteccion {
  const headers = headersOf(headersInput);
  const evidence: string[] = [];
  let provider: string | null = null;

  const add = (name: string, detail: string) => {
    if (!provider) provider = name;
    evidence.push(detail);
  };

  const server = headers.get("server") ?? "";
  const via = headers.get("via") ?? "";

  if (headers.get("cf-ray") || headers.get("cf-mitigated") || /cloudflare/i.test(server)) {
    add("Cloudflare", headers.get("cf-ray") ? `Cabecera cf-ray: ${headers.get("cf-ray")}` : `Cabecera server: ${server}`);
    if (headers.get("cf-mitigated")) evidence.push(`Cabecera cf-mitigated: ${headers.get("cf-mitigated")}`);
  }
  if (headers.get("x-sucuri-id") || headers.get("x-sucuri-cache") || /sucuri/i.test(server)) {
    add("Sucuri", `Señal Sucuri: ${headers.get("x-sucuri-id") || headers.get("x-sucuri-cache") || server}`);
  }
  if (headers.get("x-iinfo") || /imperva|incapsula/i.test(server) || /imperva|incapsula/i.test(headers.get("x-cdn") ?? "")) {
    add("Imperva", `Señal Imperva: ${headers.get("x-iinfo") || headers.get("x-cdn") || server}`);
  }
  if (headers.get("x-akamai-transformed") || headers.get("akamai-grn") || /akamaighost/i.test(server)) {
    add("Akamai", `Señal Akamai: ${headers.get("akamai-grn") || headers.get("x-akamai-transformed") || server}`);
  }
  if (headers.get("x-amzn-waf-action") || headers.get("x-amzn-requestid") && /awselb|amazons3|cloudfront/i.test(server + via)) {
    add("AWS WAF / balanceador", `Señal AWS: ${headers.get("x-amzn-waf-action") || headers.get("x-amzn-requestid") || server}`);
  }
  if (/awselb/i.test(server) || headers.get("x-amz-cf-id")) {
    add(headers.get("x-amz-cf-id") ? "Amazon CloudFront" : "AWS ELB", `Cabecera de borde AWS: ${headers.get("x-amz-cf-id") || server}`);
  }
  if (headers.get("x-azure-ref") || headers.get("x-azure-fdid")) {
    add("Azure Front Door", `Cabecera Azure: ${headers.get("x-azure-ref") || headers.get("x-azure-fdid")}`);
  }
  if (headers.get("x-firewall-protection") || headers.get("x-waf-event") || headers.get("x-protected-by")) {
    add("WAF genérico", `Cabecera de protección: ${headers.get("x-firewall-protection") || headers.get("x-waf-event") || headers.get("x-protected-by")}`);
  }
  if (/big-?ip|f5/i.test(server) || headers.get("x-wa-info")) {
    add("F5", `Señal F5: ${headers.get("x-wa-info") || server}`);
  }

  if (!provider) return NONE;
  return {
    detected: true,
    provider,
    label: `WAF / borde · ${provider}`,
    evidence,
  };
}
