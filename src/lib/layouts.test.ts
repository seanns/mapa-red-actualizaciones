import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyLayout } from "./layouts";
import type { DeviceNode } from "./types";

function nodo(id: string, hop: number, extra: Partial<DeviceNode> = {}): DeviceNode {
  return {
    id,
    kind: extra.kind ?? "servidor",
    label: extra.label ?? id,
    hostname: extra.hostname ?? id,
    hop,
    x: 0,
    y: 0,
    origen: "vivo",
    ...extra,
  };
}

describe("layout legible", () => {
  it("separa el camino, la grilla de hosts y los concentradores", () => {
    const nodes = [
      nodo("local", 0, { kind: "pc", label: "Este equipo" }),
      nodo("acceso", 1, { kind: "router", label: "Router" }),
      nodo("nube", 3, { kind: "nube", label: "Internet" }),
      nodo("dom-a.example", 4, { hostname: "a.example", cdn: { detected: true, provider: "CloudFront", label: "CloudFront", badge: "CDN · CloudFront", confidence: "alta", evidence: [] } }),
      nodo("dom-b.example", 4, { hostname: "b.example" }),
      nodo("svc-cdn-cloudfront", 5, { kind: "nube", label: "CDN CloudFront" }),
    ];
    const laid = applyLayout(nodes, [], "legible");
    const local = laid.find((item) => item.id === "local")!;
    const host = laid.find((item) => item.id === "dom-a.example")!;
    const hub = laid.find((item) => item.id === "svc-cdn-cloudfront")!;
    assert.ok(local.x < host.x);
    assert.ok(hub.y > host.y);
    assert.ok(hub.x > local.x);
    const other = laid.find((item) => item.id === "dom-b.example")!;
    const dx = Math.abs(host.x - other.x);
    const dy = Math.abs(host.y - other.y);
    assert.ok(dx >= 170 || dy >= 96);
  });
});
