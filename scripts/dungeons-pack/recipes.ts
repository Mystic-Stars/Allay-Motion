// 地下城自建贴图的画法。每种画法只读参数表（spec.ts 的 TextureSpec）：尺寸、描边、边框、取色、圆角和 params 里的数，
// 代码里不再写死任何颜色或尺寸。照参考重画时改表（textures.ts），画法只在“参考里的形状这里画不出”时才改。
import { Canvas, clamp01, coverage, fbm, hex, mix, sdChamferRect, sdCircle, sdDiamond, sdPolygon, sdRoundRect, smooth, withAlpha, type Color } from './raster';
import type { Recipe, TextureSpec } from './spec';

type Draw = (c: Canvas, s: TextureSpec, frame: number) => void;

const P = (s: TextureSpec, k: string, fallback = 0): number => s.params[k] ?? fallback;
const col = (v: string | undefined, fallback: string): Color => hex(v ?? fallback);

/** 框的形状：按 corner 是圆角还是切角 */
function frameShape(s: TextureSpec, cx: number, cy: number, hw: number, hh: number): (x: number, y: number) => number {
  const r = s.corner.size;
  if (s.corner.kind === 'chamfer') return (x, y) => sdChamferRect(x, y, cx, cy, hw, hh, r);
  return (x, y) => sdRoundRect(x, y, cx, cy, hw, hh, s.corner.kind === 'round' ? r : 0);
}

/** 带纹理的底：shade → base 的竖直渐变乘上低频噪声（params.noise 是幅度、noiseScale 是格子大小、seed） */
function texturedFill(s: TextureSpec, top: Color, bottom: Color, h: number) {
  const amp = P(s, 'noise', 0.14);
  const scale = P(s, 'noiseScale', 9);
  const seed = P(s, 'seed', 1);
  return (x: number, y: number): Color => {
    const b = mix(top, bottom, y / h);
    const n = amp > 0 ? (fbm(x / scale, y / scale, seed) - 0.5) * amp : 0;
    return { r: clamp01(b.r * (1 + n)), g: clamp01(b.g * (1 + n)), b: clamp01(b.b * (1 + n)), a: 1 };
  };
}

/** 面板：外描边、一圈边框（highlight → shade 的斜面）、里层描边、带纹理的底（inner → innerShade），可选四角的菱形角饰 */
const panel: Draw = (c, s) => {
  const { width: w, height: h } = c;
  const inset = P(s, 'inset');
  const outer = frameShape(s, w / 2, h / 2, w / 2 - inset, h / 2 - inset);
  const p = s.palette;
  c.fill(outer, hex(p.outline));
  c.fill((x, y) => outer(x, y) + s.outline, (_x, y) => mix(hex(p.highlight), hex(p.base), smooth(0, h, y)));
  const inner = (x: number, y: number) => outer(x, y) + s.outline + s.border;
  c.fill(inner, hex(p.outline));
  c.fill((x, y) => inner(x, y) + s.outline, texturedFill(s, col(p.inner, p.shade), col(p.innerShade, p.shade), h));
  // 里层的斜面：上沿一条亮线、下沿一条暗线（bevel 是宽度，bevelLight、bevelDark 是不透明度）
  const bevel = P(s, 'bevel', 2.5);
  if (bevel > 0)
    c.paint((x, y) => {
      const d = inner(x, y) + s.outline;
      if (d > 0 || d < -bevel) return null;
      return y < h / 2 ? { color: withAlpha(hex('#ffffff'), P(s, 'bevelLight', 0.08)), cover: 1 } : { color: withAlpha(hex(p.outline), P(s, 'bevelDark', 0.35)), cover: 1 };
    });
  const orn = P(s, 'ornament');
  if (orn > 0 && p.accent) {
    const o = P(s, 'ornamentInset');
    for (const [cx, cy] of [
      [o, o],
      [w - o, o],
      [o, h - o],
      [w - o, h - o],
    ] as const) {
      c.fill((x, y) => sdDiamond(x, y, cx, cy, orn + s.outline, orn + s.outline), hex(p.outline));
      c.fill((x, y) => sdDiamond(x, y, cx, cy, orn, orn), (_x, y) => mix(hex(p.accent!), col(p.accentShade, p.accent!), smooth(cy - orn, cy + orn, y)));
    }
  }
};

/** 圆环（生命容器的框）：外暗影、描边、highlight → base 的环，四个方向的菱形铆钉 */
const ring: Draw = (c, s) => {
  const { width: w, height: h } = c;
  const cx = w / 2;
  const cy = h / 2;
  const R = P(s, 'radius');
  const half = s.border / 2;
  const p = s.palette;
  const band = (x: number, y: number) => Math.abs(sdCircle(x, y, cx, cy, R)) - half;
  c.glow((x, y) => sdCircle(x, y, cx, cy, R + half), P(s, 'shadow', 3), hex(p.outline));
  c.fill((x, y) => band(x, y) - s.outline, hex(p.outline));
  c.fill(band, (_x, y) => mix(hex(p.highlight), hex(p.base), smooth(cy - R, cy + R, y)));
  const rivet = P(s, 'rivet');
  if (rivet > 0 && p.accent)
    for (const [rx, ry] of [
      [cx, cy - R],
      [cx, cy + R],
      [cx - R, cy],
      [cx + R, cy],
    ] as const) {
      c.fill((x, y) => sdDiamond(x, y, rx, ry, rivet + s.outline, rivet + s.outline), hex(p.outline));
      c.fill((x, y) => sdDiamond(x, y, rx, ry, rivet, rivet), (_x, y) => mix(hex(p.accent!), col(p.accentShade, p.accent!), smooth(ry - rivet, ry + rivet, y)));
    }
};

/** 实心圆盘（遮罩、圆点用）；params.ring 大于 0 时外面一圈 outline 色的环 */
const disc: Draw = (c, s) => {
  const ring = P(s, 'ring');
  if (ring > 0) c.fill((x, y) => sdCircle(x, y, c.width / 2, c.height / 2, P(s, 'radius') + ring), hex(s.palette.outline));
  c.fill((x, y) => sdCircle(x, y, c.width / 2, c.height / 2, P(s, 'radius')), hex(s.palette.base));
};

/** 暗角：四周 base 色、中间透明。inner、outer 是开始和满的半径（半边长为 1），aspectX、aspectY 拉伸椭圆，opacity 最大不透明度 */
const vignette: Draw = (c, s) =>
  c.paint((x, y) => {
    const dx = (x - c.width / 2) / (c.width / 2);
    const dy = (y - c.height / 2) / (c.height / 2);
    const r = Math.sqrt(dx * dx * P(s, 'aspectX', 1) + dy * dy * P(s, 'aspectY', 1));
    const k = smooth(P(s, 'inner', 0.5), P(s, 'outer', 1.2), r);
    return k > 0 ? { color: hex(s.palette.base), cover: k * P(s, 'opacity', 1) } : null;
  });

/** 键帽：外描边（往下偏 drop 像素当投影）、渐变的帽面、一圈细亮边 */
const keycap: Draw = (c, s) => {
  const { width: w, height: h } = c;
  const p = s.palette;
  const drop = P(s, 'drop', 1);
  const shape = (dy: number, grow: number) => (x: number, y: number) => sdRoundRect(x, y, w / 2, h / 2 + dy, w / 2 - P(s, 'inset', 1) - grow, h / 2 - P(s, 'inset', 1) - grow, Math.max(0, s.corner.size - grow));
  c.fill(shape(drop / 2, 0), hex(p.outline));
  const face = shape(-drop / 2, s.border);
  c.fill(face, (_x, y) => mix(hex(p.highlight), hex(p.base), smooth(0, h, y)));
  c.stroke(face, 1, withAlpha(col(p.accent, p.highlight), P(s, 'rimAlpha', 0.7)), -1);
};

/** 槽的框：圆角外框、边框、里面半透明的暗底 */
const gaugeFrame: Draw = (c, s) => {
  const { width: w, height: h } = c;
  const p = s.palette;
  const outer = frameShape(s, w / 2, h / 2, w / 2 - P(s, 'inset', 1), h / 2 - P(s, 'inset', 1));
  c.fill(outer, hex(p.outline));
  c.fill((x, y) => outer(x, y) + s.outline, (_x, y) => mix(hex(p.highlight), hex(p.base), smooth(0, h, y)));
  c.fill((x, y) => outer(x, y) + s.outline + s.border, hex(p.outline));
  c.fill((x, y) => outer(x, y) + 2 * s.outline + s.border, col(p.inner, p.shade));
};

/** 槽的填充：圆头的条（highlight → shade），上半一层光泽，里面一层流动纹 */
const capsuleFill: Draw = (c, s) => {
  const { width: w, height: h } = c;
  const p = s.palette;
  const pad = P(s, 'pad');
  const sd = (x: number, y: number) => sdRoundRect(x, y, w / 2, h / 2, w / 2 - pad, h / 2 - pad, h / 2 - pad);
  c.fill(sd, (_x, y) => mix(hex(p.highlight), hex(p.shade), smooth(pad, h - pad, y)));
  const gloss = P(s, 'gloss');
  if (gloss > 0) c.paint((x, y) => (sd(x, y) < -1 && y < h * 0.42 ? { color: withAlpha(hex('#ffffff'), gloss), cover: 1 - smooth(pad, h * 0.42, y) } : null));
  const streak = P(s, 'streak');
  if (streak > 0)
    c.paint((x, y) => {
      const n = fbm(x / P(s, 'streakX', 10), y / P(s, 'streakY', 5), P(s, 'seed', 1));
      return sd(x, y) < -pad / 2 ? { color: withAlpha(hex('#ffffff'), streak), cover: smooth(0.55, 0.8, n) } : null;
    });
};

/** 上尖下圆的火苗形（灵魂）：cx、cy 中心，s 大小，taper 上部收窄，stretch 上部拉长，sway 摆动 */
function flame(cx: number, cy: number, size: number, taper: number, stretch: number, sway: number): [number, number][] {
  const pts: [number, number][] = [];
  const N = 48;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const up = Math.max(0, -Math.cos(a));
    const rx = Math.sin(a) * (1 - taper * up * up);
    const ry = Math.cos(a) * (1 + stretch * up);
    pts.push([cx + (rx + sway * up * up * Math.sin(a * 2)) * size, cy + ry * size * 0.62 - size * 0.25]);
  }
  return pts;
}

/** 灵魂图标：外层（shade → base）、内芯（inner → innerShade）、外面一圈柔光 */
const soul: Draw = (c, s) => {
  const p = s.palette;
  const outer = flame(P(s, 'cx'), P(s, 'cy'), P(s, 'size'), P(s, 'taper'), P(s, 'stretch'), P(s, 'sway'));
  const inner = flame(P(s, 'cx'), P(s, 'cy') + P(s, 'coreOffset'), P(s, 'coreSize'), P(s, 'taper'), P(s, 'stretch'), P(s, 'sway'));
  if (p.glow) c.glow((x, y) => sdPolygon(x, y, outer), P(s, 'glowRadius', 10), hex(p.glow));
  c.fill((x, y) => sdPolygon(x, y, outer), (_x, y) => mix(hex(p.shade), hex(p.base), smooth(0, c.height, y)));
  c.fill((x, y) => sdPolygon(x, y, inner), (_x, y) => mix(col(p.inner, p.highlight), col(p.innerShade, p.highlight), smooth(c.height * 0.4, c.height * 0.82, y)));
};

/**
 * 填满整张的渐变条：默认竖直（highlight 在顶、shade 在底）；params.horizontal 为 1 时横向三段（左 highlight、中 base、右 shade，线性）。
 * 可选顶部一条亮边（shine 高、颜色 accent）和噪声
 */
const gradientBar: Draw = (c, s) => {
  const p = s.palette;
  const shine = P(s, 'shine');
  const noise = P(s, 'noise');
  const horiz = P(s, 'horizontal') === 1;
  c.paint((x, y) => {
    const u = x / c.width;
    let b = horiz ? (u < 0.5 ? mix(hex(p.highlight), hex(p.base), u * 2) : mix(hex(p.base), hex(p.shade), u * 2 - 1)) : mix(hex(p.highlight), hex(p.shade), smooth(0, c.height, y));
    if (noise > 0) b = mix(b, hex(p.base), (fbm(x / P(s, 'noiseScale', 6), y / P(s, 'noiseScale', 6), P(s, 'seed', 1)) - 0.5) * noise + 0.5 - y / (2 * c.height));
    if (shine > 0 && y < shine && p.accent) b = mix(hex(p.accent), b, smooth(0, shine, y));
    return { color: b, cover: 1 };
  });
};

/** 刻度：描边的细圆角条 */
const tick: Draw = (c, s) => {
  const { width: w, height: h } = c;
  const p = s.palette;
  const hw = w / 2 - P(s, 'inset', 1);
  const hh = h / 2 - P(s, 'inset', 1);
  c.fill((x, y) => sdRoundRect(x, y, w / 2, h / 2, hw, hh, s.corner.size), hex(p.outline));
  c.fill((x, y) => sdRoundRect(x, y, w / 2, h / 2, hw - s.border, hh - s.border, Math.max(0, s.corner.size - s.border / 2)), (_x, y) => mix(hex(p.highlight), hex(p.base), smooth(0, h, y)));
};

/** 柔和的光环：半径 radius 处最亮，宽 width 的高斯，加中心 coreGain × 半径 coreRadius 的高斯（颜色 base，乘颜色用） */
const halo: Draw = (c, s) =>
  c.paint((x, y) => {
    const r = Math.hypot(x - c.width / 2, y - c.height / 2);
    const R = P(s, 'radius');
    const wd = P(s, 'width');
    const cr = P(s, 'coreRadius');
    const k = Math.exp(-((r - R) * (r - R)) / (2 * wd * wd)) + P(s, 'coreGain') * Math.exp(-(r * r) / (2 * cr * cr));
    return k > 0.002 ? { color: hex(s.palette.base), cover: Math.min(1, k) } : null;
  });

/** 星形图标：points 个角、外半径 outerR、内半径 innerR，中间一颗菱形内芯（coreW、coreH），外面一圈柔光 */
const star: Draw = (c, s) => {
  const p = s.palette;
  const cx = c.width / 2;
  const cy = c.height / 2;
  const n = P(s, 'points', 4) * 2;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? P(s, 'outerR') : P(s, 'innerR');
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  if (p.glow) c.glow((x, y) => sdPolygon(x, y, pts), P(s, 'glowRadius', 8), hex(p.glow));
  c.fill((x, y) => sdPolygon(x, y, pts) - s.outline, hex(p.outline));
  c.fill((x, y) => sdPolygon(x, y, pts), (_x, y) => mix(hex(p.highlight), hex(p.base), smooth(0, c.height, y)));
  const cw = P(s, 'coreW');
  const ch = P(s, 'coreH');
  if (cw > 0 && p.inner) {
    c.fill((x, y) => sdDiamond(x, y, cx, cy, cw + s.outline * 2, ch + s.outline * 2), hex(p.outline));
    c.fill((x, y) => sdDiamond(x, y, cx, cy, cw, ch), (_x, y) => mix(hex(p.inner!), col(p.innerShade, p.inner!), smooth(cy - ch, cy + ch, y)));
  }
};


// ---------- 照参考量出来的画法（2026-12-01，参考见 batch-D0.md“照参考重画”） ----------

/** 屏幕像素 → 贴图像素的倍数（画布宽 / screenSize）；没量 screenSize 时为 1 */
const texPerScreen = (c: Canvas, s: TextureSpec): number => (s.screenSize ? c.width / s.screenSize[0] : 1);

/** 量出来的多边形（屏幕像素）的距离场，返回屏幕像素为单位的距离；k 是屏幕 → 画布的倍数 */
function polygonSd(s: TextureSpec, name: string, k: number): (x: number, y: number) => number {
  const pts = (s.points?.[name] ?? []).map(([px, py]) => [px * k, py * k] as const);
  return (x, y) => sdPolygon(x, y, pts) / k;
}

/** 按法线的竖直分量 ny（-1 朝上、0 朝两边、1 朝下）在 [朝上, 朝两边, 朝下] 三个颜色之间插值 */
function byNormal(stops: readonly string[] | undefined, ny: number, fallback: string): Color {
  if (!stops || stops.length < 3) return hex(fallback);
  return ny < 0 ? mix(hex(stops[1]!), hex(stops[0]!), -ny) : mix(hex(stops[1]!), hex(stops[2]!), ny);
}

/** 距离场在 (x, y) 处的单位梯度（朝距离增大的方向） */
function normalOf(sd: (x: number, y: number) => number, x: number, y: number): [number, number] {
  const gx = sd(x + 1, y) - sd(x - 1, y);
  const gy = sd(x, y + 1) - sd(x, y - 1);
  const l = Math.hypot(gx, gy) || 1;
  return [gx / l, gy / l];
}

/**
 * 生命值容器的框（D007，照参考逐像素量，2026-12-01 第四轮）：框是一圈有斜面的立体框，光从上面来——
 * 面朝上的地方亮、朝下的暗。由外往里：
 * - 外沿 rim 宽的亮边，颜色按外形的法线：rows.rim = [朝上, 朝两边, 朝下]；
 * - 框身：离开口 innerW 以内是“内壁”，按开口的法线（背离开口的方向）取 rows.innerFace（鼓包下面的内壁朝下 → 暗，
 *   底下的内沿朝上 → 亮）；其余是“外面”，按外形的法线取 rows.outerFace；
 * - 开口里：先是暗缝（按开口法线取 rows.gap），再往里是空心（inner），液面由模板按 health_mask 画在上面；
 * - 外形下半有 shadow 宽的一圈暗影。
 */
const heartFrame: Draw = (c, s) => {
  const k = texPerScreen(c, s);
  const cov = hardOrSoft(s, k);
  const sd = polygonSd(s, 'outer', k);
  const holeSd = s.points?.hole ? polygonSd(s, 'hole', k) : (x: number, y: number) => sd(x, y) + P(s, 'band');
  const rim = P(s, 'rim');
  const innerW = P(s, 'innerW', 0);
  const p = s.palette;
  const rows = s.rows ?? {};
  const shadow = P(s, 'shadow');
  if (shadow > 0)
    c.paint((x, y) => {
      const d = sd(x, y);
      if (d <= 0 || d > shadow + 1 / k) return null;
      return { color: hex(p.outline), cover: cov(d - shadow) * smooth(P(s, 'gradMid'), P(s, 'gradBottom'), y / k) };
    });
  c.paint((x, y) => {
    const d = sd(x, y);
    if (d > 1 / k) return null;
    const h = holeSd(x, y);
    let color: Color;
    if (d > -rim) color = byNormal(rows.rim, normalOf(sd, x, y)[1], p.accent ?? p.highlight);
    else if (h < innerW) color = byNormal(rows.innerFace, normalOf(holeSd, x, y)[1], p.base);
    else color = byNormal(rows.outerFace, normalOf(sd, x, y)[1], p.base);
    return { color, cover: cov(d) };
  });
  c.paint((x, y) => (holeSd(x, y) * k <= 1 ? { color: byNormal(rows.gap, normalOf(holeSd, x, y)[1], p.outline), cover: cov(holeSd(x, y)) } : null));
  const fill = fillSd(s, k, holeSd, sd);
  c.paint((x, y) => (fill(x, y) * k <= 1 ? { color: col(p.inner, p.outline), cover: cov(fill(x, y)) } : null));
};

/** 液面的遮罩（D007）：同一个多边形往里收 band + gap，白色（模板在着色器里按液面高度、颜色填） */
const heartMask: Draw = (c, s) => {
  const k = texPerScreen(c, s);
  const cov = hardOrSoft(s, k);
  const sd = polygonSd(s, 'outer', k);
  const fill = fillSd(s, k, s.points?.hole ? polygonSd(s, 'hole', k) : (x: number, y: number) => sd(x, y) + P(s, 'band'), sd);
  c.paint((x, y) => (fill(x, y) * k <= 1 ? { color: hex(s.palette.base), cover: cov(fill(x, y)) } : null));
};

/**
 * 液面的范围：有 points.hole 时，开口左右各收 gap、上面收 gapTop（参考里暗缝横着量处处约 3 像素，斜边上也是，不是垂直于边的 3 像素）；
 * 没有开口时按外形往里收 band + gap。k 是屏幕 → 画布的倍数，坐标是画布像素
 */
function fillSd(s: TextureSpec, k: number, hole: (x: number, y: number) => number, outer: (x: number, y: number) => number): (x: number, y: number) => number {
  const g = P(s, 'gap') * k;
  if (!s.points?.hole) return (x, y) => outer(x, y) + P(s, 'band') + P(s, 'gap');
  const gt = P(s, 'gapTop', P(s, 'gap')) * k;
  return (x, y) => Math.max(hole(x - g, y), hole(x + g, y), hole(x, y - gt));
}

/** 覆盖率：params.hard 为 1 时是硬边（像素中心在形状里就整格，参考里的一像素台阶），否则一个像素宽的抗锯齿；d 是屏幕像素的距离 */
function hardOrSoft(s: TextureSpec, k: number): (d: number) => number {
  return P(s, 'hard') === 1 ? (d) => (d < 0 ? 1 : 0) : (d) => coverage(d * k);
}

/** 逐像素设颜色（像素画的画法用；画布是美术像素大小） */
function setPx(c: Canvas, x: number, y: number, color: string | undefined): void {
  if (!color || x < 0 || y < 0 || x >= c.width || y >= c.height) return;
  const v = hex(color);
  const i = (y * c.width + x) * 4;
  c.data[i] = v.r * v.a;
  c.data[i + 1] = v.g * v.a;
  c.data[i + 2] = v.b * v.a;
  c.data[i + 3] = v.a;
}

/** 两种颜色按 t（0–1）插值，返回 #rrggbb */
function lerpHex(a: string, b: string, t: number): string {
  const c = mix(hex(a), hex(b), clamp01(t));
  const h = (v: number) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/**
 * 神器格（D008，像素画，一格一个屏幕像素；照参考逐像素量，2026-12-01 第二轮）：
 * - 外描边 1 像素：上、左、右 outline，下边是 rows.bottom 的最外一行；
 * - 上斜面 rows.top 逐行（从外往里）；
 * - 左右斜面每一列从上往下渐变：上端 rows.sideTop、下端 rows.sideBottom（从外往里各一列），
 *   在 sideFadeFrom 到 sideFadeTo（美术像素，从格子顶算）之间线性变，参考里左上最亮、往下变暗；
 * - 下斜面 rows.bottom 逐行（从外往里，含最外一行）；
 * - 斜面里一圈 innerShade；里面 inner 的暗底；
 * - 离外沿 lineInset 处一圈细线：横线 lineH 粗、颜色 lineHColor，竖线 lineV 粗、颜色 lineVColor（参考里横线暗、竖线亮）；
 * - 四角的角饰：points.fretH（横笔，每两个点一段 [x0, y]–[x1, y]）、points.fretV（竖笔，[x, y0]–[x, y1]），相对细线框的角往里画，
 *   横笔 lineH 粗、竖笔 lineV 粗，颜色同细线；图形是按量出的位置和大小自绘的，不是游戏的图案；
 *   细线从角饰外 fretSize 处开始；
 * - 空格时中间一个 plus 长、plusW 粗的加号（accentShade，外圈 rows.plus[0]）
 */
const pixelSlot: Draw = (c, s) => {
  const W = c.width;
  const H = c.height;
  const p = s.palette;
  const top = s.rows?.top ?? [];
  const sideTop = s.rows?.sideTop ?? [];
  const sideBottom = s.rows?.sideBottom ?? [];
  const bottom = s.rows?.bottom ?? [];
  const fadeFrom = P(s, 'sideFadeFrom');
  const fadeTo = P(s, 'sideFadeTo', H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dt = y;
      const db = H - 1 - y;
      const ds = Math.min(x, W - 1 - x);
      let color: string | undefined;
      if (db < bottom.length && db <= ds) color = bottom[db];
      else if (dt <= ds && dt <= top.length) color = dt === 0 ? p.outline : top[dt - 1];
      else if (ds <= sideTop.length) color = ds === 0 ? p.outline : lerpHex(sideTop[ds - 1]!, sideBottom[ds - 1] ?? sideTop[ds - 1]!, (y - fadeFrom) / Math.max(1, fadeTo - fadeFrom));
      else if (Math.min(dt - top.length, ds - sideTop.length, db - bottom.length) === 1) color = p.innerShade;
      else color = p.inner;
      setPx(c, x, y, color);
    }
  const li = P(s, 'lineInset');
  const fs = P(s, 'fretSize');
  const lh = Math.max(1, P(s, 'lineH', 1));
  const lv = Math.max(1, P(s, 'lineV', 1));
  const hc = s.rows?.lineHColor?.[0] ?? p.accent;
  const vc = s.rows?.lineVColor?.[0] ?? p.accent;
  const x0 = li;
  const y0 = li;
  const x1 = W - 1 - li;
  const y1 = H - 1 - li;
  for (let x = x0 + fs; x <= x1 - fs; x++)
    for (let k = 0; k < lh; k++) {
      setPx(c, x, y0 + k, hc);
      setPx(c, x, y1 - k, hc);
    }
  const fsv = P(s, 'fretSizeV', fs);
  for (let y = y0 + fsv; y <= y1 - fsv; y++)
    for (let k = 0; k < lv; k++) {
      setPx(c, x0 + k, y, vc);
      setPx(c, x1 - k, y, vc);
    }
  const fh = s.points?.fretH ?? [];
  const fv = s.points?.fretV ?? [];
  for (const [sx, sy, ox, oy] of [
    [1, 1, x0, y0],
    [-1, 1, x1, y0],
    [1, -1, x0, y1],
    [-1, -1, x1, y1],
  ] as const) {
    for (let i = 0; i + 1 < fh.length; i += 2) {
      const [ax, ay] = fh[i]!;
      const [bx] = fh[i + 1]!;
      for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) for (let k = 0; k < lh; k++) setPx(c, ox + sx * x, oy + sy * (ay + k), hc);
    }
    for (let i = 0; i + 1 < fv.length; i += 2) {
      const [ax, ay] = fv[i]!;
      const [, by] = fv[i + 1]!;
      for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) for (let k = 0; k < lv; k++) setPx(c, ox + sx * (ax + k), oy + sy * y, vc);
    }
  }
  const len = P(s, 'plus');
  const th = P(s, 'plusW');
  if (len > 0) {
    const a = Math.round((W - len) / 2);
    const b = Math.round((H - th) / 2);
    const bar = (bx: number, by: number, bw: number, bh: number) => {
      for (let y = by; y < by + bh; y++)
        for (let x = bx; x < bx + bw; x++) {
          const edge = x === bx || y === by || x === bx + bw - 1 || y === by + bh - 1;
          setPx(c, x, y, edge ? (s.rows?.plus?.[0] ?? p.accentShade) : p.accentShade);
        }
    };
    bar(a, b, len, th);
    bar(b, a, th, len);
  }
};

/**
 * 键位小方块（D008，像素画；照参考逐像素量，2026-12-01 第二轮）。形状是中间宽、上下各缩进 notch 列的“帽子 + 脚”：
 * - 上面 capRows 行（含最上一行描边）左右各缩进 notch 列，缩进处的竖边是 outline；
 * - 中间是全宽的身子：最外一列 outline、一列 inner、rows.side 几列侧面，中间 base 的帽面；
 * - 下面 footRows 行（含最下一行描边）同样缩进；
 * - 帽子里：rows.top 从上往下（第一行是暗边，然后是亮斜面）；帽子和身子相接的那一行（shelf）是 rows.shelf：
 *   [最外一列, 第二列, 侧面列, 帽面]；身子和脚相接的那一行同理是 rows.shelfBottom；脚里 rows.bottom 从上往下（最后一行是描边）。
 * 字母由模板写
 */
const pixelKeycap: Draw = (c, s) => {
  const W = c.width;
  const H = c.height;
  const p = s.palette;
  const n = P(s, 'notch');
  const capRows = P(s, 'capRows');
  const footRows = P(s, 'footRows');
  const top = s.rows?.top ?? [];
  const side = s.rows?.side ?? [];
  const bottom = s.rows?.bottom ?? [];
  const shelf = s.rows?.shelf ?? [];
  const shelfB = s.rows?.shelfBottom ?? [];
  const ns = side.length;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dx = Math.min(x, W - 1 - x);
      let color: string | undefined;
      if (y < capRows) {
        // 帽子：缩进 n 列
        if (dx < n) continue;
        if (y === 0 || dx === n) color = p.outline;
        else color = top[y - 1] ?? p.base;
      } else if (y === capRows || y === H - 1 - footRows) {
        const row = y === capRows ? shelf : shelfB;
        color = dx === 0 ? p.outline : dx === 1 ? row[1] : dx < 2 + ns ? row[2] : row[3];
      } else if (y > H - 1 - footRows) {
        if (dx < n) continue;
        if (dx === n) color = p.outline;
        else color = bottom[y - (H - footRows)] ?? p.outline;
      } else {
        color = dx === 0 ? p.outline : dx === 1 ? p.inner : dx < 2 + ns ? side[dx - 2] : p.base;
      }
      setPx(c, x, y, color);
    }
};

/**
 * 状态栏的底（D007，像素画，一格一个屏幕像素；照 steam-20.jpg 量）：两个量出来的多边形，按像素中心硬填。
 * 先画 points.black（outline 色，底下的黑条，两头 45° 切角），再画 points.gray（框身：第一行是 highlight 的亮线，
 * 往下按 rows.body 的几个颜色等距渐变；左右两头是量出来的台阶）
 */
const statusBar: Draw = (c, s) => {
  const p = s.palette;
  const gray = (s.points?.gray ?? []).map(([x, y]) => [x, y] as const);
  const black = (s.points?.black ?? []).map(([x, y]) => [x, y] as const);
  const body = s.rows?.body ?? [p.base];
  const y0 = P(s, 'bodyTop', 1);
  const y1 = P(s, 'bodyBottom', c.height - 1);
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++) {
      const cx = x + 0.5;
      const cy = y + 0.5;
      let color: string | undefined;
      if (black.length > 2 && sdPolygon(cx, cy, black) < 0) color = p.outline;
      if (gray.length > 2 && sdPolygon(cx, cy, gray) < 0) {
        if (y < y0) color = p.highlight;
        else {
          const t = clamp01((y - y0) / Math.max(1, y1 - y0)) * (body.length - 1);
          const i = Math.min(body.length - 2, Math.floor(t));
          color = body.length === 1 ? body[0] : lerpHex(body[i]!, body[i + 1]!, t - i);
        }
      }
      setPx(c, x, y, color);
    }
};

/**
 * 四角浓、四边淡的暗角（D007 低血量、D020 倒下；照 steam-10.jpg 的颜色分布）：两项合起来 a = 1 - (1 - 角)(1 - 边)。
 * 角：离最近的角的距离（按画面高度归一）从 cornerIn 到 cornerOut 由 1 平滑降到 0；边：离最近的边的距离从 0 到 edgeOut
 * 由 edgePeak 平滑降到 0。贴图拉伸铺满画面（size 的宽高比就是画面的）
 */
const cornerVignette: Draw = (c, s) => {
  const aspect = c.width / c.height;
  c.paint((x, y) => {
    const u = ((x + 0.5) / c.width) * aspect;
    const v = (y + 0.5) / c.height;
    const dx = Math.min(u, aspect - u);
    const dy = Math.min(v, 1 - v);
    const corner = 1 - smooth(P(s, 'cornerIn'), P(s, 'cornerOut'), Math.hypot(dx, dy));
    const edge = P(s, 'edgePeak') * (1 - smooth(0, P(s, 'edgeOut'), Math.min(dx, dy)));
    const a = 1 - (1 - corner) * (1 - edge);
    return a > 0.002 ? { color: hex(s.palette.base), cover: a } : null;
  });
};

/**
 * 灵魂图标（D009，像素画，参数化重画，不逐像素照抄）：圆角的身子（base），最上和最下一行是暗边（outline，四个角缺掉），
 * 倒数第二行的左右两列也是暗的（shade）；两只眼睛（params.eyeX 列、eyeY 行起 eyeH 行，左右对称，shade）；
 * 嘴在中间 mouthW 列：mouthY 行是上沿（shade），往下是缺口，到倒数第二行又是一行 shade。尺寸、位置、颜色都是在截图上量的
 */
const soulGlyph: Draw = (c, s) => {
  const p = s.palette;
  const W = c.width;
  const H = c.height;
  const ex = P(s, 'eyeX');
  const ey = P(s, 'eyeY');
  const eh = P(s, 'eyeH');
  const mw = P(s, 'mouthW');
  const my = P(s, 'mouthY');
  const mx = Math.round((W - mw) / 2);
  const holes = P(s, 'holes') > 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const side = x === 0 || x === W - 1;
      if (side && (y === 0 || y === H - 1)) continue;
      let color: string = p.base;
      if (y === 0 || y === H - 1) color = p.outline;
      else if (y === H - 2 && side) color = p.shade;
      if ((x === ex || x === W - 1 - ex) && y >= ey && y < ey + eh) color = p.shade;
      const mouth = x >= mx && x < mx + mw;
      if (mouth && y === my) color = p.shade;
      if (mouth && y > my && y < H - 2) color = '';
      if (mouth && y === H - 2) color = p.shade;
      // holes：眼睛和嘴是镂空的（有灵魂时的白色图标，截图里那几格露出下面的状态栏）
      const eye = (x === ex || x === W - 1 - ex) && y >= ey && y < ey + eh;
      if (holes && (eye || (mouth && (y === my || y === H - 2)))) color = '';
      if (color) setPx(c, x, y, color);
    }
};

/**
 * 附魔点图标（像素画，参数化重画，不逐像素照抄）：切角正方形上的螺旋。到外沿的距离 d（切角正方形的距离场，往里为正）
 * 加上按角度走的一圈周期（period × θ / 2π），对 period 取余，落在哪一段就取 rows.bands 里的哪个颜色（从外往里）。
 * 外形的大小、切角、周期和每段的颜色是在截图上量的（参考是 JPEG，只能参考形状和颜色）
 */
const spiralIcon: Draw = (c, s) => {
  const bands = s.rows?.bands ?? [s.palette.base];
  const period = P(s, 'period', bands.length);
  const cx = c.width / 2;
  const cy = c.height / 2;
  const hw = c.width / 2 - P(s, 'inset');
  const hh = c.height / 2 - P(s, 'inset');
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const d = -sdChamferRect(px, py, cx, cy, hw, hh, P(s, 'chamfer'));
      if (d <= 0) continue;
      const turn = (Math.atan2(py - cy, px - cx) / (2 * Math.PI) + 1 + P(s, 'phase')) % 1;
      const k = Math.floor((((d + period * turn) % period) + period) % period * (bands.length / period));
      setPx(c, x, y, d < P(s, 'core') ? bands[Math.min(bands.length - 1, k)] : s.palette.inner ?? s.palette.base);
    }
};

export const RECIPES: Readonly<Record<Recipe, Draw>> = { panel, ring, disc, vignette, keycap, gaugeFrame, capsuleFill, soul, gradientBar, tick, halo, star, heartFrame, heartMask, pixelSlot, pixelKeycap, statusBar, cornerVignette, soulGlyph, spiralIcon };

/** 像素网格：美术像素大小的画布按 grid 倍最近邻放大成贴图（grid ≤ 1 时不动） */
export function upscale(c: Canvas, grid: number): Canvas {
  const g = Math.max(1, Math.round(grid));
  if (g === 1) return c;
  const out = new Canvas(c.width * g, c.height * g);
  for (let y = 0; y < out.height; y++)
    for (let x = 0; x < out.width; x++) {
      const si = (Math.floor(y / g) * c.width + Math.floor(x / g)) * 4;
      for (let k = 0; k < 4; k++) out.data[(y * out.width + x) * 4 + k] = c.data[si + k]!;
    }
  return out;
}
