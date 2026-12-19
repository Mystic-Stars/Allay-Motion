// 024 翻页的纯函数部分（docs/templates/book-flip.md）：每一页什么时候翻、翻到多少度、纸怎么弯。
// 一页纸铺满画面，绕画面一边（书脊）转：角度 0 是平铺盖住画面，π/2 是立在书脊上（朝着镜头，整页在画外）。

/** 第 i 页（0 起，共 n 页）在一个阶段里的进度：各页错开 stagger 起步，最后一页在阶段末翻完 */
export function pageProgress(p: number, i: number, n: number, stagger = 0.45): number {
  // 两端精确：阶段开始时所有页都没动、结束时都翻完（剪辑点上纸是平的）
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  if (n <= 1) return p;
  // 每页翻的时长 d，相邻两页起步差 stagger·d：(n − 1)·stagger·d + d = 1
  const d = 1 / ((n - 1) * stagger + 1);
  return clamp01((p - i * stagger * d) / d);
}

const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x);

/** 每页首次起翻的时刻，占阶段实际时间窗的比例。进入、退出共用，只在 setup 里求一次。 */
export function pageStartFractions(n: number, ease: (x: number) => number): number[] {
  const starts: number[] = [];
  // 缓动可能回退，先顺着时间找每页进度首次变正的区间，再在区间内二分。
  const steps = 1024;
  for (let step = 1; step <= steps && starts.length < n; step++) {
    const end = step / steps;
    const p = step === steps ? 1 : ease(end);
    while (starts.length < n && pageProgress(p, starts.length, n) > 0) {
      let lo = (step - 1) / steps;
      let hi = end;
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        if (pageProgress(ease(mid), starts.length, n) > 0) hi = mid;
        else lo = mid;
      }
      starts.push(lo);
    }
  }
  return starts;
}

/** 页数的范围 */
export const MAX_PAGES = 5;
/** 纸分成几段（沿翻页方向） */
export const SEGMENTS = 40;

/**
 * 弯着的纸的截面：从书脊起沿纸走 SEGMENTS 段，角度沿弧长线性变化。
 * 整个动作只翻 90°。平铺和侧立时纸都是直的，45° 时外沿的滞后角最大。
 * lag 是外沿落后的方向：进入时角度在减小，外沿的角度大一些（+1）；退出时角度在增大（−1）。
 * 返回 SEGMENTS + 1 个点 (x, z)：x 从书脊沿纸的方向（平铺时朝画面里），z 朝镜头。弧长保持 L
 */
export function pageProfile(angle: number, curl: number, length: number, lag: 1 | -1, segments = SEGMENTS): { x: number[]; z: number[]; shade: number[] } {
  const x = [0];
  const z = [0];
  const shade: number[] = [];
  const ds = length / segments;
  // sin(2θ)/2 不超过 θ 和 π/2 − θ，弯折时每一段都朝镜头一侧。
  const bend = 0.5 * curl * Math.sin(2 * angle);
  for (let j = 0; j < segments; j++) {
    const s = (j + 0.5) / segments;
    const a = angle + lag * bend * s;
    x.push(x[j]! + Math.cos(a) * ds);
    z.push(z[j]! + Math.sin(a) * ds);
    // 朝镜头的程度（法线和视线夹角的余弦）：正对时 1，立起来时暗下去
    shade.push(Math.abs(Math.cos(a)));
  }
  shade.push(shade[segments - 1]!);
  return { x, z, shade };
}

/** 页的明暗：正对 1，侧着压到 0.6 */
export const pageShade = (facing: number): number => 0.6 + 0.4 * facing;

/**
 * 书脊在画面边上，角度大于 π/2 时整页都在书脊外侧（透视下也在画外），翻那一段是白等（第一轮评审截图里
 * 20% 那一帧还是空的）。所以只翻看得见的那一半：进入从 π/2（立着、正对书脊的那条边，看不见）放平到 0
 */
export const enterAngle = (k: number): number => (Math.PI / 2) * (1 - k);
/** 页在退出阶段的角度：从 0 立到 π/2（立在另一侧的画面边上）；退出用另一边的书脊，接着往同一个方向翻 */
export const exitAngle = (k: number): number => (Math.PI / 2) * k;
