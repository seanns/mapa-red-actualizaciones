import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface EstadoActualizacion {
  repositorio: string;
  rama: string;
  intervaloSegundos: number;
  versionLocal: string;
  escuchando: boolean;
  githubInstalado: boolean;
  sesionGithub: boolean;
  usuarioGithub: string;
  codigo: string;
  urlCodigo: string;
  login: "inactivo" | "esperando" | "listo" | "error";
  detalleLogin: string;
  registros: string[];
}

const raiz = process.cwd();
const estadoDir = path.join(raiz, ".instalacion");
const loginFile = path.join(estadoDir, "github-login.json");
const loginLog = path.join(estadoDir, "github-login.log");

function ghPath(): string | null {
  const candidatos = [
    process.env.GH_PATH,
    "C:\\Program Files\\GitHub CLI\\gh.exe",
    path.join(process.env.TEMP || "", "gh-cli", "bin", "gh.exe"),
    "gh",
  ].filter((item): item is string => Boolean(item));
  for (const candidato of candidatos) {
    if (candidato === "gh" || existsSync(candidato)) return candidato;
  }
  return null;
}

function leerJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function texto(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function procesoVivo(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function githubSesion(): { instalado: boolean; sesion: boolean; usuario: string } {
  const gh = ghPath();
  if (!gh) return { instalado: false, sesion: false, usuario: "" };
  const result = spawnSync(gh, ["api", "user", "--jq", ".login"], {
    encoding: "utf8",
    timeout: 15000,
    windowsHide: true,
  });
  const usuario = (result.stdout || "").trim();
  if (result.status === 0 && /^[A-Za-z0-9-]+$/.test(usuario)) {
    return { instalado: true, sesion: true, usuario };
  }
  return { instalado: true, sesion: false, usuario: "" };
}

function extraerCodigo(salida: string): { codigo: string; url: string } {
  const codigo = salida.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/)?.[1] || "";
  const url = salida.match(/https:\/\/github\.com\/login\/device\S*/)?.[0] || "https://github.com/login/device";
  return { codigo, url };
}

export function leerEstadoActualizacion(): EstadoActualizacion {
  const cfg = leerJson(path.join(raiz, "actualizacion.json")) || {};
  const login = leerJson(loginFile) || {};
  const salida = [loginLog, `${loginLog}.err`]
    .filter((file) => existsSync(file))
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  const extraido = extraerCodigo(salida);
  const pid = Number(login.pid || 0);
  const github = githubSesion();
  let estadoLogin: EstadoActualizacion["login"] = "inactivo";
  if (github.sesion) estadoLogin = "listo";
  else if (procesoVivo(pid)) estadoLogin = "esperando";
  else if (texto(login.estado) === "error" || /context deadline exceeded|failed to authenticate/i.test(salida)) estadoLogin = "error";
  else if (extraido.codigo) estadoLogin = "esperando";

  const versionFile = path.join(estadoDir, "version.txt");
  const lockFile = path.join(estadoDir, "escucha.pid");
  const logFile = path.join(estadoDir, "actualizaciones.log");
  const pidEscucha = existsSync(lockFile) ? Number(readFileSync(lockFile, "utf8").trim()) : 0;
  const registros = existsSync(logFile)
    ? readFileSync(logFile, "utf8").split(/\r?\n/).filter(Boolean).slice(-8)
    : [];

  return {
    repositorio: texto(cfg.repositorio),
    rama: texto(cfg.rama) || "main",
    intervaloSegundos: Number(cfg.intervaloSegundos) || 180,
    versionLocal: existsSync(versionFile) ? readFileSync(versionFile, "utf8").trim() : "",
    escuchando: procesoVivo(pidEscucha),
    githubInstalado: github.instalado,
    sesionGithub: github.sesion,
    usuarioGithub: github.usuario,
    codigo: github.sesion ? "" : extraido.codigo || texto(login.codigo),
    urlCodigo: extraido.url,
    login: estadoLogin,
    detalleLogin: github.sesion
      ? `Sesión de GitHub: ${github.usuario}`
      : estadoLogin === "error"
        ? "El código de GitHub caducó. Pida uno nuevo."
        : estadoLogin === "esperando"
          ? "Escriba este código en GitHub para autorizar el repositorio de actualización."
          : "Todavía no hay un código de GitHub.",
    registros,
  };
}

export function iniciarLoginGithub(): EstadoActualizacion {
  const actual = leerEstadoActualizacion();
  if (actual.sesionGithub || actual.login === "esperando") return actual;
  const gh = ghPath();
  if (!gh) throw new Error("GitHub CLI no está instalado en este equipo.");
  mkdirSync(estadoDir, { recursive: true });
  writeFileSync(loginLog, "", "utf8");
  const child = spawn(gh, ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"], {
    cwd: raiz,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const guardar = (chunk: Buffer) => {
    writeFileSync(loginLog, readFileSync(loginLog, "utf8") + chunk.toString("utf8"), "utf8");
    const extraido = extraerCodigo(readFileSync(loginLog, "utf8"));
    writeFileSync(
      loginFile,
      JSON.stringify({ pid: child.pid, estado: "esperando", codigo: extraido.codigo, url: extraido.url }),
      "utf8",
    );
  };
  child.stdout?.on("data", guardar);
  child.stderr?.on("data", guardar);
  child.on("exit", (code) => {
    const previo = leerJson(loginFile) || {};
    writeFileSync(
      loginFile,
      JSON.stringify({ ...previo, pid: 0, estado: code === 0 ? "listo" : "error" }),
      "utf8",
    );
  });
  writeFileSync(loginFile, JSON.stringify({ pid: child.pid, estado: "esperando", codigo: "", url: "" }), "utf8");
  return leerEstadoActualizacion();
}

export function revisarActualizacion(): EstadoActualizacion {
  const script = path.join(raiz, "actualizar.ps1");
  if (!existsSync(script)) throw new Error("Falta actualizar.ps1.");
  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-UnaVez"],
    { cwd: raiz, encoding: "utf8", timeout: 120000, windowsHide: true },
  );
  if (result.status !== 0) {
    const detalle = (result.stderr || result.stdout || "No se pudo revisar la actualización.").trim();
    throw new Error(detalle.slice(0, 400));
  }
  return leerEstadoActualizacion();
}
