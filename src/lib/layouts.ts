import type { DeviceNode, LayoutMode, TopologyLink } from "./types";

function cloneNodes(nodes: DeviceNode[]): DeviceNode[] {
  return nodes.map((n) => ({ ...n }));
}

export function applyLayout(
  nodes: DeviceNode[],
  links: TopologyLink[],
  mode: LayoutMode,
  width = 1100,
  height = 640,
): DeviceNode[] {
  if (!nodes.length) return [];
  const next = cloneNodes(nodes);
  if (mode === "estrella") return starLayout(next, width, height);
  if (mode === "traceroute") return tracerouteLayout(next, links, width, height);
  return hierarchicalLayout(next, width, height);
}

function hierarchicalLayout(nodes: DeviceNode[], width: number, height: number): DeviceNode[] {
  const layers = new Map<number, DeviceNode[]>();
  for (const node of nodes) {
    const hop = node.hop ?? guessHop(node);
    const list = layers.get(hop) ?? [];
    list.push(node);
    layers.set(hop, list);
  }
  const hops = [...layers.keys()].sort((a, b) => a - b);
  const colW = Math.max(180, (width - 160) / Math.max(hops.length, 1));
  hops.forEach((hop, index) => {
    const list = layers.get(hop) ?? [];
    const rowH = Math.max(110, (height - 80) / Math.max(list.length, 1));
    list.forEach((node, row) => {
      node.x = 90 + index * colW;
      node.y = 70 + row * rowH + (list.length === 1 ? height / 2 - 120 : 0);
    });
  });
  return nodes;
}

function starLayout(nodes: DeviceNode[], width: number, height: number): DeviceNode[] {
  const cx = width / 2;
  const cy = height / 2;
  const local = nodes.find((n) => n.id === "local") ?? nodes[0];
  local.x = cx;
  local.y = cy;
  const others = nodes.filter((n) => n.id !== local.id);
  const radius = Math.min(width, height) * 0.34;
  others.forEach((node, i) => {
    const angle = (Math.PI * 2 * i) / Math.max(others.length, 1) - Math.PI / 2;
    node.x = cx + Math.cos(angle) * radius;
    node.y = cy + Math.sin(angle) * radius;
  });
  return nodes;
}

function tracerouteLayout(
  nodes: DeviceNode[],
  links: TopologyLink[],
  width: number,
  height: number,
): DeviceNode[] {
  const ordered = [...nodes].sort((a, b) => (a.hop ?? 99) - (b.hop ?? 99));
  const pathIds = new Set<string>();
  const local = ordered.find((n) => n.id === "local") ?? ordered[0];
  pathIds.add(local.id);
  let current = local.id;
  for (let i = 0; i < nodes.length; i += 1) {
    const nextLink = links.find((l) => l.from === current && !pathIds.has(l.to));
    if (!nextLink) break;
    pathIds.add(nextLink.to);
    current = nextLink.to;
  }
  const path = ordered.filter((n) => pathIds.has(n.id));
  const extras = ordered.filter((n) => !pathIds.has(n.id));
  const step = Math.max(140, (width - 160) / Math.max(path.length, 1));
  path.forEach((node, i) => {
    node.x = 90 + i * step;
    node.y = height / 2 - 20;
  });
  extras.forEach((node, i) => {
    node.x = 120 + (i % 5) * 160;
    node.y = height / 2 + 150 + Math.floor(i / 5) * 110;
  });
  return nodes;
}

function guessHop(node: DeviceNode): number {
  if (node.id === "local" || node.kind === "smartphone" || node.kind === "pc" || node.kind === "host-local") {
    if (node.id === "local") return 0;
  }
  if (node.kind === "router" || node.kind === "ont" || node.kind === "switch" || node.kind === "antena") return 1;
  if (node.kind === "cgnat") return 2;
  if (node.kind === "nube") return 3;
  return 4;
}

export function fitView(
  nodes: DeviceNode[],
  viewW: number,
  viewH: number,
): { x: number; y: number; scale: number } {
  if (!nodes.length) return { x: 0, y: 0, scale: 1 };
  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs) - 80;
  const maxX = Math.max(...xs) + 80;
  const minY = Math.min(...ys) - 80;
  const maxY = Math.max(...ys) + 80;
  const bw = Math.max(maxX - minX, 1);
  const bh = Math.max(maxY - minY, 1);
  const scale = Math.min(1.4, Math.max(0.35, Math.min(viewW / bw, viewH / bh)));
  const x = (viewW - bw * scale) / 2 - minX * scale;
  const y = (viewH - bh * scale) / 2 - minY * scale;
  return { x, y, scale };
}
