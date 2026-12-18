// 对决画面的版式和运动（纯函数，T-TPL-C085 直接测）。单位是设计单位（短边 1080，原点在中心，y 向上）。
// 依据见 docs/templates/versus-screen.md。

/** 皮肤里脸和帽子层正面的区域（皮肤像素，按 64 宽） */
export const FACE = [8, 8, 8, 8] as const;
export const HAT = [40, 8, 8, 8] as const;
/** 帽子层比脸大半个像素一圈：8 → 9 像素（游戏的外层膨胀 0.5） */
export const HAT_SCALE = 9 / 8;

/** 皮肤贴图里一块区域的 UV（0–1，v 向下）：按贴图的实际宽高换算（64 × 32 的旧皮肤、高清皮肤都对） */
export function skinUv(region: readonly number[], texW: number, texH: number): [number, number, number, number] {
  const k = texW / 64;
  const [x = 0, y = 0, w = 0, h = 0] = region;
  return [(x * k) / texW, (y * k) / texH, ((x + w) * k) / texW, ((y + h) * k) / texH];
}

export interface VersusLayout {
  /** 横屏左右对撞（row），竖屏上下对撞（column） */
  orientation: 'row' | 'column';
  /** 头像边长 */
  head: number;
  /** A、B 头像停下的中心 */
  a: [number, number];
  b: [number, number];
  /** A 从哪个方向进来（单位向量，指向画面外）；B 相反 */
  axis: [number, number];
  /** 名字在头像下面多远（中心到中心） */
  nameOffset: number;
  /** 名字的字号（一个字体像素几个设计单位）、VS 的字号 */
  nameSize: number;
  vsSize: number;
  /** 分界线的倾斜：横屏时上端在 x = +tilt、下端在 −tilt；竖屏时左端在 y = +tilt、右端在 −tilt */
  tilt: number;
}

export function versusLayout(width: number, height: number, headScale = 1): VersusLayout {
  const k = Math.min(1.4, Math.max(0.5, headScale));
  if (width >= height) {
    const head = Math.min(0.34 * height, 0.2 * width) * k;
    const x = Math.min(0.26 * width, width / 2 - head * 0.75);
    return { orientation: 'row', head, a: [-x, 0.06 * height], b: [x, 0.06 * height], axis: [-1, 0], nameOffset: head * 0.5 + 0.09 * height, nameSize: head / 36, vsSize: head / 14, tilt: 0.07 * width };
  }
  const head = Math.min(0.2 * height, 0.42 * width) * k;
  const y = Math.min(0.25 * height, height / 2 - head * 0.9);
  return { orientation: 'column', head, a: [0, y], b: [0, -y + head * 0.3], axis: [0, 1], nameOffset: head * 0.5 + 0.05 * height, nameSize: head / 36, vsSize: head / 12, tilt: 0.06 * height };
}

/**
 * 背景的两块：A 那块（横屏在左、竖屏在上）和 B 那块，各一个四边形，顶点顺序左上、左下、右下、右上（x, y）。
 * slide 是进来的进度（0 在画面外、1 到位），两块从各自那一边推进来；ext 是多铺出画面的量，推进来时不露边。
 */
export function panelQuads(width: number, height: number, l: VersusLayout, slideA: number, slideB: number): { a: number[]; b: number[] } {
  const W = width / 2;
  const H = height / 2;
  const ext = Math.max(width, height);
  // 抖动时也不露边：垂直于对撞方向多铺 5%
  const HH = H + 0.05 * ext;
  const WW = W + 0.05 * ext;
  if (l.orientation === 'row') {
    const da = -(1 - slideA) * (width + l.tilt * 2);
    const db = (1 - slideB) * (width + l.tilt * 2);
    return {
      a: [-W - ext + da, HH, -W - ext + da, -HH, -l.tilt + da, -HH, l.tilt + da, HH],
      b: [l.tilt + db, HH, -l.tilt + db, -HH, W + ext + db, -HH, W + ext + db, HH],
    };
  }
  const da = (1 - slideA) * (height + l.tilt * 2);
  const db = -(1 - slideB) * (height + l.tilt * 2);
  return {
    a: [-WW, H + ext + da, -WW, l.tilt + da, WW, -l.tilt + da, WW, H + ext + da],
    b: [-WW, l.tilt + db, -WW, -H - ext + db, WW, -H - ext + db, WW, -l.tilt + db],
  };
}

export const quadIn = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p * p);
export const cubicOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3);
export const cubicIn = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p ** 3);

/** 进入阶段里的三段（占进入阶段的比例）：背景推进来、头像冲过来（越来越快，在进入结束时撞上）、VS 砸下（撞上之后） */
export const IN_PANELS = [0, 0.45] as const;
export const IN_HEADS = [0.25, 1] as const;
export function sub(p: number, r: readonly [number, number]): number {
  if (p <= r[0]) return 0;
  if (p >= r[1]) return 1;
  return (p - r[0]) / (r[1] - r[0]);
}

/**
 * 头像沿进来的方向离停下的位置多远（设计单位，正数是还在外面）：冲过来时按 quadIn 加速；
 * 撞上（impact）之后被弹回去一点、0.3 秒里回到原位。dist 是起点离停下的位置的距离。
 */
export const RECOIL = 0.3;
export function headDistance(t: number, start: number, impact: number, dist: number, head: number): number {
  if (t < impact) {
    const p = start >= impact ? 1 : (t - start) / (impact - start);
    return dist * (1 - quadIn(Math.min(1, Math.max(0, p))));
  }
  const u = (t - impact) / RECOIL;
  if (u >= 1) return 0;
  return head * 0.12 * Math.sin(Math.PI * u) * (1 - u);
}

/** 撞上时画面抖一下：0.4 秒里衰减的正弦，返回 [dx, dy] */
export const SHAKE = 0.4;
export function shake(t: number, impact: number, amp: number): [number, number] {
  const u = t - impact;
  if (u <= 0 || u >= SHAKE) return [0, 0];
  const a = amp * Math.exp(-8 * u) * (1 - u / SHAKE);
  return [a * Math.sin(70 * u), a * Math.cos(53 * u)];
}

/** VS：撞上之后 0.08 秒从 3 倍大砸下来，0.25 秒里落到 1 倍，再轻轻回弹；之前看不见（缩放 0） */
export const VS_DELAY = 0.08;
export const VS_DROP = 0.25;
export function vsScale(t: number, impact: number): number {
  const u = t - impact - VS_DELAY;
  if (u <= 0) return 0;
  if (u < VS_DROP) return 3 - 2 * quadIn(u / VS_DROP);
  const v = (u - VS_DROP) / 0.3;
  return v >= 1 ? 1 : 1 + 0.12 * Math.sin(Math.PI * v) * (1 - v);
}

/** 撞上时白闪：0.25 秒里从 0.7 降到 0 */
export function flash(t: number, impact: number): number {
  const u = (t - impact) / 0.25;
  if (u < 0 || u >= 1) return 0;
  return 0.7 * (1 - u) * (1 - u);
}

/** 停留时头像轻轻上下浮（两个错开半个周期），振幅 a、周期 2 秒 */
export function bob(t: number, impact: number, a: number, phase: number): number {
  const u = t - impact - RECOIL;
  if (u <= 0) return 0;
  return a * Math.sin(Math.PI * u + phase) * Math.min(1, u / 0.5);
}
