import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filasDesdeEscaneo, inventarioExcel, inventarioTxt } from "./exportar-inventario";
import type { EscaneoDominios } from "./dominios";

const reporte: EscaneoDominios = {
  generadoEn: "2026-12-20T00:00:00.000Z",
  entrada: "claro.com.ni",
  apex: "claro.com.ni",
  autorizacionConfirmada: true,
  dnsApex: { dominio: "claro.com.ni", a: ["201.161.119.36"], aaaa: [], cname: [], mx: [], ns: [], txt: [] },
  subdominios: [
    {
      nombre: "www.claro.com.ni",
      fuente: "dns-comun",
      apex: "claro.com.ni",
      a: ["23.0.162.139"],
      aaaa: [],
      cname: [],
      visibleDesdeEquipo: true,
      cdn: {
        detected: true,
        provider: "Akamai",
        label: "Akamai",
        badge: "CDN · Akamai",
        confidence: "alta",
        evidence: [],
      },
      detalle: "Resuelto por DNS.",
    },
  ],
  asociados: [{ apex: "americamovil.com", desde: "claro.com.ni", evidencia: "La página de claro.com.ni enlaza a www.americamovil.com." }],
  servidores: [{ nombre: "ns.enitel.net.ni", rol: "ns", a: ["200.62.64.1"], apex: "claro.com.ni" }],
  fuentes: { dnsComun: 1, certificados: 0 },
  limitaciones: [],
};

describe("exportar inventario", () => {
  it("arma TXT y Excel con dominios, CDN y asociados", () => {
    const filas = filasDesdeEscaneo(reporte);
    const txt = inventarioTxt(filas, "claro.com.ni");
    const excel = inventarioExcel(filas);
    assert.match(txt, /DOMINIOS/);
    assert.match(txt, /www\.claro\.com\.ni/);
    assert.match(txt, /CDN/);
    assert.match(txt, /ASOCIADOS/);
    assert.match(txt, /americamovil\.com/);
    assert.match(excel, /ss:Name="Dominios"/);
    assert.match(excel, /ss:Name="CDN"/);
    assert.match(excel, /ss:Name="Asociados"/);
    assert.match(excel, /americamovil\.com/);
  });
});
