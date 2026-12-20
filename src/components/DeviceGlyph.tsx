import type { DeviceKind } from "@/lib/types";

export function GlyphShape({ kind }: { kind: DeviceKind }) {
  switch (kind) {
    case "smartphone":
      return (
        <>
          <rect x="20" y="6" width="24" height="52" rx="4" fill="#1a1a1a" stroke="#d0d0d0" strokeWidth="2" />
          <rect x="23" y="12" width="18" height="34" fill="#050505" />
          <circle cx="32" cy="51" r="2.2" fill="#d0d0d0" />
        </>
      );
    case "pc":
    case "host-local":
      return (
        <>
          <rect x="8" y="10" width="48" height="32" rx="3" fill="#1a1a1a" stroke="#d0d0d0" strokeWidth="2" />
          <rect x="12" y="14" width="40" height="24" fill="#050505" />
          <rect x="26" y="42" width="12" height="6" fill="#8a8a8a" />
          <rect x="18" y="48" width="28" height="4" rx="1" fill="#cfcfcf" />
        </>
      );
    case "router":
    case "ont":
      return (
        <>
          <ellipse cx="32" cy="22" rx="22" ry="10" fill="#2a2a2a" stroke="#d0d0d0" strokeWidth="2" />
          <path d="M10 22 v16 c0 6 10 10 22 10 s22-4 22-10 V22" fill="#1c1c1c" stroke="#d0d0d0" strokeWidth="2" />
          <ellipse cx="32" cy="38" rx="22" ry="10" fill="#2f2f2f" stroke="#d0d0d0" strokeWidth="2" />
          <path d="M22 18 l6-8 M42 18 l-6-8" stroke="#f2f2f2" strokeWidth="2" />
          <circle cx="22" cy="38" r="2" fill="#9dffbf" />
          <circle cx="32" cy="40" r="2" fill="#9dffbf" />
        </>
      );
    case "antena":
      return (
        <>
          <path d="M32 58 V22" stroke="#f2f2f2" strokeWidth="3" />
          <path d="M20 58 H44" stroke="#f2f2f2" strokeWidth="3" />
          <path d="M32 22 L18 40 H46 Z" fill="#f5b942" stroke="#8a5a10" strokeWidth="2" />
          <path d="M18 16 a18 18 0 0 1 28 0" fill="none" stroke="#d0d0d0" strokeWidth="2" />
          <path d="M22 20 a12 12 0 0 1 20 0" fill="none" stroke="#d0d0d0" strokeWidth="2" />
        </>
      );
    case "cgnat":
      return (
        <>
          <rect x="8" y="16" width="48" height="32" rx="4" fill="#1a1a1a" stroke="#d0d0d0" strokeWidth="2" />
          <path d="M16 32 H48 M32 20 V44" stroke="#d0d0d0" strokeWidth="2" />
          <circle cx="32" cy="32" r="6" fill="#050505" stroke="#3ddc84" strokeWidth="2" />
        </>
      );
    case "switch":
      return (
        <>
          <rect x="6" y="22" width="52" height="22" rx="3" fill="#1f1f1f" stroke="#d0d0d0" strokeWidth="2" />
          <path d="M14 33 h10 l-3-4 M14 33 l3 4" stroke="#f2f2f2" strokeWidth="2" fill="none" />
          <path d="M50 33 h-10 l3-4 M50 33 l-3 4" stroke="#f2f2f2" strokeWidth="2" fill="none" />
        </>
      );
    case "servidor":
      return (
        <>
          <rect x="16" y="8" width="32" height="48" rx="3" fill="#1a1a1a" stroke="#d0d0d0" strokeWidth="2" />
          <rect x="20" y="14" width="24" height="8" fill="#050505" />
          <rect x="20" y="26" width="24" height="8" fill="#050505" />
          <rect x="20" y="38" width="24" height="8" fill="#050505" />
          <circle cx="40" cy="18" r="1.6" fill="#3ddc84" />
        </>
      );
    case "dns":
      return (
        <>
          <rect x="16" y="8" width="32" height="48" rx="3" fill="#141414" stroke="#d0d0d0" strokeWidth="2" />
          <text x="32" y="38" textAnchor="middle" fontSize="12" fill="#f2f2f2" fontFamily="sans-serif">
            DNS
          </text>
        </>
      );
    case "nube":
      return (
        <path
          d="M20 42 h26 a10 10 0 0 0 1-20 14 14 0 0 0-26-4 10 10 0 0 0-1 24z"
          fill="#1a1a1a"
          stroke="#d0d0d0"
          strokeWidth="2"
        />
      );
    default:
      return (
        <>
          <rect x="12" y="16" width="40" height="32" rx="4" fill="#1a1a1a" stroke="#bdbdbd" strokeWidth="2" />
          <text x="32" y="37" textAnchor="middle" fontSize="16" fill="#f2f2f2">
            ?
          </text>
        </>
      );
  }
}

export function DeviceGlyph({ kind, size = 54 }: { kind: DeviceKind; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <GlyphShape kind={kind} />
    </svg>
  );
}
