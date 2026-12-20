import type { UiTheme } from "./types";

export const TEMAS: { id: UiTheme; label: string }[] = [
  { id: "negro", label: "Negro" },
  { id: "claro", label: "Claro" },
  { id: "azul", label: "Azul" },
  { id: "contraste", label: "Contraste" },
];

export const TEMA_STORAGE = "mapa-red-tema";

export interface CanvasPalette {
  text: string;
  muted: string;
  badgeFill: string;
  badgeText: string;
  select: string;
  linkLabelFill: string;
  service: string;
}

export function paletaCanvas(theme: UiTheme): CanvasPalette {
  if (theme === "claro") {
    return {
      text: "#1a1a1a",
      muted: "#4a4a4a",
      badgeFill: "#fff8e8",
      badgeText: "#6a4b00",
      select: "#0b5fff",
      linkLabelFill: "#ffffff",
      service: "#0b5fff",
    };
  }
  if (theme === "azul") {
    return {
      text: "#d7e6f0",
      muted: "#8aa4b5",
      badgeFill: "#10243a",
      badgeText: "#ffd789",
      select: "#62c7ee",
      linkLabelFill: "#07141f",
      service: "#7ec8ea",
    };
  }
  if (theme === "contraste") {
    return {
      text: "#ffffff",
      muted: "#ffe566",
      badgeFill: "#000000",
      badgeText: "#ffe566",
      select: "#ffe566",
      linkLabelFill: "#000000",
      service: "#ffe566",
    };
  }
  return {
    text: "#f2f2f2",
    muted: "#9a9a9a",
    badgeFill: "#111111",
    badgeText: "#ffd789",
    select: "#ffffff",
    linkLabelFill: "#000000",
    service: "#f5b942",
  };
}

export function temaValido(value: string | null): UiTheme {
  return TEMAS.some((item) => item.id === value) ? (value as UiTheme) : "negro";
}

export function siguienteTema(actual: UiTheme): UiTheme {
  const index = TEMAS.findIndex((item) => item.id === actual);
  return TEMAS[(index + 1) % TEMAS.length]?.id ?? "negro";
}
