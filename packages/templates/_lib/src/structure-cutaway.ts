// 结构的剖开视角（docs/structures.md 13.7）：去顶、去掉朝镜头的墙、只显示某层以下。纯函数。
// 从 structure-reveal 挪来，C101 pocket-find 也用。

export interface Cell {
  x: number;
  y: number;
  z: number;
  /** 在结构编辑器里搭的第几步（0 = 不知道） */
  step?: number;
}

export interface CutawayOptions {
  /** 去掉顶盖：最上面 depth 层不显示 */
  roof: boolean;
  /** 只显示 y < ceil(height × Y) 的层（0–1，1 是全部） */
  height: number;
  /** 去掉朝向镜头的墙：靠镜头那一侧（或两侧）的 depth 层不显示 */
  nearWalls: boolean;
  /** 剖掉的厚度（格） */
  depth: number;
}

/** 镜头的水平方位角（弧度）：0 在 +z（南），π/2 在 +x（东） */
export function nearSides(azimuth: number): { east: boolean; west: boolean; south: boolean; north: boolean } {
  const sx = Math.sin(azimuth);
  const sz = Math.cos(azimuth);
  // 镜头差不多正对一面墙时只剖那一面（分量小于 0.25 的那一侧不剖）
  return { east: sx > 0.25, west: sx < -0.25, south: sz > 0.25, north: sz < -0.25 };
}

/** 一个方块在剖开视角下要不要显示 */
export function cutawayVisible(c: Cell, size: readonly [number, number, number], opts: CutawayOptions, azimuth: number): boolean {
  const [X, Y, Z] = size;
  const d = Math.max(0, Math.round(opts.depth));
  const top = Math.min(Y, Math.ceil(Math.min(1, Math.max(0, opts.height)) * Y));
  if (c.y >= top) return false;
  if (opts.roof && c.y >= top - d && top > d) return false;
  if (opts.nearWalls) {
    const s = nearSides(azimuth);
    if (s.east && c.x >= X - d) return false;
    if (s.west && c.x < d) return false;
    if (s.south && c.z >= Z - d) return false;
    if (s.north && c.z < d) return false;
  }
  return true;
}
