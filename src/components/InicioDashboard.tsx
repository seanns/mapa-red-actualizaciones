"use client";

interface Props {
  onEjemplo: (kind: "wifi" | "movil") => void;
  onEscanear: () => void;
  onDiagnostico: () => void;
  onDominios: () => void;
}

const PASOS = [
  {
    titulo: "1. Contexto",
    texto: "La app lee la IP pública, la operadora y la red de este equipo. El navegador no envía ICMP ni ARP.",
  },
  {
    titulo: "2. Escaneo",
    texto: "Escanea el rango local, prueba destinos públicos y dibuja puerta de enlace, DNS, CDN y latencia.",
  },
  {
    titulo: "3. Dominios",
    texto: "Inventaria subdominios y dominios asociados, y repite la búsqueda hasta que no quede otro host relacionado.",
  },
  {
    titulo: "4. Ficha",
    texto: "Pulse un nodo para ver IP, TLS, CDN, tecnologías y destinos relacionados. Visible no significa autorizado.",
  },
];

export function InicioDashboard({ onEjemplo, onEscanear, onDiagnostico, onDominios }: Props) {
  return (
    <section className="inicio">
      <div className="inicio-hero">
        <p className="kicker">Cómo funciona</p>
        <h2>Mapa de Red</h2>
        <p>
          Consola para ver qué alcanza este equipo: LAN, salida a Internet, diagnóstico de la conexión y dominios
          públicos. Los ejemplos de abajo son demostraciones. No son un escaneo de su red.
        </p>
        <div className="btn-row">
          <button className="btn primary" type="button" onClick={onEscanear}>
            Nuevo escaneo
          </button>
          <button className="btn" type="button" onClick={onDiagnostico}>
            Diagnóstico
          </button>
          <button className="btn" type="button" onClick={onDominios}>
            Escanear dominio
          </button>
        </div>
      </div>

      <div className="inicio-pasos">
        {PASOS.map((paso) => (
          <article key={paso.titulo} className="inicio-card">
            <h3>{paso.titulo}</h3>
            <p>{paso.texto}</p>
          </article>
        ))}
      </div>

      <div className="inicio-ejemplos">
        <h3>Ejemplos para ver el mapa</h3>
        <div className="inicio-grid">
          <article className="inicio-card">
            <h3>Wi-Fi hogar</h3>
            <p>Teléfono, PC, ONT, Internet, portal y DNS. Datos ilustrativos, marcados como demo.</p>
            <button className="btn" type="button" onClick={() => onEjemplo("wifi")}>
              Abrir ejemplo Wi-Fi
            </button>
          </article>
          <article className="inicio-card">
            <h3>Móvil CGNAT</h3>
            <p>Teléfono, antena, CGNAT de la operadora e Internet. También es un ejemplo, no su red real.</p>
            <button className="btn" type="button" onClick={() => onEjemplo("movil")}>
              Abrir ejemplo móvil
            </button>
          </article>
        </div>
      </div>
    </section>
  );
}
