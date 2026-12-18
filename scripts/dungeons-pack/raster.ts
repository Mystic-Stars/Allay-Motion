// 地下城内置素材的软件栅格化（docs/template-catalog-dungeons.md 3.1、P-D0）。
// 只用纯 JS 的浮点运算：同一份代码、同一个 Node 版本，输出逐字节相同（不读时间、不用 Math.random、不依赖系统库）。
// 形状用有符号距离场（SDF）表示，覆盖率按距离解析地算（一个像素宽的抗锯齿），不对着任何游戏贴图临摹。
// 画布内部是预乘 alpha 的浮点 RGBA，导出时换成直通 alpha 的 8 位（PNG 是直通 alpha）。

/** 直通 alpha 的 RGBA8，第一行是顶部 */
export interface Rgba8 {
  width: number;
  height: number;
  data: Uint8Array;
}

/** 0–1 的颜色，直通 alpha */
export interface Color {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** '#rrggbb' 或 '#rrggbbaa' → 0–1 的颜色 */
export function hex(s: string, alpha = 1): Color {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (!m) throw new Error(`bad color ${s}`);
  const v = Number.parseInt(m[1]!, 16);
  const a = m[2] ? Number.parseInt(m[2], 16) / 255 : 1;
  return { r: ((v >> 16) & 255) / 255, g: ((v >> 8) & 255) / 255, b: (v & 255) / 255, a: a * alpha };
}

export function mix(a: Color, b: Color, t: number): Color {
  const k = Math.min(1, Math.max(0, t));
  return { r: a.r + (b.r - a.r) * k, g: a.g + (b.g - a.g) * k, b: a.b + (b.b - a.b) * k, a: a.a + (b.a - a.a) * k };
}

export function withAlpha(c: Color, a: number): Color {
  return { ...c, a };
}

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** 0–1 的平滑过渡 */
export function smooth(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** 距离（像素，内部为负）→ 覆盖率：一个像素宽的线性过渡 */
export function coverage(d: number): number {
  return clamp01(0.5 - d);
}

// ---------- 距离场 ----------

/** 圆角矩形：中心 (cx, cy)、半宽高 (hw, hh)、圆角 r */
export function sdRoundRect(x: number, y: number, cx: number, cy: number, hw: number, hh: number, r: number): number {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - r;
}

/** 切角矩形（八边形）：四个角各切掉 c */
export function sdChamferRect(x: number, y: number, cx: number, cy: number, hw: number, hh: number, c: number): number {
  const px = Math.abs(x - cx);
  const py = Math.abs(y - cy);
  const box = Math.max(px - hw, py - hh);
  // 斜边：x + y = hw + hh - c
  const diag = (px + py - (hw + hh - c)) / Math.SQRT2;
  return Math.max(box, diag);
}

export function sdCircle(x: number, y: number, cx: number, cy: number, r: number): number {
  return Math.hypot(x - cx, y - cy) - r;
}

/** 菱形：中心、半宽、半高 */
export function sdDiamond(x: number, y: number, cx: number, cy: number, hw: number, hh: number): number {
  const px = Math.abs(x - cx) / hw;
  const py = Math.abs(y - cy) / hh;
  return ((px + py - 1) * Math.min(hw, hh)) / Math.SQRT2;
}

/** 多边形（顶点按顺序给出）：符号按奇偶规则 */
export function sdPolygon(x: number, y: number, pts: readonly (readonly [number, number])[]): number {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[j]!;
    const [bx, by] = pts[i]!;
    const ex = bx - ax;
    const ey = by - ay;
    const wx = x - ax;
    const wy = y - ay;
    const t = clamp01((wx * ex + wy * ey) / (ex * ex + ey * ey));
    const dx = wx - ex * t;
    const dy = wy - ey * t;
    d = Math.min(d, Math.hypot(dx, dy));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? -d : d;
}

// ---------- 噪声（整数散列，平台无关） ----------

function hash2(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 值噪声，0–1 */
export function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** 分形噪声，0–1 */
export function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * f, y * f, seed + i * 101) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// ---------- 画布 ----------

/** 预乘 alpha 的浮点画布。坐标是像素，像素中心在 (x + 0.5, y + 0.5) */
export class Canvas {
  readonly data: Float64Array;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Float64Array(width * height * 4);
  }

  /** 在每个像素中心求 shade(x, y)：返回颜色和覆盖率（0–1），按“源在上”合成 */
  paint(shade: (x: number, y: number) => { color: Color; cover: number } | null): this {
    const d = this.data;
    for (let py = 0; py < this.height; py++)
      for (let px = 0; px < this.width; px++) {
        const s = shade(px + 0.5, py + 0.5);
        if (!s) continue;
        const a = clamp01(s.color.a * s.cover);
        if (a <= 0) continue;
        const i = (py * this.width + px) * 4;
        const k = 1 - a;
        d[i] = s.color.r * a + d[i]! * k;
        d[i + 1] = s.color.g * a + d[i + 1]! * k;
        d[i + 2] = s.color.b * a + d[i + 2]! * k;
        d[i + 3] = a + d[i + 3]! * k;
      }
    return this;
  }

  /** 用距离场填一个形状，颜色可以随位置变 */
  fill(sd: (x: number, y: number) => number, color: Color | ((x: number, y: number, d: number) => Color)): this {
    return this.paint((x, y) => {
      const dist = sd(x, y);
      if (dist > 1) return null;
      return { color: typeof color === 'function' ? color(x, y, dist) : color, cover: coverage(dist) };
    });
  }

  /** 沿距离场的边描一圈：线宽 w，中心在 offset 处（正数往外） */
  stroke(sd: (x: number, y: number) => number, w: number, color: Color | ((x: number, y: number, d: number) => Color), offset = 0): this {
    return this.fill((x, y) => Math.abs(sd(x, y) - offset) - w / 2, (x, y, d) => (typeof color === 'function' ? color(x, y, d) : color));
  }

  /** 柔光：距离场外面按距离衰减的光晕（radius 像素内从 strength 降到 0） */
  glow(sd: (x: number, y: number) => number, radius: number, color: Color, strength = 1): this {
    return this.paint((x, y) => {
      const dist = sd(x, y);
      if (dist >= radius) return null;
      const t = dist <= 0 ? 1 : 1 - dist / radius;
      return { color, cover: strength * t * t };
    });
  }

  /** 按掩码（0–1）把已画的内容乘上去：用来挖洞或裁边 */
  mask(m: (x: number, y: number) => number): this {
    const d = this.data;
    for (let py = 0; py < this.height; py++)
      for (let px = 0; px < this.width; px++) {
        const k = clamp01(m(px + 0.5, py + 0.5));
        const i = (py * this.width + px) * 4;
        d[i]! *= k;
        d[i + 1]! *= k;
        d[i + 2]! *= k;
        d[i + 3]! *= k;
      }
    return this;
  }

  /** 把另一张画布画到 (ox, oy)（整数偏移，源在上） */
  draw(src: Canvas, ox: number, oy: number): this {
    for (let y = 0; y < src.height; y++)
      for (let x = 0; x < src.width; x++) {
        const tx = x + ox;
        const ty = y + oy;
        if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) continue;
        const s = (y * src.width + x) * 4;
        const a = src.data[s + 3]!;
        if (a <= 0) continue;
        const t = (ty * this.width + tx) * 4;
        const k = 1 - a;
        for (let c = 0; c < 4; c++) this.data[t + c] = src.data[s + c]! + this.data[t + c]! * k;
      }
    return this;
  }

  /** 导出直通 alpha 的 8 位（四舍五入；alpha 为 0 的像素颜色也是 0） */
  toRgba8(): Rgba8 {
    const out = new Uint8Array(this.width * this.height * 4);
    const d = this.data;
    for (let i = 0; i < out.length; i += 4) {
      const a = clamp01(d[i + 3]!);
      const a8 = Math.round(a * 255);
      if (a8 === 0) continue;
      out[i] = Math.round(clamp01(d[i]! / a) * 255);
      out[i + 1] = Math.round(clamp01(d[i + 1]! / a) * 255);
      out[i + 2] = Math.round(clamp01(d[i + 2]! / a) * 255);
      out[i + 3] = a8;
    }
    return { width: this.width, height: this.height, data: out };
  }
}

// ---------- PNG（不压缩的 deflate 块：不依赖 zlib 的版本，任何机器上逐字节相同） ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(parts: readonly Uint8Array[]): number {
  let c = 0xffffffff;
  for (const b of parts) for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function u32(v: number): Uint8Array {
  return new Uint8Array([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const t = new TextEncoder().encode(type);
  return concat([u32(data.length), t, data, u32(crc32([t, data]))]);
}

/** zlib 流，只用“不压缩”的块（最多 65535 字节一块），结尾是 Adler-32 */
export function storedZlib(raw: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
  const MAX = 65535;
  for (let o = 0; o < raw.length || o === 0; o += MAX) {
    const len = Math.min(MAX, raw.length - o);
    const last = o + len >= raw.length ? 1 : 0;
    parts.push(new Uint8Array([last, len & 255, (len >>> 8) & 255, ~len & 255, (~len >>> 8) & 255]));
    parts.push(raw.subarray(o, o + len));
    if (raw.length === 0) break;
  }
  let a = 1;
  let b = 0;
  for (let i = 0; i < raw.length; i++) {
    a = (a + raw[i]!) % 65521;
    b = (b + a) % 65521;
  }
  parts.push(u32(((b << 16) | a) >>> 0));
  return concat(parts);
}

/** RGBA8 → PNG（每行滤波 0；没有时间戳和任何可变的块） */
export function encodePng(img: Rgba8): Uint8Array {
  const stride = img.width * 4;
  const raw = new Uint8Array((stride + 1) * img.height);
  for (let y = 0; y < img.height; y++) raw.set(img.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const ihdr = concat([u32(img.width), u32(img.height), new Uint8Array([8, 6, 0, 0, 0])]);
  return concat([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', storedZlib(raw)), chunk('IEND', new Uint8Array(0))]);
}
