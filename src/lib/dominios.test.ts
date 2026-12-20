import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  apexesAsociadosDesdeCt,
  apexesHermanos,
  dominioApex,
  esDominioEscaneable,
  esServicioDeTercero,
  extraerNombresCt,
  hostDesdeMx,
  hostsDesdeHtml,
  LIMITE_ESCANEO_MS,
  MAX_APEXES_ASOCIADOS,
  marcaDeApex,
  perteneceAlApex,
  relacionadoConMarca,
} from "./dominios";

describe("escáner de dominios", () => {
  it("obtiene el dominio principal", () => {
    assert.equal(dominioApex("www.cloudflare.com"), "cloudflare.com");
    assert.equal(dominioApex("https://api.ejemplo.com.ni/ruta"), "ejemplo.com.ni");
    assert.equal(dominioApex("cloudflare.com"), "cloudflare.com");
  });

  it("rechaza IP y nombres locales", () => {
    assert.equal(esDominioEscaneable("8.8.8.8").ok, false);
    assert.equal(esDominioEscaneable("router.local").ok, false);
    assert.equal(esDominioEscaneable("www.cloudflare.com").ok, true);
  });

  it("lee nombres de certificados públicos del mismo dominio", () => {
    const nombres = extraerNombresCt(
      [
        { name_value: "www.cloudflare.com\n*.cloudflare.com" },
        { name_value: "api.cloudflare.com" },
        { name_value: "otro.com" },
        { dns_names: ["cdn.cloudflare.com", "*.cloudflare.com"] },
      ],
      "cloudflare.com",
    );
    assert.deepEqual(nombres.sort(), ["api.cloudflare.com", "cdn.cloudflare.com", "cloudflare.com", "www.cloudflare.com"].sort());
    assert.equal(perteneceAlApex("cdn.cloudflare.com", "cloudflare.com"), true);
    assert.equal(perteneceAlApex("cloudflare.com.evil.test", "cloudflare.com"), false);
  });

  it("lee el host de un registro MX", () => {
    assert.equal(hostDesdeMx("10 mail.ejemplo.com."), "mail.ejemplo.com");
  });

  it("propone dominios hermanos de la misma marca", () => {
    assert.equal(marcaDeApex("claro.com.ni"), "claro");
    assert.equal(relacionadoConMarca("filtro.claro.com.ar", "claro"), true);
    assert.equal(relacionadoConMarca("cdn.cloudflare.net", "claro"), false);
    assert.ok(apexesHermanos("claro.com.ni").includes("claro.com.ar"));
    assert.ok(apexesHermanos("claro.com.ni").includes("claro.com.pe"));
    assert.equal(apexesHermanos("claro.com.ni").includes("claro.com.ni"), false);
  });

  it("toma de un certificado solo apexes de la misma marca", () => {
    const asociados = apexesAsociadosDesdeCt(
      [{ name_value: "claro.com.ni\nfiltro.claro.com.ar\nwww.otro.com" }],
      "claro.com.ni",
      "claro",
    );
    assert.deepEqual(asociados, ["claro.com.ar"]);
  });

  it("lee enlaces públicos y descarta servicios de terceros", () => {
    const hosts = hostsDesdeHtml('<a href="https://www.americamovil.com/">AMX</a><a href="https://denuncias.americamovil.com/">canal</a>');
    assert.deepEqual(hosts.sort(), ["denuncias.americamovil.com", "www.americamovil.com"]);
    assert.equal(esServicioDeTercero("www.google.com"), true);
    assert.equal(esServicioDeTercero("google.com.mx"), true);
    assert.equal(esServicioDeTercero("www.claro.com.ni"), false);
  });

  it("limita la cadena a 2000 dominios y una hora", () => {
    assert.equal(MAX_APEXES_ASOCIADOS, 2000);
    assert.equal(LIMITE_ESCANEO_MS, 60 * 60 * 1000);
  });
});
