import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DiagnosticoConexion } from "./diagnostico";
import type { EscaneoDominios } from "./dominios";
import { applyDiagnosticoToTopology, applyDominiosToTopology, applyProbeToTopology, applyRedLocalToTopology, emptyLiveTopology, enriquecerRelacionesServicio } from "./topology";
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

describe("diagnóstico en el mapa", () => {
  it("dibuja puerta de enlace, DNS, saltos y destino con CDN", () => {
    const report = {
      generadoEn: "2026-12-19T00:00:00.000Z",
      modo: "Diagnóstico de mi conexión",
      origenRecoleccion: "servidor-local",
      equipo: {
        hostname: "pc-lab",
        wifi: { disponible: true, conectado: true, ssid: "lab-demo", senal: "88%", autenticacion: "WPA2-Personal" },
        interfaces: [],
        interfazActiva: { nombre: "Wi-Fi", ipv4: "10.0.0.89", mascara: "255.255.255.0", puertaEnlace: "10.0.0.1", dns: ["1.1.1.1"], activa: true },
        rutas: [],
        dnsConfigurados: ["1.1.1.1"],
        dhcpServidores: ["10.0.0.1"],
      },
      salida: { ipPublica: "203.0.113.10", isp: "Lab ISP", asn: "AS64500" },
      portalCautivo: { detectado: false, checks: [], detalle: "ok" },
      dominiosConsultados: ["www.cloudflare.com"],
      dns: [{ dominio: "www.cloudflare.com", a: ["104.16.123.96"], aaaa: [], cname: [], mx: [], txt: [], ns: [] }],
      sondas: [
        {
          dominio: "www.cloudflare.com",
          visibleDesdeEquipo: true,
          autorizadoParaAcceder: true,
          metodo: "HEAD",
          statusCode: 200,
          latencyMs: 40,
          tecnologias: [],
          detalle: "HEAD 200",
          resolvedIp: "104.16.123.96",
          cdn: {
            detected: true,
            provider: "Cloudflare",
            label: "Cloudflare",
            badge: "CDN · Cloudflare",
            confidence: "alta",
            evidence: [],
          },
        },
      ],
      traceroute: {
        destino: "www.cloudflare.com",
        detalle: "2 saltos",
        saltos: [
          { hop: 1, ip: "10.0.0.1", rttMs: 2 },
          { hop: 2, timeout: true, rttMs: null },
          { hop: 3, ip: "104.16.123.96", rttMs: 18 },
        ],
      },
      hallazgos: [],
      limitaciones: [],
      autorizacion: { confirmada: true, alcance: ["www.cloudflare.com"], notaVisibleVsAutorizado: "" },
    } as DiagnosticoConexion;

    const mapa = applyDiagnosticoToTopology(report);
    assert.equal(mapa.scanMode, "Diagnóstico");
    assert.equal(mapa.nodes.find((node) => node.id === "local")?.ip, "10.0.0.89");
    assert.equal(mapa.nodes.find((node) => node.id === "acceso")?.ip, "10.0.0.1");
    assert.ok(mapa.nodes.some((node) => node.id === "dns-1.1.1.1"));
    assert.ok(mapa.nodes.some((node) => node.id === "hop-3-104.16.123.96"));
    assert.ok(mapa.nodes.some((node) => node.id === "dest-www.cloudflare.com"));
    assert.equal(mapa.nodes.some((node) => node.hop === 2 && node.id.startsWith("hop-")), false);
    const destino = mapa.nodes.find((node) => node.hostname === "www.cloudflare.com");
    assert.equal(destino?.cdn?.badge, "CDN · Cloudflare");
    assert.equal(destino?.ip, "104.16.123.96");
  });
});

describe("red local en el escaneo", () => {
  it("dibuja la IP real, la puerta de enlace y los DNS del equipo", () => {
    const mapa = applyRedLocalToTopology(emptyLiveTopology(), {
      hostname: "pc-lab",
      interfazActiva: { ipv4: "10.0.0.89", puertaEnlace: "10.0.0.1", nombre: "Wi-Fi" },
      dnsConfigurados: ["75.75.75.75", "75.75.76.76"],
      wifi: { ssid: "casa", senal: "80%" },
    });
    assert.equal(mapa.nodes.find((node) => node.id === "local")?.ip, "10.0.0.89");
    assert.equal(mapa.nodes.find((node) => node.id === "acceso")?.ip, "10.0.0.1");
    assert.ok(mapa.nodes.some((node) => node.id === "dns-75.75.75.75"));
    assert.ok(mapa.nodes.some((node) => node.id === "dns-75.75.76.76"));
  });
});

describe("dominios en el mapa", () => {
  it("dibuja el apex y un subdominio con CDN", () => {
    const report = {
      generadoEn: "2026-12-19T00:00:00.000Z",
      entrada: "www.cloudflare.com",
      apex: "cloudflare.com",
      autorizacionConfirmada: true,
      dnsApex: { dominio: "cloudflare.com", a: ["104.16.123.96"], aaaa: [], cname: [], mx: ["10 mail.cloudflare.com"], ns: ["ns1.cloudflare.com"], txt: [] },
      servidores: [
        { nombre: "ns1.cloudflare.com", rol: "ns", a: ["1.1.1.1"] },
        { nombre: "mail.cloudflare.com", rol: "mx", a: ["104.16.123.96"] },
      ],
      subdominios: [
        {
          nombre: "cloudflare.com",
          fuente: "apex",
          a: ["104.16.123.96"],
          aaaa: [],
          cname: [],
          visibleDesdeEquipo: true,
          detalle: "apex",
        },
        {
          nombre: "www.cloudflare.com",
          fuente: "entrada",
          a: ["104.16.123.96"],
          aaaa: [],
          cname: [],
          visibleDesdeEquipo: true,
          httpStatus: 200,
          latencyMs: 40,
          detalle: "www",
          cdn: {
            detected: true,
            provider: "Cloudflare",
            label: "Cloudflare",
            badge: "CDN · Cloudflare",
            confidence: "alta",
            evidence: [],
          },
        },
      ],
      fuentes: { dnsComun: 1, certificados: 1 },
      limitaciones: [],
    } as EscaneoDominios;
    const mapa = applyDominiosToTopology(report);
    assert.equal(mapa.scanMode, "Dominios");
    assert.ok(mapa.nodes.some((node) => node.id === "dom-cloudflare.com"));
    assert.equal(mapa.nodes.find((node) => node.hostname === "www.cloudflare.com")?.cdn?.badge, "CDN · Cloudflare");
    const relacionado = enriquecerRelacionesServicio(mapa);
    assert.ok(relacionado.links.some((link) => link.kind === "servicio" && link.relacion === "subdominio"));
    assert.ok(relacionado.links.some((link) => link.kind === "servicio" && link.relacion === "misma IP"));
    assert.ok(relacionado.nodes.some((node) => node.id === "svc-cdn-cloudflare"));
    assert.ok(mapa.nodes.some((node) => node.id === "ns-ns1.cloudflare.com" && node.kind === "dns"));
    assert.ok(mapa.nodes.some((node) => node.id === "mx-mail.cloudflare.com" && node.servicios?.includes("SMTP")));
    assert.ok(relacionado.links.some((link) => link.kind === "servicio" && link.relacion === "MX"));
    assert.ok(relacionado.links.some((link) => link.kind === "servicio" && link.relacion === "DNS"));
  });

  it("enlaza un dominio asociado y su subdominio", () => {
    const report = {
      generadoEn: "2026-12-19T00:00:00.000Z",
      entrada: "claro.com.ni",
      apex: "claro.com.ni",
      autorizacionConfirmada: true,
      dnsApex: { dominio: "claro.com.ni", a: ["1.1.1.1"], aaaa: [], cname: [], mx: [], ns: [], txt: [] },
      subdominios: [
        { nombre: "claro.com.ni", fuente: "apex", apex: "claro.com.ni", a: ["1.1.1.1"], aaaa: [], cname: [], visibleDesdeEquipo: true, detalle: "apex" },
        { nombre: "recargas.claro.com.ni", fuente: "dns-comun", apex: "claro.com.ni", a: ["1.1.1.1"], aaaa: [], cname: [], visibleDesdeEquipo: true, detalle: "recargas" },
        { nombre: "claro.com.ar", fuente: "asociado", apex: "claro.com.ar", a: ["8.8.8.8"], aaaa: [], cname: [], visibleDesdeEquipo: true, detalle: "asociado" },
        { nombre: "filtro.claro.com.ar", fuente: "dns-comun", apex: "claro.com.ar", a: ["8.8.8.8"], aaaa: [], cname: [], visibleDesdeEquipo: true, detalle: "filtro" },
      ],
      asociados: [{ apex: "claro.com.ar", desde: "claro.com.ni", evidencia: "Misma marca" }],
      fuentes: { dnsComun: 2, certificados: 0 },
      limitaciones: [],
    } as EscaneoDominios;
    const mapa = enriquecerRelacionesServicio(applyDominiosToTopology(report));
    assert.ok(mapa.nodes.some((node) => node.hostname === "filtro.claro.com.ar"));
    assert.ok(mapa.links.some((link) => link.relacion === "asociado"));
    assert.ok(
      mapa.links.some(
        (link) =>
          link.relacion === "subdominio" &&
          (link.from === "dom-claro.com.ar" || link.to === "dom-claro.com.ar") &&
          (link.from === "dom-filtro.claro.com.ar" || link.to === "dom-filtro.claro.com.ar"),
      ),
    );
  });
});
