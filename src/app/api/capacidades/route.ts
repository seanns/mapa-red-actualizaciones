import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);

async function hasBin(cmd: string, args: string[]) {
  try {
    await execFileAsync(cmd, args, { timeout: 2500 });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return !/ENOENT|not found/i.test(message);
  }
}

export async function GET() {
  const pingBin = await hasBin("ping", process.platform === "win32" ? ["-n", "1", "127.0.0.1"] : ["-c", "1", "-W", "1", "127.0.0.1"]);
  return NextResponse.json({
    backend: {
      dns: true,
      tcp: true,
      http: true,
      icmpBinario: pingBin,
      icmpNota:
        "Aunque exista el binario ping, muchos servidores (incluido serverless) bloquean ICMP. En ese caso el backend usa TCP/HTTP/DNS y lo declara.",
      lan: false,
      lanNota: "El backend en la nube no puede ver 192.168.x.x, 10.x.x.x ni CGNAT 100.64.x.x de su casa o de Claro.",
    },
    navegador: {
      icmp: false,
      arp: false,
      httpTiming: true,
      connectionApi: true,
    },
    agenteLocal: {
      icmp: true,
      arp: true,
      traceroute: true,
      urlPorDefecto: "http://localhost:8765",
    },
  });
}
