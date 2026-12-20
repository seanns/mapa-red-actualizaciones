import type { EscaneoDominios } from "./dominios";
import type { TopologyState } from "./types";

export interface FilaInventario {
  seccion: "dominio" | "cdn" | "asociado" | "servidor";
  nombre: string;
  ips: string;
  cdn: string;
  detalle: string;
}

function cdnTexto(cdn?: { detected?: boolean; label?: string; provider?: string | null } | null): string {
  if (!cdn?.detected) return "Sin CDN detectado";
  return cdn.label || cdn.provider || "CDN detectado";
}

export function filasDesdeEscaneo(report: EscaneoDominios): FilaInventario[] {
  const filas: FilaInventario[] = [];
  for (const item of report.subdominios) {
    filas.push({
      seccion: "dominio",
      nombre: item.nombre,
      ips: item.a.join(", "),
      cdn: cdnTexto(item.cdn),
      detalle: item.detalle,
    });
    if (item.cdn?.detected) {
      filas.push({
        seccion: "cdn",
        nombre: item.nombre,
        ips: item.a.join(", "),
        cdn: cdnTexto(item.cdn),
        detalle: item.cdn.provider || item.cdn.label,
      });
    }
  }
  for (const item of report.asociados ?? []) {
    const host = report.subdominios.find((sub) => sub.nombre === item.apex || sub.apex === item.apex);
    filas.push({
      seccion: "asociado",
      nombre: item.apex,
      ips: host?.a.join(", ") ?? "",
      cdn: cdnTexto(host?.cdn),
      detalle: `Desde ${item.desde}. ${item.evidencia}`,
    });
  }
  for (const item of report.servidores ?? []) {
    filas.push({
      seccion: "servidor",
      nombre: item.nombre,
      ips: item.a.join(", "),
      cdn: cdnTexto(item.cdn),
      detalle: `${item.rol.toUpperCase()}${item.apex ? ` de ${item.apex}` : ""}`,
    });
  }
  return filas;
}

export function filasDesdeMapa(topology: TopologyState): FilaInventario[] {
  const filas: FilaInventario[] = [];
  for (const node of topology.nodes) {
    if (node.id.startsWith("svc-")) continue;
    const nombre = node.hostname || node.label;
    const ips = node.ip || "";
    const fila: FilaInventario = {
      seccion: "dominio",
      nombre,
      ips,
      cdn: cdnTexto(node.cdn),
      detalle: node.notes || node.kind,
    };
    filas.push(fila);
    if (node.cdn?.detected) {
      filas.push({ ...fila, seccion: "cdn", detalle: node.cdn.provider || node.cdn.label });
    }
  }
  for (const link of topology.links) {
    if (link.relacion !== "asociado" && link.label !== "asociado") continue;
    const destino = topology.nodes.find((node) => node.id === link.to);
    const origen = topology.nodes.find((node) => node.id === link.from);
    if (!destino) continue;
    filas.push({
      seccion: "asociado",
      nombre: destino.hostname || destino.label,
      ips: destino.ip || "",
      cdn: cdnTexto(destino.cdn),
      detalle: `Asociado a ${origen?.hostname || origen?.label || link.from}`,
    });
  }
  return filas;
}

function linea(fila: FilaInventario): string {
  return [fila.nombre, fila.ips || "sin IP", fila.cdn, fila.detalle].join(" | ");
}

export function inventarioTxt(filas: FilaInventario[], titulo: string): string {
  const bloques: Array<[FilaInventario["seccion"], string]> = [
    ["dominio", "DOMINIOS"],
    ["cdn", "CDN"],
    ["asociado", "ASOCIADOS"],
    ["servidor", "SERVIDORES"],
  ];
  const partes = [`Mapa de Red · ${titulo}`, `Generado: ${new Date().toISOString()}`, ""];
  for (const [seccion, encabezado] of bloques) {
    const grupo = filas.filter((fila) => fila.seccion === seccion);
    partes.push(encabezado);
    if (!grupo.length) partes.push("(ninguno)");
    else for (const fila of grupo) partes.push(linea(fila));
    partes.push("");
  }
  return partes.join("\r\n");
}

function xml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function hoja(nombre: string, filas: FilaInventario[]): string {
  const encabezado = ["Nombre", "IP", "CDN", "Detalle"]
    .map((celda) => `<Cell><Data ss:Type="String">${celda}</Data></Cell>`)
    .join("");
  const cuerpo = filas
    .map((fila) => {
      const celdas = [fila.nombre, fila.ips, fila.cdn, fila.detalle]
        .map((celda) => `<Cell><Data ss:Type="String">${xml(celda)}</Data></Cell>`)
        .join("");
      return `<Row>${celdas}</Row>`;
    })
    .join("");
  return `<Worksheet ss:Name="${nombre}"><Table><Row>${encabezado}</Row>${cuerpo}</Table></Worksheet>`;
}

export function inventarioExcel(filas: FilaInventario[]): string {
  return [
    `<?xml version="1.0"?>`,
    `<?mso-application progid="Excel.Sheet"?>`,
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">`,
    hoja("Dominios", filas.filter((fila) => fila.seccion === "dominio")),
    hoja("CDN", filas.filter((fila) => fila.seccion === "cdn")),
    hoja("Asociados", filas.filter((fila) => fila.seccion === "asociado")),
    hoja("Servidores", filas.filter((fila) => fila.seccion === "servidor")),
    `</Workbook>`,
  ].join("");
}
