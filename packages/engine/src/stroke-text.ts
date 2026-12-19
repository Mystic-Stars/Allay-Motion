// 粗描边（TextOptions.outlineWidth，docs/cover-maker.md 4）：在按输出像素栅格化好的正文外面画一圈连续、圆滑的描边。
// 做法：正文的 alpha ≥ 128 算“墨”，对它做精确的欧氏距离变换（Felzenszwalb–Huttenlocher），离墨边 width 以内的像素是描边，
// 边缘按距离做一个像素的抗锯齿；最后正文盖在描边上。圆角、连续都来自欧氏距离，不是若干份偏移的叠加。
// 只是纯函数：结果只取决于输入像素和宽度（同一份代码给预览和导出，硬性规则 2）。

/** 一张直通 alpha 的 RGBA8 画，第一行是顶部 */
export interface Rgba {
  data: Uint8Array;
  W: number;
  H: number;
}

const INF = 1e20;

/** 一维平方距离变换（下包络线），f 原地写回 */
function edt1d(f: Float64Array, n: number, v: Int32Array, z: Float64Array, d: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    while (s <= z[k]!) {
      k--;
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    const dq = q - v[k]!;
    d[q] = dq * dq + f[v[k]!]!;
  }
  for (let q = 0; q < n; q++) f[q] = d[q]!;
}

/** 每个像素到最近“墨”像素中心的欧氏距离（像素）。inside[i] 为真的是墨 */
export function distanceToInk(inside: Uint8Array, W: number, H: number): Float64Array {
  const grid = new Float64Array(W * H);
  for (let i = 0; i < W * H; i++) grid[i] = inside[i] ? 0 : INF;
  const n = Math.max(W, H);
  const f = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const d = new Float64Array(n);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = grid[y * W + x]!;
    edt1d(f, H, v, z, d);
    for (let y = 0; y < H; y++) grid[y * W + x] = f[y]!;
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = grid[y * W + x]!;
    edt1d(f, W, v, z, d);
    for (let x = 0; x < W; x++) grid[y * W + x] = Math.sqrt(f[x]!);
  }
  return grid;
}

/** 描边会伸出原画多少像素（四边各加这么多） */
export function strokeMargin(widthPx: number): number {
  return Math.ceil(Math.max(0, widthPx)) + 2;
}

/**
 * 给正文 fill 加一圈 widthPx 像素宽的描边（颜色 rgb），四边各扩 strokeMargin(widthPx) 像素。
 * widthPx ≤ 0 时只扩边，不画描边。
 */
export function strokeRgba(fill: Rgba, rgb: readonly [number, number, number], widthPx: number): Rgba {
  const m = strokeMargin(widthPx);
  const W = fill.W + 2 * m;
  const H = fill.H + 2 * m;
  const inside = new Uint8Array(W * H);
  const fa = new Uint8Array(W * H);
  for (let y = 0; y < fill.H; y++)
    for (let x = 0; x < fill.W; x++) {
      const a = fill.data[(y * fill.W + x) * 4 + 3]!;
      const k = (y + m) * W + x + m;
      fa[k] = a;
      if (a >= 128) inside[k] = 1;
    }
  const out = new Uint8Array(W * H * 4);
  const dist = widthPx > 0 ? distanceToInk(inside, W, H) : null;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const af = fa[k]! / 255;
      // 墨边约在离墨像素中心 0.5 处；描边外沿在墨边外 widthPx 处，按距离做一个像素的抗锯齿；墨上的半透明边也算描边
      const ao = dist ? Math.max(af, Math.min(1, Math.max(0, widthPx + 1 - dist[k]!))) : 0;
      const a = af + ao * (1 - af);
      if (a <= 0) continue;
      const o = k * 4;
      const sx = x - m;
      const sy = y - m;
      const inFill = sx >= 0 && sy >= 0 && sx < fill.W && sy < fill.H;
      const so = (sy * fill.W + sx) * 4;
      for (let c = 0; c < 3; c++) {
        const cf = inFill ? fill.data[so + c]! : 0;
        out[o + c] = Math.round((cf * af + rgb[c]! * ao * (1 - af)) / a);
      }
      out[o + 3] = Math.round(a * 255);
    }
  return { data: out, W, H };
}

/** 最近邻放大（位图字体的正文按输出像素栅格化，像素感不变）；f 是每个源像素对应的输出像素数 */
export function scaleNearest(src: Rgba, f: number): Rgba {
  const W = Math.max(1, Math.round(src.W * f));
  const H = Math.max(1, Math.round(src.H * f));
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = Math.min(src.H - 1, Math.floor((y + 0.5) / f));
    for (let x = 0; x < W; x++) {
      const sx = Math.min(src.W - 1, Math.floor((x + 0.5) / f));
      const s = (sy * src.W + sx) * 4;
      const o = (y * W + x) * 4;
      out[o] = src.data[s]!;
      out[o + 1] = src.data[s + 1]!;
      out[o + 2] = src.data[s + 2]!;
      out[o + 3] = src.data[s + 3]!;
    }
  }
  return { data: out, W, H };
}
