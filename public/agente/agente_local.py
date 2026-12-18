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


def ping_host(host, count=1):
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


def expand_cidr(cidr, limit=256):
    net = ipaddress.ip_network(cidr, strict=False)
    hosts = [str(ip) for ip in net.hosts()]
    if not hosts and net.num_addresses == 1:
        hosts = [str(net.network_address)]
    if len(hosts) > limit:
        raise ValueError("El rango supera %s hosts. Use un /24 o más específico." % limit)
    return hosts


def scan_cidr(cidr, ports):
    hosts_out = []
    targets = expand_cidr(cidr)
    arp_entries, _ = arp_table()
    arp_map = {item["ip"]: item for item in arp_entries}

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

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Access-Control-Request-Private-Network")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/salud") or self.path.startswith("/info"):
            self._json(info_payload())
            return
        if self.path.startswith("/arp"):
            entries, raw = arp_table()
            self._json({"ok": True, "hosts": entries, "crudo": raw[-2000:]})
            return
        self._json({"ok": False, "error": "Ruta no encontrada"}, 404)

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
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
                ok, lat = tcp_check(data.get("host"), int(data.get("port") or 80))
                self._json({"ok": True, "abierto": ok, "latencyMs": lat})
                return
            if self.path.startswith("/escanear"):
                cidr = data.get("cidr") or "192.168.0.0/24"
                ports = data.get("puertos") or [80, 443, 53]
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

    server = ThreadingHTTPServer(("0.0.0.0", args.puerto), Handler)
    print("Agente local escuchando en http://127.0.0.1:%s" % args.puerto)
    print("En Termux use el mismo comando. No cierre esta ventana mientras escanea.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nAgente detenido.")


if __name__ == "__main__":
    main()
