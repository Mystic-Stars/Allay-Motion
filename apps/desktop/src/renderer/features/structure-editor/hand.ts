// 第一人称手里的方块（用户 2026-12-08“和 Minecraft 相同的体验”）。依据：游戏 26.1.2 代码（本机核对），只写规则和数值：
// - 位置：右手，观察空间里平移 (0.56, −0.52 − 0.6 × (1 − 举起高度), −0.72)；竖直视角固定 70°；
// - 跟手的滞后：每 tick xBob += (俯仰 − xBob) × 0.5、yBob 同理，画的时候绕 X 转 (俯仰 − xBob) × 0.1°、绕 Y 转 (朝向 − yBob) × 0.1°；
// - 挥手（放方块、破坏方块时）：6 tick，进度 a 时平移 (−0.4 sin(√a π), 0.2 sin(√a 2π), −0.2 sin(a π))，
//   再转 Y (45 − 20 sin(a² π))°、Z (−20 sin(√a π))°、X (−80 sin(√a π))°、Y −45°；
// - 换手里的东西：举起高度每 tick 向目标走最多 0.4（目标：东西变了是 0，否则是 1），低于 0.1 时换成新的；
//   创造模式放方块后举起高度直接变 0（再举起来）；
// - 走路的摇晃（bobView）：bob 每 tick 向 min(0.1, 水平速度)（站在地上时，否则 0）走 0.4，走过的距离每 tick 加 水平位移 × 0.6；
//   平移 (sin(wπ) × bob × 0.5, −|cos(wπ) × bob|, 0)，转 Z sin(wπ) × bob × 3°、转 X |cos(wπ − 0.2) × bob| × 5°（w 是倒着插值的走过距离）；
// - 方块模型的 display.firstperson_righthand（平移、XYZ 欧拉角、缩放），最后把方块的 [0,1]³ 移到中心。
// 矩阵都是列主序 16 个数（three.js 的 fromArray）。坐标：观察空间 +X 右、+Y 上、−Z 前。

export type Mat4 = number[];

const DEG = Math.PI / 180;

export const identity = (): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function mul(a: Mat4, b: Mat4): Mat4 {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
}
export const translate = (x: number, y: number, z: number): Mat4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
export const scale = (x: number, y: number, z: number): Mat4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
export function rotX(deg: number): Mat4 {
  const c = Math.cos(deg * DEG);
  const s = Math.sin(deg * DEG);
  return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
}
export function rotY(deg: number): Mat4 {
  const c = Math.cos(deg * DEG);
  const s = Math.sin(deg * DEG);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
}
export function rotZ(deg: number): Mat4 {
  const c = Math.cos(deg * DEG);
  const s = Math.sin(deg * DEG);
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}
const chain = (...ms: Mat4[]): Mat4 => ms.reduce((acc, m) => mul(acc, m), identity());

/** 方块模型 display 里的第一人称右手变换（平移单位已经除以 16） */
export interface ItemDisplay {
  rotation: [number, number, number];
  translation: [number, number, number];
  scale: [number, number, number];
}

/** 原版 block/block.json 的 firstperson_righthand（大多数方块继承它）：转 Y 45°，缩到 0.4 */
export const DEFAULT_BLOCK_DISPLAY: ItemDisplay = { rotation: [0, 45, 0], translation: [0, 0, 0], scale: [0.4, 0.4, 0.4] };

/** 从模型 JSON 的 display 读第一人称右手（平移 ÷ 16 并钳到 ±5，缩放钳到 ±4，和游戏读模型时一样）；没有时为 null */
export function parseDisplay(json: unknown): ItemDisplay | null {
  const d = (json as { display?: { firstperson_righthand?: unknown } } | null)?.display?.firstperson_righthand as { rotation?: unknown; translation?: unknown; scale?: unknown } | undefined;
  if (!d || typeof d !== 'object') return null;
  const v3 = (v: unknown, def: number): [number, number, number] => (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? (v as [number, number, number]) : [def, def, def]);
  const clamp = (x: number, m: number) => Math.min(m, Math.max(-m, x));
  const t = v3(d.translation, 0).map((x) => clamp(x / 16, 5)) as [number, number, number];
  const sc = v3(d.scale, 1).map((x) => clamp(x, 4)) as [number, number, number];
  return { rotation: v3(d.rotation, 0), translation: t, scale: sc };
}

// ---- 每 tick 的状态 ----

export interface HandState {
  /** 举起高度（0–1）和上一 tick 的 */
  height: number;
  heightO: number;
  /** 画出来的是哪个方块（换东西时先放下再换） */
  visible: string | null;
  swinging: boolean;
  swingTime: number;
  attack: number;
  attackO: number;
  /** 跟手的滞后（度，游戏的写法：俯仰向下为正，朝向向右为正） */
  xBob: number;
  xBobO: number;
  yBob: number;
  yBobO: number;
  /** 走路摇晃 */
  bob: number;
  bobO: number;
  walk: number;
  walkO: number;
}

export const SWING_TICKS = 6;

export function newHand(held: string | null, xRotDeg = 0, yRotDeg = 0): HandState {
  return { height: 1, heightO: 1, visible: held, swinging: false, swingTime: 0, attack: 0, attackO: 0, xBob: xRotDeg, xBobO: xRotDeg, yBob: yRotDeg, yBobO: yRotDeg, bob: 0, bobO: 0, walk: 0, walkO: 0 };
}

/** 开始挥手（已经在挥、并且没过一半时不重来） */
export function swing(h: HandState): HandState {
  if (!h.swinging || h.swingTime >= SWING_TICKS / 2 || h.swingTime < 0) return { ...h, swingTime: -1, swinging: true };
  return h;
}

/** 放了方块（创造模式）：举起高度直接变 0 */
export function itemUsed(h: HandState): HandState {
  return { ...h, height: 0 };
}

/**
 * 走一 tick。held 是手里现在的东西；xRot、yRot 是视角（度，游戏的写法）；speed 是水平速度（格 / tick），onGround 站在地上；
 * moved 是这一 tick 实际的水平位移（格）
 */
export function tickHand(h0: HandState, held: string | null, view: { xRot: number; yRot: number }, motion: { speed: number; onGround: boolean; moved: number }): HandState {
  const h: HandState = { ...h0, heightO: h0.height, attackO: h0.attack, xBobO: h0.xBob, yBobO: h0.yBob, bobO: h0.bob, walkO: h0.walk };
  // 走路摇晃
  h.bob += ((motion.onGround ? Math.min(0.1, motion.speed) : 0) - h.bob) * 0.4;
  h.walk += motion.moved * 0.6;
  // 跟手的滞后
  h.xBob += (view.xRot - h.xBob) * 0.5;
  h.yBob += (view.yRot - h.yBob) * 0.5;
  // 挥手
  if (h.swinging) {
    h.swingTime++;
    if (h.swingTime >= SWING_TICKS) {
      h.swingTime = 0;
      h.swinging = false;
    }
  } else h.swingTime = 0;
  h.attack = h.swingTime / SWING_TICKS;
  // 换东西：先放下（目标 0），低于 0.1 时换成新的，再举起来
  const target = h.visible !== held ? 0 : 1;
  h.height += Math.min(0.4, Math.max(-0.4, target - h.height));
  if (h.height < 0.1) h.visible = held;
  return h;
}

/** 插值后的挥手进度（跨过一轮时接上） */
function attackAt(h: HandState, a: number): number {
  let d = h.attack - h.attackO;
  if (d < 0) d++;
  return h.attackO + d * a;
}

/** 走路摇晃的观察空间矩阵（世界相机和手都乘它） */
export function bobMatrix(h: HandState, a: number): Mat4 {
  const w = -(h.walk + (h.walk - h.walkO) * a);
  const bob = h.bobO + (h.bob - h.bobO) * a;
  return chain(translate(Math.sin(w * Math.PI) * bob * 0.5, -Math.abs(Math.cos(w * Math.PI) * bob), 0), rotZ(Math.sin(w * Math.PI) * bob * 3), rotX(Math.abs(Math.cos(w * Math.PI - 0.2) * bob) * 5));
}

/** 手里方块的模型视图矩阵（不含走路摇晃，由调用方乘在前面）。view 是这一帧的视角（度，游戏的写法） */
export function handMatrix(h: HandState, a: number, view: { xRot: number; yRot: number }, display: ItemDisplay): Mat4 {
  const xBob = h.xBobO + (h.xBob - h.xBobO) * a;
  const yBob = h.yBobO + (h.yBob - h.yBobO) * a;
  const inv = 1 - (h.heightO + (h.height - h.heightO) * a);
  const at = attackAt(h, a);
  const sa = Math.sqrt(at);
  const swingM = chain(
    translate(-0.4 * Math.sin(sa * Math.PI), 0.2 * Math.sin(sa * Math.PI * 2), -0.2 * Math.sin(at * Math.PI)),
    rotY(45 - 20 * Math.sin(at * at * Math.PI)),
    rotZ(-20 * Math.sin(sa * Math.PI)),
    rotX(-80 * Math.sin(sa * Math.PI)),
    rotY(-45),
  );
  const [rx, ry, rz] = display.rotation;
  return chain(
    rotX((view.xRot - xBob) * 0.1),
    rotY((view.yRot - yBob) * 0.1),
    translate(0.56, -0.52 + inv * -0.6, -0.72),
    swingM,
    translate(...display.translation),
    rotX(rx),
    rotY(ry),
    rotZ(rz),
    scale(...display.scale),
    translate(-0.5, -0.5, -0.5),
  );
}

/** 方块状态 JSON 里第一个模型的 ID（variants 的第一项，或 multipart 的第一段） */
export function firstModelOf(blockstate: unknown): string | null {
  const j = blockstate as { variants?: Record<string, unknown>; multipart?: { apply?: unknown }[] } | null;
  const pick = (v: unknown): string | null => {
    const one = Array.isArray(v) ? v[0] : v;
    const m = (one as { model?: unknown } | null)?.model;
    return typeof m === 'string' ? m : null;
  };
  if (j?.variants) {
    const first = Object.values(j.variants)[0];
    return first === undefined ? null : pick(first);
  }
  if (Array.isArray(j?.multipart) && j.multipart[0]) return pick(j.multipart[0].apply);
  return null;
}

/** 沿父模型找 display.firstperson_righthand；读不到时用 block/block 的默认值 */
export async function resolveItemDisplay(blockId: string, readBlockstate: (id: string) => Promise<unknown>, readModel: (id: string) => Promise<unknown>): Promise<ItemDisplay> {
  let model = firstModelOf(await readBlockstate(blockId).catch(() => null));
  for (let depth = 0; model && depth < 16; depth++) {
    const json = await readModel(model).catch(() => null);
    const d = parseDisplay(json);
    if (d) return d;
    const parent = (json as { parent?: unknown } | null)?.parent;
    model = typeof parent === 'string' ? parent : null;
  }
  return DEFAULT_BLOCK_DISPLAY;
}
