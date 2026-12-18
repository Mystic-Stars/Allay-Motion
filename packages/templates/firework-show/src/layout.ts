// 096 烟花：五种形状的火星方向、火箭的升空轨迹、火星的闭式位移、闪烁、发射时刻、粒子预算。不依赖 ctx 的纯函数，
// 验收测试直接导入；着色器里是同样的式子（index.ts 的 MOTION）。形状的坐标和刻数凭记忆，见文档第 3 节。

export type Shape = 'smallBall' | 'largeBall' | 'star' | 'creeper' | 'burst';
export const SHAPES: readonly Shape[] = ['smallBall', 'largeBall', 'star', 'creeper', 'burst'];

/** 0–1 的随机数源（setup 里由 ctx.random 给） */
export type Rand = () => number;

/** 火星的阻力：每刻速度 × 0.91，换成每秒 −20 ln 0.91 */
export const SPARK_DRAG = -20 * Math.log(0.91);

/** 火星的寿命（秒）：48 + 随机 12 刻 */
export const SPARK_LIFE: readonly [number, number] = [2.4, 3.0];

/** 拖尾的残影：每颗火星在这些年龄（秒）留下一颗原地慢慢落下、淡掉的火星 */
export const TRAIL_TAUS: readonly number[] = [0.12, 0.24, 0.36];
export const TRAIL_LIFE = 0.45;

/** 星形：游戏里的半边轮廓（x ≥ 0），按边插点后左右镜像（凭记忆） */
export const STAR: readonly (readonly [number, number])[] = [[0, 1], [0.3455, 0.309], [0.9511, 0.309], [0.3795918367346939, -0.12653061224489795], [0.6122448979591837, -0.8040816326530612], [0, -0.35918367346938773]];
/** 苦力怕脸：游戏里的半边轮廓（凭记忆） */
export const CREEPER: readonly (readonly [number, number])[] = [[0, 0.2], [0.2, 0.2], [0.2, 0.6], [0.6, 0.6], [0.6, 0.2], [0.2, 0.2], [0.2, 0], [0.4, 0], [0.4, -0.6], [0.2, -0.6], [0.2, -0.4], [0, -0.4]];

/** 每种形状一发的火星数（密度为 1 时） */
export const SHAPE_COUNT: Readonly<Record<Shape, number>> = { smallBall: 98, largeBall: 300, star: 110, creeper: 130, burst: 70 };
/** 每种形状的速度（相对“大小”R 的倍数）：小球是游戏里的 0.25，其余 0.5 */
export const SHAPE_SPEED: Readonly<Record<Shape, number>> = { smallBall: 0.5, largeBall: 1, star: 1, creeper: 1, burst: 0.8 };

/** 折线（半边）按弧长均匀插 n 个点，再左右镜像成 2n 个点 */
export function outlinePoints(half: readonly (readonly [number, number])[], n: number): [number, number][] {
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < half.length; i++) {
    const l = Math.hypot(half[i]![0] - half[i - 1]![0], half[i]![1] - half[i - 1]![1]);
    seg.push(l);
    total += l;
  }
  const out: [number, number][] = [];
  const m = Math.max(1, Math.floor(n));
  for (let k = 0; k < m; k++) {
    let d = ((k + 0.5) / m) * total;
    let i = 0;
    while (i < seg.length - 1 && d > seg[i]!) d -= seg[i++]!;
    const a = half[i]!;
    const b = half[i + 1]!;
    const u = seg[i]! > 0 ? d / seg[i]! : 0;
    const x = a[0] + (b[0] - a[0]) * u;
    const y = a[1] + (b[1] - a[1]) * u;
    out.push([x, y], [-x, y]);
  }
  return out;
}

/**
 * 一发的火星方向（单位：R / 秒之前的系数，长度约 0–1）：
 * 球是球面上均匀的方向投影到画面上（所以画面里是中间稀、边上密的一团），速度略有起伏；
 * 星形、苦力怕是轮廓上的点；迸裂是往上的一把散开的火星。
 */
export function shapeDirections(shape: Shape, n: number, rand: Rand): [number, number][] {
  const count = Math.max(1, Math.floor(n));
  if (shape === 'star' || shape === 'creeper') {
    return outlinePoints(shape === 'star' ? STAR : CREEPER, Math.ceil(count / 2))
      .slice(0, count)
      .map(([x, y]) => {
        const j = 0.96 + 0.08 * rand();
        return [x * j, y * j];
      });
  }
  if (shape === 'burst') {
    return Array.from({ length: count }, () => {
      const a = Math.PI / 2 + (rand() - 0.5) * (Math.PI * 0.75);
      const v = 0.35 + 0.65 * rand();
      return [Math.cos(a) * v, Math.sin(a) * v];
    });
  }
  return Array.from({ length: count }, () => {
    const z = rand() * 2 - 1;
    const phi = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z) * (0.92 + 0.08 * rand());
    return [Math.cos(phi) * r, Math.sin(phi) * r];
  });
}

/**
 * 火星的闭式位移（舞台坐标，+y 向上）：阻力 k、重力 g（向下为正）。同 particle-burst 的 burstOffset。
 */
export function sparkOffset(s: number, vx: number, vy: number, k: number, g: number): [number, number] {
  if (k < 1e-4) return [vx * s, vy * s - 0.5 * g * s * s];
  const e = (1 - Math.exp(-k * s)) / k;
  return [vx * e, vy * e - (g * (s - e)) / k];
}

/** 火箭升空：u（0–1）时的高度比例，一开始就有速度、越飞越快（游戏里每刻速度 × 1.15） */
export function rocketRise(u: number): number {
  const x = Math.min(1, Math.max(0, u));
  return (x + x * x) / 2;
}

/** 闪烁（游戏的 twinkle）：寿命过了三分之一之后，按 (年龄 + 寿命) 刻每 3 刻一明一暗；true 表示这一刻看不见 */
export function twinkleHidden(ageSeconds: number, lifeSeconds: number): boolean {
  const age = ageSeconds * 20;
  const life = lifeSeconds * 20;
  if (age < life / 3) return false;
  return Math.floor((age + life) / 3) % 2 === 0;
}

/** 渐变色的比例：寿命过半之后从 0 升到 1（游戏里每刻往渐变色挪 20%，凭记忆，这里换成线性的） */
export function fadeMix(f: number): number {
  return Math.min(1, Math.max(0, (f - 0.5) / 0.3));
}

/** 第 k 发的发射时刻：从 first 起，span 里均匀排 shells 发 */
export function launchTimes(first: number, span: number, shells: number): number[] {
  const n = Math.max(1, Math.floor(shells));
  return Array.from({ length: n }, (_, k) => first + (span * k) / n);
}

/** 粒子太多时按比例缩：每发的火星数 × scale，使总数不超过 budget */
export function budgetScale(planned: number, budget: number): number {
  return planned <= budget ? 1 : budget / planned;
}

/** 爆炸时那一下闪光（游戏的 OverlayParticle，4 刻）：x = 年龄刻数；大小 7.1·sin(x·π/4)，不透明度 0.6 − x/8 */
export function flashAt(ageTicks: number): { size: number; alpha: number } {
  const x = Math.max(0, ageTicks);
  return { size: Math.max(0, 7.1 * Math.sin((x * Math.PI) / 4)), alpha: Math.max(0, 0.6 - x / 8) };
}
