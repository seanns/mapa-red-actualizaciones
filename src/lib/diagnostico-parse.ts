import type { InterfazLocal, RutaLocal, WifiLocal } from "./diagnostico";

function field(block: string, names: string[]): string | undefined {
  for (const name of names) {
    const match = block.match(new RegExp(`^\\s*${name}\\s*:\\s*(.+)$`, "im"));
    if (match?.[1]) return match[1].trim();
  }
  return undefined;
}

export function parseNetshWlan(text: string): WifiLocal {
  if (!text.trim()) {
    return { disponible: false, conectado: false, detalle: "No hubo salida de netsh wlan." };
  }
  if (/not running|no está en ejecución|wlansvc|there is no wireless|no hay ninguna interfaz inalámbrica/i.test(text)) {
    return { disponible: false, conectado: false, detalle: text.trim().split(/\r?\n/).slice(0, 3).join(" ") };
  }

  const blocks = text.split(/\r?\n\s*\r?\n/).map((item) => item.trim()).filter(Boolean);
  const parsed = blocks
    .map((block) => {
      const ssid = field(block, ["SSID"]);
      const state = field(block, ["State", "Estado"]);
      if (!ssid && !state && !field(block, ["Name", "Nombre"])) return null;
      const connected = /connected|conectado/i.test(state ?? "");
      return {
        disponible: true,
        conectado: connected,
        interfaz: field(block, ["Name", "Nombre"]),
        ssid: ssid && ssid.toLowerCase() !== "" ? ssid : undefined,
        bssid: field(block, ["AP BSSID", "BSSID"]),
        canal: field(block, ["Channel", "Canal"]),
        banda: field(block, ["Band", "Banda"]),
        senal: field(block, ["Signal", "Señal", "Senal"]),
        rssi: field(block, ["Rssi", "RSSI"]),
        radio: field(block, ["Radio type", "Tipo de radio"]),
        autenticacion: field(block, ["Authentication", "Autenticación", "Autenticacion"]),
        cifrado: field(block, ["Cipher", "Cifrado"]),
        tipoRed: field(block, ["Network type", "Tipo de red"]),
        detalle: state,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const wifi = parsed as WifiLocal[];
  return wifi.find((item) => item.conectado) ?? wifi[0] ?? {
    disponible: true,
    conectado: false,
    detalle: "Hay adaptador inalámbrico, pero no aparece una red conectada.",
  };
}

function stripPreferred(value: string): string {
  return value.replace(/\(Preferred\)|\(Preferido\)/gi, "").trim();
}

export function parseIpconfigAll(text: string): InterfazLocal[] {
  const interfaces: InterfazLocal[] = [];
  let current: InterfazLocal | undefined;
  let lastKey: "dns" | "gateway" | null = null;

  const startAdapter = (nombre: string) => {
    if (current) interfaces.push(current);
    current = { nombre: nombre.replace(/:$/, "").trim(), dns: [], activa: false };
    lastKey = null;
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+$/, "");
    if (!line.trim()) {
      lastKey = null;
      continue;
    }
    if (/adapter|adaptador/i.test(line) && /:$/.test(line.trim()) && !/^\s/.test(line)) {
      startAdapter(line.trim());
      continue;
    }
    if (!current) continue;
    const adapter = current;

    const kv = line.match(/^\s*([^:]+?)\s*(?:\.\s*)+:\s*(.*)$/);
    if (!kv && lastKey && /^\s+\S/.test(line)) {
      const extra = line.trim();
      if (lastKey === "dns" && extra) adapter.dns = [...(adapter.dns ?? []), extra];
      if (lastKey === "gateway" && extra && extra !== "") adapter.puertaEnlace = adapter.puertaEnlace || extra;
      continue;
    }
    if (!kv) continue;

    const key = kv[1].replace(/\./g, "").trim().toLowerCase();
    const value = kv[2].trim();
    lastKey = null;

    if (/description|descripci[oó]n/.test(key)) adapter.descripcion = value;
    else if (/physical address|direcci[oó]n f[ií]sica/.test(key)) adapter.mac = value;
    else if (/dhcp enabled|dhcp habilitado/.test(key)) adapter.dhcp = /yes|s[ií]/i.test(value);
    else if (/ipv4 address|direcci[oó]n ipv4/.test(key)) adapter.ipv4 = stripPreferred(value);
    else if (/subnet mask|m[aá]scara de subred/.test(key)) adapter.mascara = value;
    else if (/default gateway|puerta de enlace predeterminada/.test(key)) {
      adapter.puertaEnlace = value || undefined;
      lastKey = "gateway";
    } else if (/dhcp server|servidor dhcp/.test(key)) adapter.dhcpServidor = value || undefined;
    else if (/dns servers|servidores dns/.test(key)) {
      adapter.dns = value ? [value] : [];
      lastKey = "dns";
    } else if (/media state|estado del medio/.test(key) && /disconnected|desconectado/i.test(value)) {
      adapter.activa = false;
    }
  }
  if (current) interfaces.push(current);

  return interfaces.map((item) => ({
    ...item,
    activa: Boolean(item.ipv4 && !item.ipv4.startsWith("127.")),
  }));
}

export function parseRoutePrint(text: string): RutaLocal[] {
  const rutas: RutaLocal[] = [];
  let inActive = false;
  for (const line of text.split(/\r?\n/)) {
    if (/Active Routes|Rutas activas/i.test(line)) {
      inActive = true;
      continue;
    }
    if (/Persistent Routes|Rutas persistentes/i.test(line)) break;
    if (!inActive) continue;
    const match = line.match(
      /^\s*(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\S+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)\s*$/,
    );
    if (!match) continue;
    rutas.push({
      destino: match[1],
      mascara: match[2],
      puertaEnlace: match[3],
      interfaz: match[4],
      metrica: match[5],
    });
  }
  return rutas;
}

export function parseLinuxWifi(nmcli: string, iw: string): WifiLocal {
  const active = nmcli
    .split(/\r?\n/)
    .map((line) => line.split(":"))
    .find((parts) => parts[0] === "yes" || parts[0] === "sí");
  const ssid = active?.[1];
  const bssid = active?.[2];
  const canal = active?.[3];
  const senal = active?.[5] ? `${active[5]}%` : undefined;
  const autenticacion = active?.[6];
  const iwSsid = iw.match(/SSID:\s*(.+)/)?.[1]?.trim();
  const iwSignal = iw.match(/signal:\s*(-?[\d.]+)\s*dBm/i)?.[1];
  if (!ssid && !iwSsid) {
    return {
      disponible: Boolean(nmcli.trim() || iw.trim()),
      conectado: false,
      detalle: "No se observó una red Wi-Fi activa en nmcli/iw.",
    };
  }
  return {
    disponible: true,
    conectado: true,
    ssid: ssid || iwSsid,
    bssid,
    canal,
    senal: senal || (iwSignal ? `${iwSignal} dBm` : undefined),
    autenticacion,
    rssi: iwSignal,
  };
}

export function parseLinuxRoutes(text: string): RutaLocal[] {
  const rutas: RutaLocal[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const dest = line.startsWith("default") ? "0.0.0.0" : line.split(/\s+/)[0];
    const via = line.match(/via (\d+\.\d+\.\d+\.\d+)/)?.[1] ?? "On-link";
    const iface = line.match(/dev (\S+)/)?.[1] ?? "";
    const metric = line.match(/metric (\d+)/)?.[1];
    if (!dest) continue;
    rutas.push({
      destino: dest.includes("/") ? dest.split("/")[0] : dest,
      mascara: dest.includes("/") ? dest : dest === "0.0.0.0" ? "0.0.0.0" : "255.255.255.255",
      puertaEnlace: via,
      interfaz: iface,
      metrica: metric,
    });
  }
  return rutas;
}

export function parseTraceroute(text: string): { hop: number; ip?: string; rttMs?: number | null; timeout?: boolean }[] {
  const hops: { hop: number; ip?: string; rttMs?: number | null; timeout?: boolean }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const hopMatch = line.match(/^\s*(\d+)\s+/);
    if (!hopMatch) continue;
    const hop = Number(hopMatch[1]);
    const timeout = /\*\s+\*\s+\*|timed out|agotado|tiempo de espera/i.test(line);
    const ip = line.match(/(\d+\.\d+\.\d+\.\d+)/)?.[1];
    const rtt = line.match(/<?\s*([\d.]+)\s*ms/i)?.[1];
    hops.push({
      hop,
      ip,
      rttMs: rtt ? Number(rtt) : timeout ? null : undefined,
      timeout: timeout && !ip,
    });
  }
  return hops;
}
