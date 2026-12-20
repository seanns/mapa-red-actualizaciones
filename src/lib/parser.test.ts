import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cidrDesdeIpMascara, expandCidr, ipv4EnCidr, isPrivateOrReservedIpv4, parseCidr } from "./ip";
import { parseNetworkOutput } from "./parser";

describe("CIDR y direcciones", () => {
  it("expande un /30 sin red ni broadcast", () => {
    assert.deepEqual(expandCidr("192.168.0.0/30"), ["192.168.0.1", "192.168.0.2"]);
  });

  it("marca RFC1918 y CGNAT como no públicas", () => {
    assert.equal(isPrivateOrReservedIpv4("192.168.0.1"), true);
    assert.equal(isPrivateOrReservedIpv4("100.64.1.2"), true);
    assert.equal(isPrivateOrReservedIpv4("8.8.8.8"), false);
  });

  it("arma el CIDR local desde IP y máscara", () => {
    assert.equal(cidrDesdeIpMascara("10.0.0.89", "255.255.255.0"), "10.0.0.0/24");
    assert.equal(cidrDesdeIpMascara("192.168.1.20", "255.255.255.0"), "192.168.1.0/24");
  });

  it("detecta si una IP pertenece al CIDR", () => {
    assert.equal(ipv4EnCidr("10.0.0.89", "10.0.0.0/24"), true);
    assert.equal(ipv4EnCidr("10.0.0.89", "192.168.0.0/24"), false);
  });

  it("parsea CIDR", () => {
    const parsed = parseCidr("10.0.0.0/24");
    assert.equal(parsed?.base, "10.0.0.0");
    assert.equal(parsed?.size, 256);
  });
});

describe("parser de salidas reales", () => {
  it("lee ping de Linux", () => {
    const parsed = parseNetworkOutput(`
PING 8.8.8.8 (8.8.8.8) 56(84) bytes of data.
64 bytes from 8.8.8.8: icmp_seq=1 ttl=117 time=12.3 ms
64 bytes from 8.8.8.8: icmp_seq=2 ttl=117 time=13.1 ms
--- 8.8.8.8 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1001ms
rtt min/avg/max/mdev = 12.300/12.700/13.100/0.400 ms
`);
    assert.equal(parsed.hosts[0]?.ip, "8.8.8.8");
    assert.equal(parsed.hosts[0]?.vivo, true);
    assert.ok((parsed.hosts[0]?.rttMs ?? 0) > 12);
  });

  it("lee ping de Windows en español", () => {
    const parsed = parseNetworkOutput(`
Haciendo ping a 1.1.1.1 con 32 bytes de datos:
Respuesta desde 1.1.1.1: bytes=32 tiempo=18ms TTL=57
Estadísticas de ping para 1.1.1.1:
    Paquetes: enviados = 1, recibidos = 1, perdidos = 0 (0% perdidos),
Tiempos aproximados de ida y vuelta en milisegundos:
    Mínimo = 18ms, Máximo = 18ms, Media = 18ms
`);
    assert.equal(parsed.hosts[0]?.ip, "1.1.1.1");
    assert.equal(parsed.hosts[0]?.vivo, true);
  });

  it("lee traceroute y no inventa hops vacíos como vivos", () => {
    const parsed = parseNetworkOutput(`
traceroute to 1.1.1.1 (1.1.1.1), 30 hops max
 1  192.168.0.1  1.234 ms  1.100 ms  1.050 ms
 2  100.64.0.1  8.200 ms  8.100 ms  8.400 ms
 3  * * *
 4  1.1.1.1  14.2 ms  14.0 ms  13.9 ms
`);
    assert.equal(parsed.hops.length, 4);
    assert.equal(parsed.hops[2]?.timeout, true);
    assert.equal(parsed.hosts.some((h) => h.ip === "192.168.0.1"), true);
  });

  it("lee ARP de Linux y Windows", () => {
    const linux = parseNetworkOutput("? (192.168.0.1) at aa:bb:cc:dd:ee:ff [ether] on wlan0");
    assert.equal(linux.hosts[0]?.mac, "aa:bb:cc:dd:ee:ff");
    const windows = parseNetworkOutput(`
Interface: 192.168.0.10 --- 0x5
  Internet Address      Physical Address      Type
  192.168.0.1           aa-bb-cc-dd-ee-ff     dynamic
`);
    assert.equal(windows.localIps.includes("192.168.0.10"), true);
    assert.equal(windows.hosts[0]?.ip, "192.168.0.1");
  });

  it("lee nmap con puertos abiertos", () => {
    const parsed = parseNetworkOutput(`
Nmap scan report for 192.168.0.1
Host is up (0.0023s latency).
PORT   STATE SERVICE
80/tcp open  http
443/tcp open  https
`);
    assert.equal(parsed.hosts[0]?.ip, "192.168.0.1");
    assert.deepEqual(parsed.hosts[0]?.puertos, [80, 443]);
  });
});
