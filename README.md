# Mapa de Red — estilo Cisco Packet Tracer

Aplicación web en español para analizar alcance y dibujar la topología de redes Wi-Fi locales y redes móviles (por ejemplo Claro 4G/5G).

## Honestidad del navegador

Un navegador **no puede** enviar ICMP ni tramas ARP. Esta app no inventa hosts ni latencias.

Hay tres caminos reales:

1. **Modo web / HTTP**: contexto del cliente (IP pública, operadora, ASN, ciudad, `navigator.connection`) y tiempos HTTP/HTTPS. El backend solo sondea destinos **públicos** (DNS, TCP, HTTP y, si el servidor lo permite, ICMP).
2. **Agente local / Termux**: script Python o Node en su PC o teléfono. Hace ICMP, ARP, TCP y traceroute y entrega JSON en `http://localhost:8765`.
3. **Parser / importador**: pegue salida real de `ping`, `traceroute`/`tracert`, `arp -a`, `ip addr` o `nmap`.

Los botones **Ejemplo: Wi-Fi Claro Hogar** y **Ejemplo: Red Móvil Claro 4G/5G CGNAT** cargan datos de demostración, siempre marcados con el banner **MODO DEMO / EJEMPLO**.

## Desarrollo

```bash
npm install
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000).

```bash
npm test
npm run build
```

## Agente local

```bash
python public/agente/agente_local.py
# Android Termux:
pkg install python
python agente_local.py
```

Si la web está en HTTPS, el navegador bloquea `localhost`. En ese caso:

```bash
python agente_local.py --json 192.168.0.0/24
```

y pegue el JSON en la pestaña Importar.

## Aviso

Use estas sondas solo en redes y equipos que usted administra o tiene permiso de inspeccionar.
