# Mapa de Red — estilo Cisco Packet Tracer

Aplicación web en español para analizar alcance y dibujar la topología de redes Wi-Fi locales y redes móviles (por ejemplo Claro 4G/5G).

## Honestidad del navegador

Un navegador **no puede** enviar ICMP ni tramas ARP. Esta app no inventa hosts ni latencias.

El botón **Escanear rango** lee la red de este equipo (IP, máscara, puerta de enlace y DNS), usa el CIDR local real y, además de la LAN, comprueba destinos públicos alcanzables por el proveedor: DNS, GET/HEAD y CDN.

Hay tres caminos reales:

1. **Modo web / HTTP**: contexto del cliente (IP pública, operadora, ASN, ciudad, `navigator.connection`) y tiempos HTTP/HTTPS. El backend solo sondea destinos **públicos** (DNS, TCP, HTTP y, si el servidor lo permite, ICMP).
2. **Agente local / Termux**: script Python o Node en su PC o teléfono. Hace ICMP, ARP, TCP y traceroute y entrega JSON en `http://localhost:8765`.
3. **Parser / importador**: pegue salida real de `ping`, `traceroute`/`tracert`, `arp -a`, `ip addr` o `nmap`.

Al abrir la app aparece el inicio, que explica cómo funciona el software. Los ejemplos **Wi-Fi** y **Móvil CGNAT** están ahí y cargan datos de demostración, siempre marcados con el banner **MODO DEMO / EJEMPLO**. Esos ejemplos no llevan insignias de CDN inventadas.

**Nuevo escaneo** vacía el mapa y deja lista la pestaña Escaneo. El escáner de dominios añade al mapa los subdominios, los dominios asociados, el CDN detectado y los servidores NS, MX o destinos CNAME hallados, junto con los servicios HTTP o puertos observados.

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

Abra [http://localhost:3000](http://localhost:3000). El servidor y el agente escuchan solo en este equipo (`127.0.0.1`).

Al arrancar, `start.ps1`, `start.bat` y `start.sh` dejan un actualizador escuchando el repositorio de GitHub indicado en `actualizacion.json`. Si hay un commit nuevo, descarga ese código, actualiza los archivos y, si cambió `package-lock.json`, ejecuta `npm install`. Para dejarlo activo también al iniciar sesión:

```powershell
.\activar_actualizaciones.ps1
```

```bash
bash activar_actualizaciones.sh
```

## Diagnóstico de mi conexión

En la pestaña **Diagnóstico** la app lee el equipo local (Wi-Fi, interfaz, DHCP, DNS, rutas), la IP pública, el portal cautivo y, si usted confirma el alcance, resuelve DNS y consulta con GET/HEAD, TLS, CDN y WAF solo destinos públicos o autorizados.

No escanea rangos privados, no accede a otros dispositivos, no prueba payloads y no intenta evadir firewall, WAF, CAPTCHA ni autenticación. **Visible desde mi equipo** no significa **autorizado para acceder**.

Al terminar, el resultado pasa al mapa: este equipo, puerta de enlace, DNS configurados, saltos de traceroute con IP real y destinos consultados con su CDN si se detectó. Los saltos sin respuesta no se inventan. **Ver en el mapa** abre esa topología.

El mismo camino local (puerta de enlace, DNS del proveedor y destinos públicos con CDN) también aparece al pulsar **Escanear rango** en la pestaña Escaneo. El CIDR por defecto se toma de la IP y la máscara de este PC, no de un `192.168.0.0/24` genérico.

## Escáner de dominios y subdominios

En la pestaña **Dominios** indique un dominio público. Sin confirmación solo se resuelve el DNS del dominio principal. Si confirma la autorización, la app busca subdominios por nombres habituales y por certificados públicos (CT), y también dominios asociados: la misma marca en otro sufijo, un nombre del certificado, un CNAME o una redirección. Con cada asociado repite el inventario hasta que no aparece otro con IP pública, con un tope de 2000 dominios y un límite de una hora. Un aviso en la esquina derecha pregunta si el escaneo debe continuar sin límite de tiempo. Luego consulta GET/HEAD en unos pocos para ver HTTP y CDN.

No hace fuerza bruta masiva, transferencia de zona, payloads ni evasión de firewall o WAF. El resultado pasa al mapa y se puede exportar a JSON. En la consola: `dominios cloudflare.com`.

## Ficha al pulsar un nodo

Al seleccionar un host, puerta de enlace, DNS, ONT o portal, el inspector muestra una ficha con IP, rangos, conexión, DNS, TLS (si usa TLS, versión y certificado), CDN, tecnologías observadas, puertos y destinos relacionados en el mapa. Los destinos públicos se consultan con DNS, GET/HEAD y el certificado presentado. Los nodos locales usan los datos del equipo y del agente. Visible no significa autorizado para acceder.

## Ordenar el mapa

El botón **Ordenar** coloca el camino de red a la izquierda, los hosts en una grilla y los concentradores de CDN o IP debajo. Los nombres se acortan al subdominio y el mapa se encuadra a un tamaño legible. Las relaciones de servicio (subdominio, DNS, MX, CDN, misma IP) siguen visibles como líneas discontinuas. Un escaneo de dominios con muchos nombres usa este orden automáticamente.

## Relaciones de servicio y colores

El mapa dibuja relaciones entre servicios con líneas discontinuas: subdominio, CNAME, misma IP, CDN, DNS y HTTP local. El botón **Relaciones de servicio** las muestra u oculta. El botón **Colores** cambia la interfaz entre Negro, Claro, Azul y Contraste.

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
