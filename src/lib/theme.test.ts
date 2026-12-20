import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { siguienteTema, temaValido } from "./theme";

describe("temas de interfaz", () => {
  it("cicla los colores y rechaza valores desconocidos", () => {
    assert.equal(siguienteTema("negro"), "claro");
    assert.equal(siguienteTema("contraste"), "negro");
    assert.equal(temaValido("azul"), "azul");
    assert.equal(temaValido("otro"), "negro");
  });
});
