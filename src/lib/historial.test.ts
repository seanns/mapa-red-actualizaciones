import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { idTareaValido, resumenEscaneoDominios } from "./historial";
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
  asociados: [{ apex: "americamovil.com", desde: "claro.com.ni", evidencia: "Enlace público." }],
  servidores: [{ nombre: "ns.enitel.net.ni", rol: "ns", a: ["200.62.64.1"], apex: "claro.com.ni" }],
  fuentes: { dnsComun: 1, certificados: 0 },
  limitaciones: [],
};

describe("historial de tareas", () => {
  it("acepta solo identificadores de tarea", () => {
    assert.equal(idTareaValido("f5c3162f-59d3-4813-bdb8-a3c8be387c2e"), "f5c3162f-59d3-4813-bdb8-a3c8be387c2e");
    assert.equal(idTareaValido("../secreto"), null);
    assert.equal(idTareaValido(""), null);
  });

  it("resume un escaneo de dominios como el de Claro", () => {
    assert.equal(resumenEscaneoDominios(reporte), "1 nombres · 1 asociados · 1 servidores · 1 con CDN");
  });
});
