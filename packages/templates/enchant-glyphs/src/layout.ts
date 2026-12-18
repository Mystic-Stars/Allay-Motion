// 056 附魔：银河字母的闭式轨迹、附魔等级的罗马数字、附魔光效两层的滚动。不依赖 ctx 的纯函数，验收测试直接导入；
// 着色器里是同样的式子（index.ts 的 MOTION、ITEM）。

/**
 * 游戏的附魔台字母粒子（EnchantmentTableParticle）在年龄 f（0–1）时的偏移：从 start + d 匀速飞回 start，
 * 快到时往下沉一下：y 另减 dip · f⁴（游戏里 dip 是 1.2 格）。凭记忆。
 */
export function glyphOffset(f: number, dx: number, dy: number, dip: number): [number, number] {
  const k = 1 - f;
  const s = f * f * f * f;
  return [dx * k, dy * k - dip * s];
}

/** 附魔等级的罗马数字（游戏的语言文件写到 X）；0 返回空串，超过 10 写阿拉伯数字 */
export function roman(level: number): string {
  const n = Math.floor(level);
  if (n <= 0) return '';
  if (n > 10) return String(n);
  return ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n - 1]!;
}

/** 附魔名加等级：等级是 1 级、而且这种附魔只有 1 级时游戏不写等级（这里由 level = 0 表示） */
export function enchantLabel(name: string, level: number): string {
  const r = roman(level);
  const n = name.trim();
  if (n === '') return r;
  return r === '' ? n : `${n} ${r}`;
}

/**
 * 字母从哪里飞来：物品周围的一圈（像附魔台四周的书架），角度均匀、半径 [inner, outer]，整体略往上（书架比桌子高一格）。
 * u、v、w 是 0–1 的随机数。返回相对物品中心的偏移。
 */
export function glyphSource(u: number, v: number, w: number, inner: number, outer: number): [number, number] {
  const a = u * Math.PI * 2;
  const r = inner + (outer - inner) * v;
  return [Math.cos(a) * r, Math.sin(a) * r * 0.75 + (w - 0.2) * inner * 0.6];
}

/** 光效的强度：字母开始到达之后升起来，进入阶段的末尾闪亮一下（1.6），停留时回到 1 */
export function glintLevel(p: number, sinceIn: number): number {
  const rise = Math.min(1, Math.max(0, (p - 0.55) / 0.45));
  const flash = Math.max(0, 0.6 * (1 - sinceIn / 0.35)) * (p >= 1 ? 1 : 0);
  return rise * rise * (3 - 2 * rise) + flash;
}
