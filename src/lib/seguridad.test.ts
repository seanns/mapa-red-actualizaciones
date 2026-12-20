import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isLikelyHostname, normalizeTarget } from "./ip";
import { hostEsLocal, urlAgenteLocal } from "./local-host";
import { puertosSonda, textoDestino } from "./server/request-guard";

describe("guardas de destino y peticion", () => {
  it("acepta solo hosts de bucle local exactos", () => {
    assert.equal(hostEsLocal("localhost:3000"), true);
    assert.equal(hostEsLocal("127.0.0.1:3000"), true);
    assert.equal(hostEsLocal("[::1]:3000"), true);
    assert.equal(hostEsLocal("localhost.evil.example:3000"), false);
    assert.equal(hostEsLocal("192.168.0.10:3000"), false);
    assert.equal(hostEsLocal(""), false);
  });

  it("limita la URL del agente a este equipo", () => {
    assert.equal(urlAgenteLocal("http://127.0.0.1:8765"), true);
    assert.equal(urlAgenteLocal("http://localhost:8765"), true);
    assert.equal(urlAgenteLocal("http://192.168.0.20:8765"), false);
    assert.equal(urlAgenteLocal("http://example.com"), false);
  });

  it("normaliza usuario, fragmento y nombres numericos", () => {
    assert.equal(normalizeTarget("https://user@Example.com/path#x"), "Example.com");
    assert.equal(isLikelyHostname("2130706433"), false);
    assert.equal(isLikelyHostname("www.cloudflare.com"), true);
  });

  it("valida puertos y largo del destino", () => {
    assert.deepEqual(puertosSonda(undefined), [443, 80, 53]);
    assert.deepEqual(puertosSonda([443, 443, 80]), [443, 80]);
    assert.throws(() => puertosSonda([0]));
    assert.throws(() => puertosSonda([70000]));
    assert.equal(textoDestino(" 8.8.8.8 "), "8.8.8.8");
    assert.equal(textoDestino("a".repeat(300)), null);
  });
});
