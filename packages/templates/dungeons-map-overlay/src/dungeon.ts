// D023 自建的等距关卡平面。以房间、走廊、台阶和支路组成拓扑，材质按格子边界画墙线。
import { DEFAULT_ROUTE, parseRoute, toMap, type Marker, type Point, type Route, type Size } from './route';

export const SIDE = 128;
export const TILE = { corridor: 1, floor: 2, stairs: 3, dais: 4, stone: 5 } as const;
type Cell = { i: number; j: number };

export function dungeonBasis(world: Size) {
  const dx = Math.max(Math.min(world.width, world.height) * 0.024, Math.max(world.width, world.height) / 85);
  return { dx, dy: dx / 2 };
}

export function cellAt(p: Point, world: Size) {
  const { dx, dy } = dungeonBasis(world);
  const u = (p.x - world.width / 2) / dx;
  const v = (p.y - world.height / 2) / dy;
  return { i: Math.floor((v + u) / 2 + SIDE / 2), j: Math.floor((v - u) / 2 + SIDE / 2) };
}

function variation(seed: number, a: number, b: number) {
  let n = seed ^ Math.imul(a + 179, 0x45d9f3b) ^ Math.imul(b + 63, 0x119de1f3);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}

export function dungeonTiles(world: Size, route: Route, markers: Marker[], seed: number) {
  const cells = new Uint8Array(SIDE * SIDE);
  const pixels = new Uint8Array(SIDE * SIDE * 4);
  const { dx, dy } = dungeonBasis(world);
  const path = route.nodes.length > 1 ? route.nodes : parseRoute(DEFAULT_ROUTE).map((p) => toMap(p, world));
  const centers = path.map((p) => cellAt(p, world));
  const inside = (i: number, j: number) => i > 0 && j > 0 && i < SIDE - 1 && j < SIDE - 1;
  const write = (i: number, j: number, tile: number, main = false) => {
    if (!inside(i, j)) return;
    const x = (i - j) * dx;
    const y = (i + j + 1 - SIDE) * dy;
    if (!main && (Math.abs(x) > world.width * 0.47 || Math.abs(y) > world.height * 0.47)) return;
    const index = j * SIDE + i;
    if (tile > cells[index]!) cells[index] = tile;
  };

  function corridor(a: Cell, b: Cell, main: boolean) {
    const di = b.i - a.i;
    const dj = b.j - a.j;
    const steps = Math.max(1, Math.abs(di), Math.abs(dj));
    const span = main ? 1 : 0;
    for (let n = 0; n <= steps; n++) {
      const i = Math.round(a.i + n * di / steps);
      const j = Math.round(a.j + n * dj / steps);
      const stair = main && steps > 8 && Math.abs(n - steps / 2) <= 1;
      for (let x = -span; x <= span; x++) {
        for (let y = -span; y <= span; y++) {
          if (x * y !== 0) continue;
          write(i + x, j + y, stair ? TILE.stairs : TILE.corridor, main);
        }
      }
      if (!main && n) write(i, Math.round(a.j + (n - 1) * dj / steps), TILE.corridor);
    }
  }

  function room(center: Cell, index: number) {
    const v = variation(seed, index, 14);
    const a = 2 + v % 3;
    const b = 2 + (v >>> 8) % 3;
    for (let u = -a; u <= a; u++) {
      for (let w = -b; w <= b; w++) {
        const edge = Math.abs(u) + Math.abs(w);
        if (edge === a + b && (v & 8)) continue;
        const pillar = Math.abs(u) === a - 1 && Math.abs(w) === b - 1 && a >= 3 && b >= 3;
        const tile = pillar ? TILE.stone : edge < 2 && (v & 32) ? TILE.dais : TILE.floor;
        write(center.i + u, center.j + w, tile);
      }
    }
    write(center.i, center.j, TILE.floor, true);
  }

  function branch(p: Cell, length: number, direction: number) {
    const di = [1, 0, -1, 0][direction]!;
    const dj = [0, 1, 0, -1][direction]!;
    const end = { i: p.i + di * length, j: p.j + dj * length };
    const ex = (end.i - end.j) * dx;
    const ey = (end.i + end.j + 1 - SIDE) * dy;
    if (Math.abs(ex) > world.width * 0.43 || Math.abs(ey) > world.height * 0.43) return;
    corridor(p, end, false);
    for (let u = -1; u <= 1; u++) {
      for (let v = -1; v <= 1; v++) write(end.i + u, end.j + v, TILE.floor);
    }
    write(end.i, end.j, TILE.dais);
  }

  centers.forEach((center, i) => {
    room(center, i);
    if (i) corridor(centers[i - 1]!, center, true);
    const v = variation(seed, i, 45);
    branch(center, 7 + v % 6, (v >>> 5) % 4);
    if (i % 2 === 0) branch(center, 9 + v % 4, (1 + (v >>> 5)) % 4);
  });

  // 路外的箱子和目标放进相邻小室，确保自定义标记也有地面可落。
  const landmarks = markers.map((m) => toMap(m, world));
  if (route.nodes.length === 1) landmarks.push(route.nodes[0]!);
  for (const p of landmarks) {
    const cell = cellAt(p, world);
    if (cells[cell.j * SIDE + cell.i]) continue;
    const distance = (c: Cell) => Math.hypot(c.i - cell.i, c.j - cell.j);
    const nearest = centers.reduce((best, c) => distance(c) < distance(best) ? c : best);
    corridor(nearest, cell, false);
    room(cell, centers.length + cell.i);
  }

  for (let j = 1; j < SIDE - 1; j++) {
    for (let i = 1; i < SIDE - 1; i++) {
      const index = j * SIDE + i;
      const kind = cells[index]!;
      if (!kind) continue;
      // 低四位记四边是否临空，供着色器只沿外边画墙，避免逐格描粗线。
      const edges = (cells[index - 1] ? 0 : 1) | (cells[index + 1] ? 0 : 2)
        | (cells[index - SIDE] ? 0 : 4) | (cells[index + SIDE] ? 0 : 8);
      const value = variation(seed, i, j);
      pixels.set([kind, edges, value & 255, (value >>> 8) & 255], index * 4);
    }
  }
  return pixels;
}
