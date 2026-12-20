// C103 的光晕（docs/templates/foil-drift.md 1.2）：参考片每件物品背后是一圈柔和的、物品自己颜色的光晕，
// 按棋盘底逐像素解出的不透明度从轮廓往外由约 0.85 淡到 0.1（约 100 像素），和“物品剪影做高斯模糊、乘一个增益”对得上。
// 这里在 setup 里根据已摆好姿势的模型把各个面的贴图画进一张小网格，
// 颜色和不透明度一起（预乘）做高斯模糊，生成一张贴图，垫在模型后面。纯函数部分（光栅化、模糊、剖面）供测试用。
import type { SetupContext } from '@allay/template-sdk';

type DataTexture = InstanceType<SetupContext['THREE']['DataTexture']>;
type V3 = readonly [number, number, number];

/** 一个面：四个角（模型单位，模板坐标：y 朝上、z 朝镜头）、四个角在贴图上的像素坐标、法线 */
export interface HaloFace {
  corners: readonly [V3, V3, V3, V3];
  uv: readonly (readonly [number, number])[];
  normal: V3;
}

/** 贴图像素：RGBA 0–255，宽 w、高 h；rowZeroAtBottom 为真时第 0 行是图的最下面一行（引擎的 DataTexture） */
export interface HaloPixels {
  data: Uint8Array;
  w: number;
  h: number;
  rowZeroAtBottom: boolean;
}

/** 光晕网格：预乘的 RGBA（0–1），宽 W、高 H 格，一格 cell 个参考片像素；网格中心对着模型的原点 */
export interface HaloGrid {
  rgba: Float32Array;
  W: number;
  H: number;
  cell: number;
}

/**
 * 把模型朝镜头的面画进网格（正交投影，先绕 x 轴转 pitch；按各采样点的深度判定可见面）。
 * unit：一个模型单位多少参考片像素；margin：四周留多少参考片像素（放模糊出去的部分）
 */
export function rasterFaces(faces: readonly HaloFace[], pitch: number, unit: number, px: HaloPixels, cell: number, margin: number): HaloGrid {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  const turn = (p: V3): [number, number, number] => [p[0] * unit, (p[1] * c - p[2] * s) * unit, (p[1] * s + p[2] * c) * unit];
  const shown = faces
    .map((f) => ({ f, pts: f.corners.map(turn), nz: f.normal[1] * s + f.normal[2] * c }))
    .filter((q) => q.nz > 1e-6);
  let half = 0;
  for (const q of shown) for (const p of q.pts) half = Math.max(half, Math.abs(p[0]), Math.abs(p[1]));
  const W = 2 * Math.ceil((half + margin) / cell);
  const H = W;
  const rgba = new Float32Array(W * H * 4);
  // 分开的腿筒和略微外展的护肩会在投影中交叠，面中心的次序并不能决定每个像素的前后。
  const depth = new Float32Array(W * H).fill(-Infinity);
  const texel = (u: number, v: number): [number, number, number, number] => {
    const x = Math.min(px.w - 1, Math.max(0, Math.floor(u)));
    const yImg = Math.min(px.h - 1, Math.max(0, Math.floor(v)));
    const y = px.rowZeroAtBottom ? px.h - 1 - yImg : yImg;
    const o = (y * px.w + x) * 4;
    return [(px.data[o] ?? 0) / 255, (px.data[o + 1] ?? 0) / 255, (px.data[o + 2] ?? 0) / 255, (px.data[o + 3] ?? 0) / 255];
  };
  for (const q of shown) {
    for (const [i0, i1, i2] of [
      [0, 1, 2],
      [0, 2, 3],
    ] as const) {
      const a = q.pts[i0]!;
      const b = q.pts[i1]!;
      const d = q.pts[i2]!;
      const ua = q.f.uv[i0]!;
      const ub = q.f.uv[i1]!;
      const ud = q.f.uv[i2]!;
      const det = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(det) < 1e-9) continue;
      // 网格坐标：格 (gx, gy) 的中心在 ((gx + 0.5) × cell − W × cell / 2, H × cell / 2 − (gy + 0.5) × cell)
      const gx0 = Math.max(0, Math.floor((Math.min(a[0], b[0], d[0]) + (W * cell) / 2) / cell));
      const gx1 = Math.min(W - 1, Math.ceil((Math.max(a[0], b[0], d[0]) + (W * cell) / 2) / cell));
      const gy0 = Math.max(0, Math.floor(((H * cell) / 2 - Math.max(a[1], b[1], d[1])) / cell));
      const gy1 = Math.min(H - 1, Math.ceil(((H * cell) / 2 - Math.min(a[1], b[1], d[1])) / cell));
      for (let gy = gy0; gy <= gy1; gy++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          const x = (gx + 0.5) * cell - (W * cell) / 2;
          const y = (H * cell) / 2 - (gy + 0.5) * cell;
          const l1 = ((x - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (y - a[1])) / det;
          const l2 = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / det;
          if (l1 < -1e-6 || l2 < -1e-6 || l1 + l2 > 1 + 1e-6) continue;
          const u = ua[0] + l1 * (ub[0] - ua[0]) + l2 * (ud[0] - ua[0]);
          const v = ua[1] + l1 * (ub[1] - ua[1]) + l2 * (ud[1] - ua[1]);
          const t = texel(u, v);
          if (t[3] < 0.1) continue;
          const index = gy * W + gx;
          const z = a[2] + l1 * (b[2] - a[2]) + l2 * (d[2] - a[2]);
          if (z < depth[index]!) continue;
          depth[index] = z;
          const o = index * 4;
          rgba[o] = t[0];
          rgba[o + 1] = t[1];
          rgba[o + 2] = t[2];
          rgba[o + 3] = 1;
        }
      }
    }
  }
  return { rgba, W, H, cell };
}

/** 预乘 RGBA 网格做可分离的高斯模糊（sigma 按格算），返回新的网格 */
export function blurGrid(g: HaloGrid, sigma: number): HaloGrid {
  const { W, H } = g;
  const r = Math.ceil(sigma * 3);
  const kernel: number[] = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel.push(v);
    sum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] = kernel[i]! / sum;
  const pass = (src: Float32Array, horizontal: boolean): Float32Array => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let a0 = 0;
        let a1 = 0;
        let a2 = 0;
        let a3 = 0;
        for (let i = -r; i <= r; i++) {
          const xx = horizontal ? x + i : x;
          const yy = horizontal ? y : y + i;
          if (xx < 0 || xx >= W || yy < 0 || yy >= H) continue;
          const kv = kernel[i + r]!;
          const o = (yy * W + xx) * 4;
          a0 += src[o]! * kv;
          a1 += src[o + 1]! * kv;
          a2 += src[o + 2]! * kv;
          a3 += src[o + 3]! * kv;
        }
        const o = (y * W + x) * 4;
        out[o] = a0;
        out[o + 1] = a1;
        out[o + 2] = a2;
        out[o + 3] = a3;
      }
    }
    return out;
  };
  return { ...g, rgba: pass(pass(g.rgba, true), false) };
}

/** 光晕的不透明度：模糊后的覆盖率乘增益，最多 1 */
export function haloAlpha(coverage: number, gain: number): number {
  return Math.min(1, coverage * gain);
}

/**
 * 网格 → 贴图：颜色是模糊后的颜色除以覆盖率（周围物品的颜色），不透明度是 haloAlpha；sRGB。
 * 网格第 0 行是图的最上面一行，DataTexture 第 0 行在下面，这里倒过来写
 */
export function haloTexture(ctx: SetupContext, g: HaloGrid, gain: number): DataTexture {
  const { THREE } = ctx;
  const { W, H } = g;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const o = ((H - 1 - y) * W + x) * 4;
      const a = g.rgba[i + 3]!;
      const inv = a > 1e-4 ? 1 / a : 0;
      data[o] = Math.round(Math.min(1, g.rgba[i]! * inv) * 255);
      data[o + 1] = Math.round(Math.min(1, g.rgba[i + 1]! * inv) * 255);
      data[o + 2] = Math.round(Math.min(1, g.rgba[i + 2]! * inv) * 255);
      data[o + 3] = Math.round(haloAlpha(a, gain) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** 从引擎的贴图里拿像素（DataTexture，第 0 行在下面）；拿不到时为 null，调用方不画光晕 */
export function texturePixels(tex: { image: unknown } | null): HaloPixels | null {
  // 用 in / typeof 收窄（不用类型断言）：打包去掉类型后，复制出来的 template.js 照样通过 checkJs
  const img = tex ? tex.image : null;
  if (typeof img !== 'object' || img === null || !('data' in img) || !('width' in img) || !('height' in img)) return null;
  const { data, width, height } = img;
  if (!(data instanceof Uint8Array) || typeof width !== 'number' || typeof height !== 'number' || width <= 0 || height <= 0) return null;
  return { data, w: width, h: height, rowZeroAtBottom: true };
}

// 第 48 帧的冠光、膝灯和护肩亮边。以装备中心为原点，参数依次是光心、两个方向的标准差、倾斜率、强度、颜色。
type Spot = readonly [number, number, number, number, number, number, number];
// 灯心与泛光分开，避免把额带、护膝的整行原版纹素都照成黄色。
function pair(x: number, y: number, sx: number, sy: number, slope: number, power: number, color: number): Spot[] {
  return [[-x, y, sx, sy, slope, power, color], [x, y, sx, sy, -slope, power, color]];
}

const FLARES: Record<string, readonly Spot[]> = {
  head: [
    [0, -22, 14, 12, 0, 0.88, 0xff9e42],
    [0, -19, 4.2, 4.2, 0, 2.1, 0xffff57],
    [0, 5, 24, 1.9, 0, 2.1, 0xfff442],
    [0, 13, 22, 10, 0, 0.54, 0xff2132],
    ...pair(20, -36, 3.1, 10, 0.55, 1.55, 0xffff54),
    ...pair(26, -46, 7, 13, 0.51, 0.62, 0xfffa79),
    ...pair(10, -40, 1.9, 9, 0.16, 0.94, 0xfffa77),
    ...pair(48, 9, 3.5, 3.8, -0.4, 1.9, 0xffff54),
    ...pair(55, 8, 10, 3.7, -0.6, 0.75, 0xffef68),
    ...pair(44, 21, 7.2, 14, -0.35, 0.76, 0xff1049),
    ...pair(29, 26, 1.7, 8, 0.06, 0.64, 0xbcfaff),
  ],
  legs: [
    [-3, -21, 24, 8, 0, 0.4, 0xfe063d],
    [-3, -45, 18, 1.5, 0, 0.44, 0xa9eeff],
    ...pair(8, -5, 2, 1.6, 0, 1.3, 0xffe5f4),
    [-29, 21, 9, 8, -0.18, 0.74, 0xffb623], [22, 21, 9, 8, 0.18, 0.74, 0xffbd33],
    [-29, 20, 4.3, 4.2, -0.18, 1.8, 0xffff36], [22, 20, 4.3, 4.2, 0.18, 1.8, 0xffff36],
  ],
  chest: [
    [-46, -27, 8, 16, 0.48, 0.45, 0xff1548], [46, -31, 9, 16, -0.6, 0.57, 0xff183d],
    [-5, -22, 20, 2.3, 0, 0.56, 0xdcf5ff], [-5, -3, 19, 1.8, 0, 0.63, 0xbff5ff],
    [-27, -13, 2.8, 7, 0, 1.55, 0xf5fcff], [17, -13, 3, 7, 0, 1.55, 0xf5fcff],
    [-5, 32, 21, 7, 0, 0.42, 0xff1033],
  ],
};

/** 只生成发光分布，底下的实体和轮廓保留原来的深度。 */
export function flareTexture(ctx: SetupContext, slot: string): DataTexture {
  const W = 144;
  const H = 144;
  const cell = 1.5;
  const rgba = new Float32Array(W * H * 4);
  for (const [cx, cy, sx, sy, slope, power, color] of FLARES[slot] ?? []) {
    for (let row = 0; row < H; row++) {
      const y = (row + 0.5 - H / 2) * cell - cy;
      if (Math.abs(y) > 3.5 * sy) continue;
      for (let col = 0; col < W; col++) {
        const x = (col + 0.5 - W / 2) * cell - cx - y * slope;
        const strength = power * Math.exp(-0.5 * ((x / sx) ** 2 + (y / sy) ** 2));
        const p = 4 * (row * W + col);
        rgba[p] = rgba[p]! + (strength * (color >> 16)) / 255;
        rgba[p + 1] = rgba[p + 1]! + (strength * ((color >> 8) & 255)) / 255;
        rgba[p + 2] = rgba[p + 2]! + (strength * (color & 255)) / 255;
        rgba[p + 3] = rgba[p + 3]! + strength;
      }
    }
  }
  return haloTexture(ctx, { rgba, W, H, cell }, 1);
}
