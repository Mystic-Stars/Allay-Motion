// 朝前进方向转身（docs/animation-editor.md 6.21.1）。编辑器直接导入，Worker 里嵌的是同一份原文（compile.ts）。
// 先沿整段位移走一遍，记下每一刻该朝哪边，之后按时刻查表：任何顺序取画面都一样。

/** 走够这么多格才算换了方向：原地微微晃动不转身 */
const TURN_DISTANCE = 0.05;
/** 离上一次停住的地方不到这么多格算没动 */
const STILL_DISTANCE = 0.002;
/** 一步就跨过这么多格是瞬移，不朝它转 */
const JUMP_DISTANCE = 2;
/** 表里最多这么多格，太长的动画隔远一点记一次 */
const MAX_STEPS = 20000;

/**
 * at(t) 给出水平位置 [x, z]，strength(t) 是跟随的程度（0–1），unit 是一格多长。
 * smooth：转弯摊在多少秒里；lead：提前多少秒转。角度是度，0 朝 +z，正的往 +x 转，不折回 ±180，所以转圈时不跳
 */
export function facingTable(at, strength, from, to, unit, smooth, lead) {
  const step = Math.max(1 / 60, (to - from) / MAX_STEPS);
  const n = Math.max(2, Math.ceil((to - from) / step) + 1);
  const raw = new Float64Array(n);
  let [ax, az] = at(from);
  let [px, pz] = [ax, az];
  let still = 0;
  let last = 0;
  let begun = false;
  for (let i = 1; i < n; i++) {
    const [x, z] = at(from + i * step);
    const jumped = Math.hypot(x - px, z - pz) > JUMP_DISTANCE * unit;
    px = x;
    pz = z;
    raw[i] = last;
    const moved = Math.hypot(x - ax, z - az);
    if (jumped) {
      ax = x;
      az = z;
      still = i;
    } else if (moved < STILL_DISTANCE * unit) still = i;
    else if (moved >= TURN_DISTANCE * unit) {
      let turn = Math.atan2(x - ax, z - az) * 180 / Math.PI;
      // 往近的一边转；正好掉头时总往同一边
      turn += 360 * Math.round((last - turn) / 360 - 1e-6);
      if (!begun) {
        // 还没走动之前就朝着第一步的方向
        turn -= 360 * Math.round(turn / 360);
        raw.fill(turn, 0, i);
        begun = true;
      }
      raw.fill(turn, still + 1, i + 1);
      last = turn;
      ax = x;
      az = z;
      still = i;
    }
  }
  // 停下以后保持最后的方向；转弯用升余弦窗摊开，起止都平缓
  const half = Math.round(smooth / 2 / step);
  const weights = [];
  let sum = 0;
  for (let j = -half; j <= half; j++) {
    const w = 1 + Math.cos(Math.PI * j / (half + 1));
    weights.push(w);
    sum += w;
  }
  const clamp = (i) => Math.min(n - 1, Math.max(0, i));
  const ahead = Math.round(lead / step);
  const turns = new Float64Array(n);
  // 强度不到 1 时从正前方转过去，绕过的整圈不算；是哪一圈在强度离开 1 的那一刻定下来，中途不跳
  const base = new Float64Array(n);
  let round = 0;
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let j = -half; j <= half; j++) v += raw[clamp(i + ahead + j)] * weights[j + half];
    turns[i] = v / sum;
    if (i === 0 || strength(from + i * step) > 0.9999) round = 360 * Math.round(turns[i] / 360);
    base[i] = round;
  }
  return { from, step, turns, base };
}

/** t 时刻绕竖直方向转多少度 */
export function facingAt(table, t, strength) {
  const last = table.turns.length - 1;
  const x = Math.min(last, Math.max(0, (t - table.from) / table.step));
  const i = Math.min(last - 1, Math.floor(x));
  const turn = table.turns[i] + (table.turns[i + 1] - table.turns[i]) * (x - i);
  if (strength > 0.9999) return turn;
  return (turn - table.base[i]) * Math.min(1, Math.max(0, strength));
}
