# Mapa de Red — estilo Cisco Packet Tracer

Aplicación web en español para analizar alcance y dibujar la topología de redes Wi-Fi locales y redes móviles (por ejemplo Claro 4G/5G).

## Honestidad del navegador

Un navegador **no puede** enviar ICMP ni tramas ARP. Esta app no inventa hosts ni latencias.

Hay tres caminos reales:

1. **Modo web / HTTP**: contexto del cliente (IP pública, operadora, ASN, ciudad, `navigator.connection`) y tiempos HTTP/HTTPS. El backend solo sondea destinos **públicos** (DNS, TCP, HTTP y, si el servidor lo permite, ICMP).
2. **Agente local / Termux**: script Python o Node en su PC o teléfono. Hace ICMP, ARP, TCP y traceroute y entrega JSON en `http://localhost:8765`.
3. **Parser / importador**: pegue salida real de `ping`, `traceroute`/`tracert`, `arp -a`, `ip addr` o `nmap`.

Los botones **Ejemplo: Wi-Fi Claro Hogar** y **Ejemplo: Red Móvil Claro 4G/5G CGNAT** cargan datos de demostración, siempre marcados con el banner **MODO DEMO / EJEMPLO**. Esos ejemplos no llevan insignias de CDN inventadas.

## Primer arranque (un solo comando)

No hace falta instalar dependencias a mano. En la raíz del repositorio:

**Linux, macOS y Termux**

```bash
chmod +x start.sh
./start.sh
```

`start.sh` comprueba Node.js y npm. Si faltan, detecta `apt`, `dnf`, `pacman`, `apk` o `pkg` (Termux) e instala Node. En macOS usa Homebrew si está disponible. Luego, si no existe `node_modules` o `package-lock.json` es más reciente, ejecuta `npm install` y arranca `npm run dev`.

Opciones:

```bash
./start.sh --prod          # compila y arranca producción
./start.sh --port 3000
./start.sh --solo-preparar # instala y no inicia el servidor
./start.sh --abrir         # intenta abrir el navegador
```

**Windows**

```bat
start.bat
```

o en PowerShell:

```powershell
.\start.ps1
```

Si Node.js falta, el script intenta `winget install OpenJS.NodeJS.LTS`. Si `winget` no está, indica instalar Node.js LTS desde https://nodejs.org. La primera vez ejecuta `npm install` cuando no existe `node_modules` y abre la app. `--abrir` en el `.bat` y `-Abrir` en PowerShell abren el navegador.

Abra [http://localhost:3000](http://localhost:3000).

## Detección de CDN

En un destino público, la sonda del backend lee cabeceras HTTP/HTTPS (sin seguir redirecciones, para conservar las del borde), la cadena CNAME y el ASN/organización cuando están disponibles.

Proveedores reconocidos: Cloudflare, Amazon CloudFront, Fastly, Akamai, Vercel, Google Cloud CDN y Azure Front Door (también BunnyCDN e Imperva si aparecen sus señales). El resultado incluye proveedor, confianza, evidencia y PoP cuando la cabecera lo expone (`cf-ray`, `x-amz-cf-pop`, `x-vercel-id`).

Un ASN amplio de nube (Amazon, Google o Microsoft) **no** se toma solo como CDN. Si no hay señales, el texto es exactamente **Sin CDN detectado**.

En la consola:

```text
cdn www.cloudflare.com
```

El mapa muestra la insignia `CDN · Cloudflare` (u otro proveedor) y el inspector tiene la sección **CDN / Edge**. El filtro **Filtrar CDN** deja los nodos con CDN detectado.

## Desarrollo manual

```bash
npm install
npm run dev
```

```bash
npm test
npm run build
```

## Agente local

El agente Python y el de Node usan solo la biblioteca estándar. No necesitan pip ni paquetes npm.

Primer arranque:

```bash
# Linux, macOS, Termux
bash public/agente/iniciar_agente.sh

# Windows
public\agente\iniciar_agente.bat
```

El lanzador instala Python si falta (`pkg`, `apt`, `dnf`, `pacman`, Homebrew o `winget`) y las herramientas `ping`, `traceroute`/`tracert`, `arp` e `ip` cuando el sistema lo permite. Si hace falta `sudo` o una ventana de administrador, imprime la orden exacta.

Manual:

```bash
python public/agente/agente_local.py
python public/agente/agente_local.py --cdn www.cloudflare.com
# Android Termux, si ya tiene Python:
pkg install python
python agente_local.py
```

Si la web está en HTTPS, el navegador bloquea `localhost`. En ese caso:

```bash
python agente_local.py --json 192.168.0.0/24
```

y pegue el JSON en la pestaña Importar. El campo `cdn` del JSON se conserva.

## Aviso

Use estas sondas solo en redes y equipos que usted administra o tiene permiso de inspeccionar.
