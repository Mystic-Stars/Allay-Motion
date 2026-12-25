// 特效图层（docs/animation-editor.md 第 13 节）的种类和缺省值。解释器（runtime.template.js）用的就是这里的表（compile.ts 嵌进去），
// 检查器显示、格式说明也从这里取，免得几处各写一份。
export const FX_KINDS = ['explosion', 'smoke', 'sparks', 'trail', 'beam', 'debris', 'rope', 'rain', 'snow', 'lightning'] as const;
/** 绳子的样子：拴绳、钓鱼线、锁链 */
export const ROPE_STYLES = ['lead', 'line', 'chain'] as const;
export type FxKind = (typeof FX_KINDS)[number];
/** 同时在空中的粒子最多几颗 */
export const MAX_FX_PARTICLES = 2000;
/** 雨和雪在显卡上算，能多一些；溅起的水花 */
export const MAX_WEATHER_DROPS = 20_000;
export const MAX_SPLASHES = 4000;
/** 不是一颗颗粒子组成的，各有各的画法 */
export type ParticleKind = Exclude<FxKind, 'beam' | 'rope' | 'rain' | 'snow' | 'lightning'>;
export const hasParticles = (kind: FxKind): kind is ParticleKind => kind in FX_PARTS;
export const isRainfall = (kind: FxKind): kind is 'rain' | 'snow' => kind === 'rain' || kind === 'snow';
/** 光束贴图：信标的光柱 */
export const BEAM_TEXTURE = 'minecraft:entity/beacon/beacon_beam';

/** 可以不写的数值字段。长度是设计单位，时间是秒，角度是度 */
export interface FxNumbers {
  /** 爆炸、一下子碎开的碎屑：一次放出几颗；其余：同时在空中的有几颗 */
  count: number;
  /** 一颗的边长；光束的粗细；绳子是一格多大 */
  size: number;
  /** 初速度；光束的花纹每秒移动多远 */
  speed: number;
  /** 一颗存在多久 */
  life: number;
  /** 放多久；0 是一直放到图层结束 */
  emit: number;
  /** 朝图层自己的 +Y 张开多大的角（360 是四面八方） */
  spread: number;
  /** 从多大的一团里冒出来 */
  radius: number;
  /** 每秒往下加速多少，负的是往上飘 */
  gravity: number;
  /** 空气阻力：每秒速度剩下 e^−drag */
  drag: number;
  /** 光束的长度，绳子垂下来的长度；有 target 时不用 */
  reach: number;
  /** 碎屑：掉到图层下面多远就落地停住；0 是一直往下掉 */
  rest: number;
  /** 雨：同时有几处溅起水花 */
  splash: number;
  /** 雨和雪：下得最大时天有多阴（0–1）：天空发灰、太阳变弱 */
  overcast: number;
  /** 闪电：整个场景闪得多亮；隔多少秒来一道，0 是只在入点来一道 */
  flash: number;
  every: number;
}

const NO_WEATHER = { splash: 0, overcast: 0, flash: 0, every: 0 };
const NOTHING: FxNumbers = { count: 0, size: 0, speed: 0, life: 0, emit: 0, spread: 0, radius: 0, gravity: 0, drag: 0, reach: 0, rest: 0, ...NO_WEATHER };
export const FX_DEFAULTS: Readonly<Record<FxKind, FxNumbers>> = {
  explosion: { count: 70, size: 70, speed: 900, life: 1.2, emit: 0.12, spread: 360, radius: 70, gravity: -60, drag: 3.5, reach: 0, rest: 0, ...NO_WEATHER },
  smoke: { count: 40, size: 110, speed: 160, life: 3, emit: 0, spread: 24, radius: 24, gravity: -20, drag: 0.4, reach: 0, rest: 0, ...NO_WEATHER },
  sparks: { count: 60, size: 22, speed: 800, life: 0.9, emit: 0, spread: 80, radius: 6, gravity: 1500, drag: 0.6, reach: 0, rest: 0, ...NO_WEATHER },
  trail: { count: 70, size: 34, speed: 30, life: 0.7, emit: 0, spread: 360, radius: 10, gravity: 0, drag: 1, reach: 0, rest: 0, ...NO_WEATHER },
  beam: { count: 0, size: 60, speed: 240, life: 0, emit: 0, spread: 0, radius: 0, gravity: 0, drag: 0, reach: 1200, rest: 0, ...NO_WEATHER },
  // 按边长 160 的一个方块配的
  debris: { count: 60, size: 20, speed: 330, life: 0.9, emit: 0, spread: 360, radius: 72, gravity: 2200, drag: 0.6, reach: 0, rest: 80, ...NO_WEATHER },
  rope: { count: 0, size: 160, speed: 0, life: 0, emit: 0, spread: 0, radius: 0, gravity: 0, drag: 0, reach: 320, rest: 0, ...NO_WEATHER },
  rain: { ...NOTHING, count: 6000, size: 160, speed: 3200, radius: 1800, splash: 600, overcast: 0.5 },
  snow: { ...NOTHING, count: 4000, size: 160, speed: 260, radius: 1800, overcast: 0.35 },
  lightning: { ...NOTHING, size: 160, life: 0.6, reach: 3200, flash: 1 },
};
/** 每种特效用得到的数值，按检查器里的顺序 */
export const FX_FIELDS: Readonly<Record<FxKind, readonly (keyof FxNumbers)[]>> = {
  explosion: ['count', 'size', 'speed', 'life', 'emit', 'spread', 'radius', 'gravity', 'drag'],
  smoke: ['count', 'size', 'speed', 'life', 'emit', 'spread', 'radius', 'gravity', 'drag'],
  sparks: ['count', 'size', 'speed', 'life', 'emit', 'spread', 'radius', 'gravity', 'drag'],
  trail: ['count', 'size', 'speed', 'life', 'emit', 'spread', 'radius', 'gravity', 'drag'],
  beam: ['size', 'reach', 'speed'],
  debris: ['count', 'size', 'speed', 'life', 'emit', 'radius', 'gravity', 'drag', 'rest'],
  rope: ['size', 'reach'],
  rain: ['count', 'size', 'speed', 'radius', 'splash', 'overcast'],
  snow: ['count', 'size', 'speed', 'radius', 'overcast'],
  lightning: ['size', 'reach', 'radius', 'life', 'every', 'flash'],
};
/** 界面里新建、换种类时写进图层的颜色（贴图多是灰度的，颜色乘上去） */
export const FX_COLORS: Readonly<Record<FxKind, { color: string; colorTo?: string }>> = {
  explosion: { color: '#FFFFFF' },
  smoke: { color: '#FFFFFF' },
  sparks: { color: '#FFD9A0', colorTo: '#FF5A1F' },
  trail: { color: '#9FE8FF' },
  beam: { color: '#7FE0FF' },
  debris: { color: '#FFFFFF' },
  rope: { color: '#FFFFFF' },
  rain: { color: '#9FBCEB' },
  snow: { color: '#F4F8FF' },
  lightning: { color: '#C4CEFF' },
};

/**
 * 一种特效由几批粒子组成。share 是占总数的比例；frames 是贴图，by 说怎么选：age 按年龄依次换，pick 每颗随机一张；
 * size、speed、life 是对图层数值的倍数；grow 是出生和消失时的大小；fade 是最后多少比例的寿命里淡掉；
 * shade 是最暗的一颗有多亮，每颗随机取到 1 之间（爆炸同原版，一团白里才看得出层次）；lit 是受不受场景的灯影响
 */
export interface FxPart {
  share: number;
  frames: readonly string[];
  by: 'age' | 'pick';
  size: number;
  speed: number;
  life: number;
  grow: readonly [number, number];
  fade: number;
  shade: number;
  lit: boolean;
}
const names = (prefix: string, list: readonly number[]) => list.map((i) => `minecraft:particle/${prefix}${i}`);
const PUFF = names('generic_', [7, 6, 5, 4, 3, 2, 1, 0]);
/** 一个图层最多 16 张贴图（一次绘制里能取的贴图数），爆炸的 16 帧隔一帧用一张 */
export const FX_PARTS: Readonly<Record<ParticleKind, readonly FxPart[]>> = {
  explosion: [
    { share: 0.2, frames: names('explosion_', [0, 2, 4, 6, 8, 10, 12, 14]), by: 'age', size: 3.6, speed: 0.35, life: 0.4, grow: [0.8, 1.1], fade: 0, shade: 0.4, lit: false },
    { share: 0.8, frames: PUFF, by: 'age', size: 1, speed: 1, life: 1, grow: [1, 0.8], fade: 0.3, shade: 0.6, lit: true },
  ],
  smoke: [{ share: 1, frames: names('big_smoke_', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), by: 'pick', size: 1, speed: 1, life: 1, grow: [0.6, 1.5], fade: 0.6, shade: 0.8, lit: true }],
  sparks: [{ share: 1, frames: names('spark_', [7, 6, 5, 4, 3, 2, 1, 0]), by: 'age', size: 1, speed: 1, life: 1, grow: [1, 0.5], fade: 0.25, shade: 1, lit: false }],
  trail: [{ share: 1, frames: PUFF, by: 'age', size: 1, speed: 1, life: 1, grow: [1, 0.3], fade: 0.5, shade: 1, lit: false }],
  // 贴图是方块自己的粒子贴图，解释器装好以后放进来
  debris: [{ share: 1, frames: [], by: 'pick', size: 1, speed: 1, life: 1, grow: [1, 0.85], fade: 0.12, shade: 0.75, lit: true }],
};

/** 边长 size 的方块挖碎时的碎屑：数值按边长折算。chips 是还没挖碎、边敲边掉的那几颗 */
export function debrisNumbers(size: number, chips = false): Pick<FxNumbers, 'size' | 'speed' | 'radius' | 'gravity' | 'count' | 'life'> {
  const k = size / 160;
  const d = FX_DEFAULTS.debris;
  const of = (v: number) => Math.round(v * k * 100) / 100;
  return { size: Math.max(1, of(d.size * (chips ? 0.8 : 1))), speed: of(d.speed * (chips ? 0.45 : 1)), radius: of(chips ? 81 : d.radius), gravity: Math.min(20_000, of(d.gravity)), count: chips ? 6 : d.count, life: chips ? 0.6 : d.life };
}

/** 检查器显示的值：没写的是这种特效的缺省值 */
export function fxNumbers(layer: { kind: FxKind } & { [K in keyof FxNumbers]?: number | undefined }): FxNumbers {
  const d = FX_DEFAULTS[layer.kind];
  return Object.fromEntries(Object.entries(d).map(([k, v]) => [k, layer[k as keyof FxNumbers] ?? v])) as unknown as FxNumbers;
}
