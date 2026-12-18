// 065 浓烟：烟团的出生时刻、上升、风吹的位移，垫底的边和吹散的阈值。不依赖 ctx 的纯函数，验收测试直接导入。
// 游戏里营火的烟（CampfireSmokeParticle，凭记忆，见 docs/templates/smoke-rise.md 第 3 节）：出生时随机挑 12 张图里的一张、
// 以每刻 0.07 格往上飘、左右随机漂一点；普通营火的烟活 80–129 刻、信号烟 280–329 刻；不透明度 0.9（信号烟 0.95），
// 最后 60 刻里每刻减 0.015。这里把“活多久”换成“飘过画面要多久”，按进入阶段的长短缩放。

/**
 * 第 i 个烟团的出生时刻：u ∈ [0, 1) 均匀，按 F(b) = ((b − start) / span)² 排，越往后越密（“越来越浓”）。
 */
export function puffBirth(u: number, start: number, span: number): number {
  return start + span * Math.sqrt(Math.min(1, Math.max(0, u)));
}

/** 烟团往上飘的速度（设计单位 / 秒）：进入阶段里飘过 1.1 个画面高；信号烟快 1.5 倍 */
export function riseSpeed(height: number, inDuration: number, signal: boolean): number {
  return ((height * 1.1) / Math.max(0.1, inDuration)) * (signal ? 1.5 : 1);
}

/** 风在退出阶段里把烟吹走的距离（设计单位，正为向右）：q 是退出进度，越吹越快（q²） */
export function windShift(q: number, wind: number, width: number): number {
  const k = Math.min(1, Math.max(0, q));
  return wind * width * 1.3 * k * k;
}

/**
 * 普通营火烟团的不透明度随“年龄”a（0–1，按飘过画面的时间算）：前 45% 是 0.9，之后线性淡到 0.35
 * （游戏里最后 60 刻每刻减 0.015）。信号烟一直是 0.95。
 */
export function puffAlpha(a: number, signal: boolean): number {
  if (signal) return 0.95;
  const k = Math.min(1, Math.max(0, (a - 0.45) / 0.55));
  return 0.9 - 0.55 * k;
}

export interface BackingEdge {
  /** 进入进度 0 时的底边高度（整条起伏都在画面下面） */
  from: number;
  /** 进入进度 1 时的底边高度（整条起伏都在画面上面） */
  to: number;
}

/**
 * 垫底的上边从画面下面升到画面上面：起伏的幅度 amp、再留 margin（几个输出像素）。
 * 底边 y = from + (to − from) × p + amp × 起伏（−1–1）；p = 0 时整条都在 −H/2 之下，p = 1 时都在 H/2 之上。
 */
export function backingEdge(height: number, amp: number, margin: number): BackingEdge {
  return { from: -height / 2 - amp - margin, to: height / 2 + amp + margin };
}

/** 垫底上边在进入进度 p 时的基准高度（缓动后的 p） */
export function edgeAt(p: number, e: BackingEdge): number {
  if (p <= 0) return e.from;
  if (p >= 1) return e.to;
  return e.from + (e.to - e.from) * p;
}

/**
 * 退出时垫底被吹散的阈值：噪声值（0–1）低于阈值的格子已经散了。q = 0 时阈值 ≤ 0（一格都不散），
 * q = 1 时阈值 > 1（全散）。中间带 soft 的软边。
 */
export function dissolveThreshold(q: number, soft: number): number {
  if (q <= 0) return -soft;
  if (q >= 1) return 1 + soft + 1e-3;
  return -soft + (1 + 2 * soft) * q;
}
