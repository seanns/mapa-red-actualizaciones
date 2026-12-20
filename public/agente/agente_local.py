#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Agente local Mapa de Red (Packet Tracer).
Biblioteca estándar únicamente. Compatible con Linux, macOS, Windows y Android Termux.

Uso:
  python agente_local.py
  python agente_local.py --puerto 8765

Luego, en la app (si la abre por HTTP en localhost) pulse Conectar.
Si la app está en HTTPS, copie el JSON de:
  python agente_local.py --json 192.168.0.0/24
y péguelo en la pestaña Importar.
"""
from __future__ import print_function

import argparse
import ipaddress
import json
import os
import platform
import re
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = 1
IS_WIN = platform.system().lower().startswith("win")
LOCK = threading.Lock()
MAX_BODY = 8192
HOST_RE = re.compile(
    r"^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$",
    re.I,
)
ORIGEN_LOCAL = re.compile(r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$", re.I)
REDES_LOCALES = (
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("100.64.0.0/10"),
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("127.0.0.0/8"),
)


def run(cmd, timeout=8):
    try:
        proc = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=timeout,
            universal_newlines=True,
        )
        return proc.returncode, proc.stdout or "", proc.stderr or ""
    except Exception as exc:
        return 1, "", str(exc)


def which(names):
    paths = os.environ.get("PATH", "").split(os.pathsep)
    extras = ["/system/bin", "/system/xbin", "/usr/bin", "/bin", "/usr/sbin"]
    for folder in paths + extras:
        for name in names:
            candidate = os.path.join(folder, name)
            if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
                return candidate
            if IS_WIN:
                exe = candidate + ".exe"
                if os.path.isfile(exe):
                    return exe
    return None


def local_ips():
    found = []
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127.") and ip not in found:
                found.append(ip)
    except Exception:
        pass
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        sock.close()
        if ip and ip not in found and not ip.startswith("127."):
            found.insert(0, ip)
    except Exception:
        pass
    return found


def default_gateway():
    if IS_WIN:
        code, out, _ = run(["route", "print", "0.0.0.0"], timeout=6)
        if code == 0:
            for line in out.splitlines():
                if re.search(r"0\.0\.0\.0\s+0\.0\.0\.0", line):
                    parts = line.split()
                    for part in parts:
                        if re.match(r"^\d+\.\d+\.\d+\.\d+$", part) and part != "0.0.0.0":
                            return part
    else:
        code, out, _ = run(["ip", "route"], timeout=4)
        if code == 0:
            match = re.search(r"default via (\d+\.\d+\.\d+\.\d+)", out)
            if match:
                return match.group(1)
        code, out, _ = run(["ip", "route", "show", "default"], timeout=4)
        match = re.search(r"default via (\d+\.\d+\.\d+\.\d+)", out)
        if match:
            return match.group(1)
        # Termux / Android
        code, out, _ = run(["ip", "route"], timeout=4)
    return None


def parse_ping_ms(text):
    match = re.search(r"time[=<]\s*([\d.]+)\s*ms", text, re.I) or re.search(
        r"tiempo[=<]\s*([\d.]+)\s*ms", text, re.I
    )
    if match:
        return float(match.group(1))
    return None


def host_valido(host):
    if not isinstance(host, str):
        return False
    value = host.strip()
    if not value or value.startswith("-") or len(value) > 253 or value.isdigit():
        return False
    try:
        parsed = ipaddress.ip_address(value)
        return parsed.version == 4
    except ValueError:
        return bool(HOST_RE.match(value))


def cidr_local(cidr):
    try:
        net = ipaddress.ip_network(cidr, strict=False)
    except ValueError:
        return False
    if net.version != 4:
        return False
    return any(net.subnet_of(base) for base in REDES_LOCALES)


def puertos_validos(ports, fallback):
    if ports is None:
        return list(fallback)
    if not isinstance(ports, list):
        raise ValueError("La lista de puertos no es válida.")
    out = []
    for item in ports:
        port = int(item)
        if port < 1 or port > 65535:
            raise ValueError("Hay un puerto fuera del rango 1-65535.")
        if port not in out:
            out.append(port)
        if len(out) >= 8:
            break
    if not out:
        raise ValueError("Indique al menos un puerto TCP válido.")
    return out


def ping_host(host, count=1):
    if not host_valido(host):
        raise ValueError("Host no válido.")
    count = max(1, min(4, int(count or 1)))
    ping_bin = which(["ping"]) or "ping"
    if IS_WIN:
        cmd = [ping_bin, "-n", str(count), "-w", "1000", host]
    elif platform.system().lower() == "darwin":
        cmd = [ping_bin, "-c", str(count), "-W", "1000", host]
    else:
        cmd = [ping_bin, "-c", str(count), "-W", "1", host]
    code, out, err = run(cmd, timeout=max(4, count * 2 + 2))
    text = out + "\n" + err
    times = [float(x) for x in re.findall(r"(?:time|tiempo)[=<]\s*([\d.]+)\s*ms", text, re.I)]
    received = bool(times) or bool(re.search(r"bytes from|respuesta desde|reply from|1 received|recibidos = [1-9]", text, re.I))
    avg = sum(times) / len(times) if times else parse_ping_ms(text)
    loss = None
    linux_loss = re.search(r"([\d.]+)% packet loss", text)
    if linux_loss:
        loss = float(linux_loss.group(1))
    return {
        "ip": host,
        "vivo": bool(received and (loss is None or loss < 100)),
        "rttMs": avg,
        "minMs": min(times) if times else avg,
        "maxMs": max(times) if times else avg,
        "lossPct": loss if loss is not None else (0 if received else 100),
        "metodo": "icmp",
        "detalle": text.strip()[-400:],
        "codigo": code,
    }


def arp_table():
    entries = []
    commands = []
    if which(["ip"]):
        commands.append(["ip", "neigh"])
    if which(["arp"]):
        commands.append(["arp", "-a"] if not IS_WIN else ["arp", "-a"])
    text = ""
    for cmd in commands:
        code, out, err = run(cmd, timeout=5)
        if code == 0 and (out or err):
            text += "\n" + out + "\n" + err
    for match in re.finditer(
        r"(\d+\.\d+\.\d+\.\d+).{0,40}?(([0-9a-f]{2}[:-]){5}[0-9a-f]{2})",
        text,
        re.I,
    ):
        entries.append({"ip": match.group(1), "mac": match.group(2).replace("-", ":").lower(), "vivo": True, "metodo": "arp"})
    # unique
    uniq = {}
    for item in entries:
        uniq[item["ip"]] = item
    return list(uniq.values()), text


def tcp_check(host, port, timeout=0.6):
    start = time.time()
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.settimeout(timeout)
    try:
        sock.connect((host, port))
        sock.close()
        return True, (time.time() - start) * 1000.0
    except Exception:
        try:
            sock.close()
        except Exception:
            pass
        return False, None


def traceroute(host):
    if not host_valido(host):
        raise ValueError("Host no válido.")
    hops = []
    if IS_WIN:
        cmd = ["tracert", "-d", "-w", "800", "-h", "20", host]
    else:
        tracer = which(["traceroute", "tracepath"])
        if tracer and tracer.endswith("tracepath"):
            cmd = [tracer, "-n", host]
        elif tracer:
            cmd = [tracer, "-n", "-w", "1", "-q", "1", "-m", "20", host]
        else:
            return {"destino": host, "saltos": [], "error": "No hay traceroute/tracepath/tracert en este sistema. En Termux: pkg install traceroute"}
    code, out, err = run(cmd, timeout=45)
    text = out + "\n" + err
    for line in text.splitlines():
        match = re.match(r"\s*(\d+)\s+(.*)", line)
        if not match:
            continue
        hop = int(match.group(1))
        rest = match.group(2)
        if "*" in rest and not re.search(r"\d+\.\d+\.\d+\.\d+", rest):
            hops.append({"hop": hop, "timeout": True, "rttMs": None})
            continue
        ip_match = re.search(r"(\d+\.\d+\.\d+\.\d+)", rest)
        times = [float(x) for x in re.findall(r"([\d.]+)\s*ms", rest)]
        hops.append(
            {
                "hop": hop,
                "ip": ip_match.group(1) if ip_match else None,
                "rttMs": (sum(times) / len(times)) if times else None,
                "timeout": False,
            }
        )
    return {"destino": host, "saltos": hops, "crudo": text[-2000:], "codigo": code}


def fetch_http_headers(host):
    try:
        import http.client
    except Exception:
        return {}
    for use_tls, port in ((True, 443), (False, 80)):
        conn = None
        try:
            conn = http.client.HTTPSConnection(host, port, timeout=4) if use_tls else http.client.HTTPConnection(host, port, timeout=4)
            conn.request("GET", "/", headers={"User-Agent": "MapaRedAgente/1.0", "Host": host})
            resp = conn.getresponse()
            headers = {}
            for key, value in resp.getheaders():
                headers[key.lower()] = value
            resp.read()
            return headers
        except Exception:
            continue
        finally:
            if conn:
                try:
                    conn.close()
                except Exception:
                    pass
    return {}


def cname_chain(host):
    dig = which(["dig"])
    if not dig:
        return []
    chain = []
    current = host
    for _ in range(6):
        code, out, _ = run([dig, "+short", "CNAME", current], timeout=4)
        if code != 0:
            break
        nxt = ""
        for line in out.splitlines():
            line = line.strip().rstrip(".")
            if line:
                nxt = line
                break
        if not nxt or nxt == current:
            break
        chain.append(nxt)
        current = nxt
    return chain


def detect_cdn(headers, cnames):
    headers = {str(k).lower(): str(v) for k, v in (headers or {}).items()}
    cnames = [str(item).lower().rstrip(".") for item in (cnames or [])]
    evidence = []
    provider = None
    badge = None
    pop = None

    def hit(name, short, source, signal, detail, edge=None):
        nonlocal provider, badge, pop
        if provider:
            return
        provider = name
        badge = "CDN · " + short
        if edge and not pop:
            pop = edge
        evidence.append({"source": source, "signal": signal, "detail": detail})

    cf_ray = headers.get("cf-ray", "")
    if cf_ray or headers.get("cf-cache-status") or "cloudflare" in headers.get("server", "").lower():
        edge = cf_ray.split("-")[-1].upper() if cf_ray and len(cf_ray.split("-")[-1]) >= 3 else None
        hit("Cloudflare", "Cloudflare", "header", "cf-ray" if cf_ray else "server", "Cabecera Cloudflare: %s" % (cf_ray or headers.get("cf-cache-status") or headers.get("server")), edge)
    elif any(name.endswith(".cloudflare.net") or name.endswith(".cdn.cloudflare.net") for name in cnames):
        match = next(name for name in cnames if "cloudflare.net" in name)
        hit("Cloudflare", "Cloudflare", "cname", "cloudflare.net", "CNAME %s" % match)

    if headers.get("x-amz-cf-id") or headers.get("x-amz-cf-pop") or "cloudfront" in headers.get("via", "").lower() or "cloudfront" in headers.get("x-cache", "").lower() or "cloudfront" in headers.get("server", "").lower():
        pop_raw = headers.get("x-amz-cf-pop", "")
        edge = pop_raw[:3].upper() if len(pop_raw) >= 3 else None
        hit("Amazon CloudFront", "CloudFront", "header", "x-amz-cf-id", "Cabecera CloudFront: %s" % (headers.get("x-amz-cf-pop") or headers.get("x-amz-cf-id") or headers.get("via") or headers.get("server")), edge)
    elif any(name.endswith(".cloudfront.net") for name in cnames):
        hit("Amazon CloudFront", "CloudFront", "cname", "cloudfront.net", "CNAME %s" % next(name for name in cnames if name.endswith(".cloudfront.net")))

    if headers.get("x-fastly-request-id") or headers.get("x-served-by") or any(name.endswith(".fastly.net") for name in cnames):
        hit("Fastly", "Fastly", "header", "x-served-by", "Cabecera Fastly: %s" % (headers.get("x-fastly-request-id") or headers.get("x-served-by") or "CNAME"))
    if any(key.startswith("akamai-") or key.startswith("x-akamai-") for key in headers) or "akamai" in headers.get("server", "").lower() or any("akamai" in name or "edgekey.net" in name or "edgesuite.net" in name for name in cnames):
        hit("Akamai", "Akamai", "header", "akamai", "Señal Akamai en cabeceras o CNAME")
    if headers.get("x-vercel-id") or headers.get("x-vercel-cache") or headers.get("server", "").lower() == "vercel":
        vercel = headers.get("x-vercel-id", "")
        hit("Vercel", "Vercel", "header", "x-vercel-id", "Cabecera Vercel: %s" % (vercel or headers.get("x-vercel-cache") or headers.get("server")), vercel.split("::")[0] if vercel else None)
    if "google-edge-cache" in headers.get("server", "").lower() or ("1.1 google" in headers.get("via", "").lower() and (headers.get("age") or "google" in headers.get("x-cache", "").lower())):
        hit("Google Cloud CDN", "Google CDN", "header", "via", "Cabecera Google Cloud CDN: %s" % headers.get("via", headers.get("server", "")))
    if headers.get("x-azure-ref") or headers.get("x-azure-fdid") or any(name.endswith(".azurefd.net") or name.endswith(".azureedge.net") for name in cnames):
        hit("Azure Front Door", "Azure Front Door", "header", "x-azure-ref", "Señal Azure Front Door")

    if not provider:
        return {"detected": False, "provider": None, "label": "Sin CDN detectado", "badge": None, "confidence": "ninguna", "evidence": []}
    return {
        "detected": True,
        "provider": provider,
        "label": provider,
        "badge": badge,
        "confidence": "alta" if evidence else "ninguna",
        "pop": pop,
        "evidence": evidence,
    }


def expand_cidr(cidr, limit=256):
    net = ipaddress.ip_network(cidr, strict=False)
    hosts = [str(ip) for ip in net.hosts()]
    if not hosts and net.num_addresses == 1:
        hosts = [str(net.network_address)]
    if len(hosts) > limit:
        raise ValueError("El rango supera %s hosts. Use un /24 o más específico." % limit)
    return hosts


def scan_cidr(cidr, ports):
    if not cidr_local(cidr):
        raise ValueError("El agente solo barre rangos locales, CGNAT o de enlace.")
    ports = puertos_validos(ports, [80, 443, 53])
    hosts_out = []
    targets = expand_cidr(cidr)
    arp_entries, _ = arp_table()
    arp_map = {item["ip"]: item for item in arp_entries}
    cdn_lock = threading.Lock()
    cdn_left = {"n": 16}

    def worker(ip):
        result = ping_host(ip, 1)
        if ip in arp_map:
            result["mac"] = arp_map[ip].get("mac")
            result["vivo"] = True if result.get("vivo") or arp_map[ip].get("vivo") else result.get("vivo")
            if not result.get("metodo"):
                result["metodo"] = "arp"
            elif result.get("vivo") and "arp" not in result.get("metodo", ""):
                result["metodo"] = result.get("metodo", "icmp") + "+arp"
        open_ports = []
        if result.get("vivo"):
            for port in ports:
                ok, _lat = tcp_check(ip, port)
                if ok:
                    open_ports.append(port)
        result["puertos"] = open_ports
        if 80 in open_ports or 443 in open_ports:
            tomar = False
            with cdn_lock:
                if cdn_left["n"] > 0:
                    cdn_left["n"] -= 1
                    tomar = True
            if tomar:
                headers = fetch_http_headers(ip)
                result["cdn"] = detect_cdn(headers, [])
        try:
            result["hostname"] = socket.getfqdn(ip)
            if result["hostname"] == ip:
                result["hostname"] = None
        except Exception:
            result["hostname"] = None
        return result

    threads = []
    results = [None] * len(targets)

    def run_one(index, ip):
        results[index] = worker(ip)

    # modest concurrency
    batch = 32
    for start in range(0, len(targets), batch):
        chunk = []
        for offset, ip in enumerate(targets[start : start + batch]):
            t = threading.Thread(target=run_one, args=(start + offset, ip))
            t.start()
            chunk.append(t)
        for t in chunk:
            t.join()

    for item in results:
        if item and (item.get("vivo") or item.get("mac")):
            hosts_out.append(item)
    # include ARP neighbors even if ping filtered
    for item in arp_entries:
        if item["ip"] not in [h["ip"] for h in hosts_out]:
            if ipaddress.ip_address(item["ip"]) in ipaddress.ip_network(cidr, strict=False):
                hosts_out.append(item)
    return {
        "ok": True,
        "tipo": "escaneo",
        "cidr": cidr,
        "hosts": hosts_out,
        "ipsLocales": local_ips(),
        "puertaEnlace": default_gateway(),
        "totalSondeados": len(targets),
        "nota": "Resultados reales de ICMP/ARP/TCP de este equipo. No se inventan hosts.",
    }


def info_payload():
    ping_ok = which(["ping"]) is not None
    arp_ok = which(["arp", "ip"]) is not None
    trace_ok = which(["traceroute", "tracepath", "tracert"]) is not None
    return {
        "ok": True,
        "agente": "mapa-red-local",
        "version": VERSION,
        "hostname": socket.gethostname(),
        "sistema": "%s %s" % (platform.system(), platform.release()),
        "ipsLocales": local_ips(),
        "puertaEnlace": default_gateway(),
        "herramientas": {"ping": ping_ok, "arp": arp_ok, "traceroute": trace_ok, "tcp": True},
    }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stderr.write("[agente] " + (fmt % args) + "\n")

    def _origen(self):
        origin = self.headers.get("Origin")
        if not origin:
            return None
        if ORIGEN_LOCAL.match(origin.strip()):
            return origin.strip()
        return False

    def _cors(self):
        origin = self._origen()
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Access-Control-Request-Private-Network")

    def _json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _rechazar_origen(self):
        if self._origen() is False:
            self._json({"ok": False, "error": "Origen no permitido"}, 403)
            return True
        return False

    def do_OPTIONS(self):
        if self._rechazar_origen():
            return
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        if self._rechazar_origen():
            return
        if self.path.startswith("/salud") or self.path.startswith("/info"):
            self._json(info_payload())
            return
        if self.path.startswith("/arp"):
            entries, raw = arp_table()
            self._json({"ok": True, "hosts": entries, "crudo": raw[-2000:]})
            return
        self._json({"ok": False, "error": "Ruta no encontrada"}, 404)

    def do_POST(self):
        if self._rechazar_origen():
            return
        length = int(self.headers.get("Content-Length") or 0)
        if length < 0 or length > MAX_BODY:
            self._json({"ok": False, "error": "Cuerpo demasiado grande"}, 413)
            return
        raw = self.rfile.read(length) if length else b"{}"
        try:
            data = json.loads(raw.decode("utf-8") or "{}")
        except Exception:
            self._json({"ok": False, "error": "JSON inválido"}, 400)
            return
        try:
            if self.path.startswith("/ping"):
                host = data.get("host")
                count = int(data.get("count") or 4)
                self._json(ping_host(host, count))
                return
            if self.path.startswith("/traceroute"):
                self._json(traceroute(data.get("host")))
                return
            if self.path.startswith("/tcp"):
                host = data.get("host")
                port = int(data.get("port") or 80)
                if not host_valido(host) or port < 1 or port > 65535:
                    raise ValueError("Host o puerto no válido.")
                ok, lat = tcp_check(host, port)
                self._json({"ok": True, "abierto": ok, "latencyMs": lat})
                return
            if self.path.startswith("/cdn"):
                host = data.get("host")
                if not host_valido(host):
                    raise ValueError("Host no válido.")
                headers = fetch_http_headers(host)
                cnames = cname_chain(host)
                self._json({"ok": True, "host": host, "cdn": detect_cdn(headers, cnames), "cnames": cnames})
                return
            if self.path.startswith("/escanear"):
                cidr = data.get("cidr") or "192.168.0.0/24"
                ports = data.get("puertos")
                with LOCK:
                    self._json(scan_cidr(cidr, ports))
                return
        except Exception as exc:
            self._json({"ok": False, "error": str(exc)}, 400)
            return
        self._json({"ok": False, "error": "Ruta no encontrada"}, 404)


def main():
    parser = argparse.ArgumentParser(description="Agente local de mapa de red")
    parser.add_argument("--puerto", type=int, default=8765)
    parser.add_argument("--json", metavar="CIDR", help="Ejecuta un escaneo y escribe JSON en stdout")
    parser.add_argument("--ping", metavar="HOST")
    parser.add_argument("--traceroute", metavar="HOST")
    parser.add_argument("--cdn", metavar="HOST", help="Detecta CDN por cabeceras HTTP y CNAME")
    args = parser.parse_args()

    if args.json:
        print(json.dumps(scan_cidr(args.json, [80, 443, 53, 22]), ensure_ascii=False, indent=2))
        return
    if args.ping:
        print(json.dumps(ping_host(args.ping, 4), ensure_ascii=False, indent=2))
        return
    if args.traceroute:
        print(json.dumps(traceroute(args.traceroute), ensure_ascii=False, indent=2))
        return
    if args.cdn:
        if not host_valido(args.cdn):
            raise SystemExit("Host no válido.")
        headers = fetch_http_headers(args.cdn)
        cnames = cname_chain(args.cdn)
        print(json.dumps({"host": args.cdn, "cdn": detect_cdn(headers, cnames), "cnames": cnames}, ensure_ascii=False, indent=2))
        return

    server = ThreadingHTTPServer(("127.0.0.1", args.puerto), Handler)
    print("Agente local escuchando en http://127.0.0.1:%s" % args.puerto, flush=True)
    print("En Termux use el mismo comando. No cierre esta ventana mientras escanea.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nAgente detenido.")


if __name__ == "__main__":
    main()
