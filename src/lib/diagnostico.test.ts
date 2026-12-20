import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { destinoEnAlcance, esDestinoDiagnosticoPermitido, parseListaDominios } from "./diagnostico";
import { parseIpconfigAll, parseNetshWlan, parseRoutePrint, parseTraceroute } from "./diagnostico-parse";
import { detectWaf } from "./waf";

const NETSH = `
There is 1 interface on the system:

    Name                   : Wi-Fi
    State                  : connected
    SSID                   : lab-demo
    AP BSSID               : aa:bb:cc:dd:ee:ff
    Band                   : 5 GHz
    Channel                : 36
    Authentication         : WPA2-Personal
    Cipher                 : CCMP
    Signal                 : 88%
    Rssi                   : -50
    Radio type             : 802.11ac
    Network type           : Infrastructure
`;

const IPCONFIG = `
Wireless LAN adapter Wi-Fi:

   Description . . . . . . . . . . . : Demo NIC
   Physical Address. . . . . . . . . : 28-D0-43-58-31-0B
   DHCP Enabled. . . . . . . . . . . : Yes
   IPv4 Address. . . . . . . . . . . : 10.0.0.89(Preferred)
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 10.0.0.1
   DHCP Server . . . . . . . . . . . : 10.0.0.1
   DNS Servers . . . . . . . . . . . : 75.75.75.75
                                       75.75.76.76
`;

const ROUTE = `
IPv4 Route Table
===========================================================================
Active Routes:
Network Destination        Netmask          Gateway       Interface  Metric
          0.0.0.0          0.0.0.0         10.0.0.1        10.0.0.89     35
         10.0.0.0    255.255.255.0         On-link         10.0.0.89    291
===========================================================================
Persistent Routes:
  None
`;

describe("diagnóstico de conexión", () => {
  it("lee SSID, BSSID, canal, señal y seguridad de netsh", () => {
    const wifi = parseNetshWlan(NETSH);
    assert.equal(wifi.conectado, true);
    assert.equal(wifi.ssid, "lab-demo");
    assert.equal(wifi.bssid, "aa:bb:cc:dd:ee:ff");
    assert.equal(wifi.canal, "36");
    assert.equal(wifi.senal, "88%");
    assert.equal(wifi.autenticacion, "WPA2-Personal");
  });

  it("lee IP, máscara, puerta, DHCP y DNS de ipconfig", () => {
    const [wifi] = parseIpconfigAll(IPCONFIG);
    assert.equal(wifi.ipv4, "10.0.0.89");
    assert.equal(wifi.mascara, "255.255.255.0");
    assert.equal(wifi.puertaEnlace, "10.0.0.1");
    assert.equal(wifi.dhcpServidor, "10.0.0.1");
    assert.deepEqual(wifi.dns, ["75.75.75.75", "75.75.76.76"]);
  });

  it("lee la ruta por defecto", () => {
    const rutas = parseRoutePrint(ROUTE);
    assert.equal(rutas[0]?.destino, "0.0.0.0");
    assert.equal(rutas[0]?.puertaEnlace, "10.0.0.1");
  });

  it("rechaza LAN y acepta destinos públicos", () => {
    assert.equal(esDestinoDiagnosticoPermitido("192.168.0.1").ok, false);
    assert.equal(esDestinoDiagnosticoPermitido("10.0.0.1").ok, false);
    assert.equal(esDestinoDiagnosticoPermitido("www.cloudflare.com").ok, true);
    assert.deepEqual(parseListaDominios("https://www.cloudflare.com/cdn, dns.google"), [
      "www.cloudflare.com",
      "dns.google",
    ]);
    assert.equal(destinoEnAlcance("assets.cloudflare.com", ["cloudflare.com"]), true);
    assert.equal(destinoEnAlcance("example.com", ["cloudflare.com"]), false);
  });

  it("detecta WAF o borde solo de forma informativa", () => {
    const waf = detectWaf({ "cf-ray": "abc-MIA", server: "cloudflare" });
    assert.equal(waf.detected, true);
    assert.equal(waf.provider, "Cloudflare");
    assert.equal(detectWaf({ server: "nginx" }).detected, false);
  });

  it("interpreta saltos de tracert", () => {
    const hops = parseTraceroute("  1    <1 ms    <1 ms    <1 ms  10.0.0.1\n  2     *        *        *     Request timed out.");
    assert.equal(hops[0]?.ip, "10.0.0.1");
    assert.equal(hops[1]?.timeout, true);
  });
});
