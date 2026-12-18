import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyProbeToTopology, emptyLiveTopology } from "./topology";
import type { ProbeResult } from "./types";

describe("fusión de sondas en el mapa", () => {
  it("une la sonda del navegador y la del backend del mismo dominio", () => {
    const browser: ProbeResult = {
      target: "www.cloudflare.com",
      method: "http-navegador",
      reachable: true,
      latencyMs: 65,
      detail: "Sonda HTTP del navegador",
    };
    const backend: ProbeResult = {
      target: "www.cloudflare.com",
      hostname: "www.cloudflare.com",
      resolvedIp: "104.16.123.96",
      method: "backend-http",
      reachable: true,
      latencyMs: 36,
      detail: "HTTP del backend",
      cdn: {
        detected: true,
        provider: "Cloudflare",
        label: "Cloudflare",
        badge: "CDN · Cloudflare",
        confidence: "alta",
        pop: "IAD",
        evidence: [{ source: "header", signal: "cf-ray", detail: "Cabecera cf-ray: abc-IAD" }],
      },
    };
    const once = applyProbeToTopology(emptyLiveTopology(), browser);
    const twice = applyProbeToTopology(once, backend);
    const hosts = twice.nodes.filter((node) => node.hostname === "www.cloudflare.com" || node.label === "www.cloudflare.com");
    assert.equal(hosts.length, 1);
    assert.equal(hosts[0]?.ip, "104.16.123.96");
    assert.equal(hosts[0]?.cdn?.badge, "CDN · Cloudflare");
    assert.equal(hosts[0]?.cdn?.pop, "IAD");
  });
});
