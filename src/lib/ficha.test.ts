import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEMO_WIFI } from "./demo";
import { fichaDesdeTopologia, fusionarFicha, objetivoFicha } from "./ficha";
import { enriquecerRelacionesServicio } from "./topology";

describe("ficha de host", () => {
  it("arma vecinos y destinos del portal de ejemplo", () => {
    const mapa = enriquecerRelacionesServicio(DEMO_WIFI);
    const portal = mapa.nodes.find((node) => node.id === "claro");
    assert.ok(portal);
    const ficha = fichaDesdeTopologia(portal!, mapa);
    assert.equal(objetivoFicha(portal!), "www.claro.com.pe");
    assert.ok(ficha.vecinos.some((item) => item.id === "nube"));
    assert.ok(ficha.destinosRelacionados.some((item) => item.hostname === "dns.google" || item.label.includes("DNS")));
    assert.match(ficha.limitaciones.join(" "), /ejemplo/i);
  });

  it("no pide sonda pública para un ONT local", () => {
    const ont = DEMO_WIFI.nodes.find((node) => node.id === "ont");
    assert.ok(ont);
    assert.equal(objetivoFicha(ont!), null);
    const ficha = fusionarFicha(fichaDesdeTopologia(ont!, DEMO_WIFI), { origenConsulta: "local", rangos: ["192.168.0.0/24"] });
    assert.ok(ficha.rangos.includes("192.168.0.0/24"));
    assert.equal(ficha.nodoId, "ont");
  });
});
