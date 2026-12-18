import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectCdn } from "./cdn";
import { parseNetworkOutput } from "./parser";

describe("detector de CDN", () => {
  it("reconoce Cloudflare por cf-ray y extrae el PoP", () => {
    const cdn = detectCdn({
      headers: { "CF-Ray": "8a1b2c3d4e5f-IAD", Server: "cloudflare", "CF-Cache-Status": "HIT" },
    });
    assert.equal(cdn.detected, true);
    assert.equal(cdn.provider, "Cloudflare");
    assert.equal(cdn.badge, "CDN · Cloudflare");
    assert.equal(cdn.pop, "IAD");
    assert.equal(cdn.confidence, "alta");
    assert.ok(cdn.evidence.some((item) => item.signal === "cf-ray"));
  });

  it("reconoce Amazon CloudFront por cabeceras y CNAME", () => {
    const cdn = detectCdn({
      headers: {
        "x-amz-cf-id": "abc123",
        "x-amz-cf-pop": "GRU3-P2",
        via: "1.1 abc.cloudfront.net (CloudFront)",
      },
      cnames: ["d111111abcdef8.cloudfront.net"],
    });
    assert.equal(cdn.provider, "Amazon CloudFront");
    assert.equal(cdn.badge, "CDN · CloudFront");
    assert.equal(cdn.pop, "GRU");
    assert.equal(cdn.confidence, "alta");
  });

  it("reconoce Fastly, Akamai, Vercel, Google Cloud CDN y Azure Front Door", () => {
    assert.equal(
      detectCdn({ headers: { "x-fastly-request-id": "req-1", "x-served-by": "cache-iad-1" } }).provider,
      "Fastly",
    );
    assert.equal(detectCdn({ headers: { "x-akamai-request-id": "ak-9" } }).provider, "Akamai");
    assert.equal(
      detectCdn({ cnames: ["example.akamaiedge.net"] }).badge,
      "CDN · Akamai",
    );
    const vercel = detectCdn({ headers: { "x-vercel-id": "sfo1::abc" } });
    assert.equal(vercel.provider, "Vercel");
    assert.equal(vercel.pop, "sfo1");
    assert.equal(
      detectCdn({ headers: { via: "1.1 google", age: "12" } }).provider,
      "Google Cloud CDN",
    );
    assert.equal(
      detectCdn({ headers: { "x-azure-ref": "0abc" }, cnames: ["app.azurefd.net"] }).provider,
      "Azure Front Door",
    );
  });

  it("no inventa CDN en un origen normal ni con el ASN genérico de Amazon", () => {
    const plain = detectCdn({ headers: { server: "nginx" }, cnames: ["origen.ejemplo.net"], asn: "AS64500" });
    assert.equal(plain.detected, false);
    assert.equal(plain.label, "Sin CDN detectado");
    assert.deepEqual(plain.evidence, []);

    const amazonOnly = detectCdn({ asn: "AS16509", org: "Amazon.com, Inc." });
    assert.equal(amazonOnly.detected, false);
    assert.equal(amazonOnly.label, "Sin CDN detectado");
  });

  it("usa el ASN de Cloudflare solo como evidencia de baja confianza", () => {
    const cdn = detectCdn({ asn: 13335, org: "Cloudflare, Inc." });
    assert.equal(cdn.detected, true);
    assert.equal(cdn.provider, "Cloudflare");
    assert.equal(cdn.confidence, "baja");
    assert.equal(cdn.evidence[0]?.source, "asn");
    assert.equal(cdn.pop, undefined);
  });

  it("conserva el CDN al importar JSON del agente o de la topología", () => {
    const parsed = parseNetworkOutput(
      JSON.stringify({
        hosts: [
          {
            ip: "104.16.0.1",
            vivo: true,
            hostname: "www.cloudflare.com",
            cdn: {
              detected: true,
              provider: "Cloudflare",
              label: "Cloudflare",
              badge: "CDN · Cloudflare",
              confidence: "alta",
              pop: "IAD",
              evidence: [{ source: "header", signal: "cf-ray", detail: "Cabecera cf-ray: abc-IAD" }],
            },
          },
        ],
      }),
    );
    assert.equal(parsed.hosts[0]?.cdn?.provider, "Cloudflare");
    assert.equal(parsed.hosts[0]?.cdn?.pop, "IAD");
  });
});
