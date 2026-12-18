// 结构编辑器的第一人称（docs/structures.md 13.3，S5 第 6 步）：手感和游戏创造模式一样。纯函数，单元测试直接测。
// 依据：游戏 26.1.2 代码（本机核对，用户 2026-12-01 同意）。这里只用数值和规则，没有照搬代码。
// 物理按 20 TPS 的固定步长跑（tickPlayer），渲染时在上一 tick 和这一 tick 之间插值（renderView）；鼠标转视角每帧立刻生效。
// 坐标和结构一致：x 东、y 上、z 南；格子 (x, y, z) 占 [x, x+1) × [y, y+1) × [z, z+1)。结构外面是空气，y < 0 是地面。
// 速度单位是“格 / tick”。没做的（和游戏不一样）：方块的真实碰撞形状（这里非空气的方块按整格挡，草、花、火把等不挡）、
// 上台阶（0.6 格）、流体、梯子、肥料等方块的减速和摩擦（都按普通方块 0.6）。
import { parseBlockState } from '@allay/assets';
import type { Orbit, Ray } from './orbit';

export type Vec3 = [number, number, number];

/** 每秒的 tick 数 */
export const TPS = 20;
export const TICK_MS = 1000 / TPS;

/** 游戏数值（依据：游戏 26.1.2 代码） */
export const FP = {
  /** 移动速度属性（走路）0.1；疾跑时乘 1.3 */
  movementSpeed: 0.1,
  sprintMultiplier: 1.3,
  /** 地面上的加速度 = 移动速度 × 0.216 / 摩擦³；普通方块的摩擦 0.6 */
  blockFriction: 0.6,
  groundAccelFactor: 0.216,
  /** 水平阻力：摩擦 × 0.91（空中摩擦按 1，也就是 0.91） */
  airDrag: 0.91,
  /** 空中（不飞）的加速度：0.02，疾跑 0.026 */
  airAccel: 0.02,
  airAccelSprint: 0.026,
  /** 创造飞行的加速度 0.05，疾跑加倍 */
  flyingSpeed: 0.05,
  /** 飞行升降：每 tick 竖直速度加 ±飞行速度 × 3（不随疾跑加倍），竖直速度每 tick 乘 0.6 */
  flyVerticalFactor: 3,
  flyVerticalDrag: 0.6,
  /** 重力每 tick 0.08，竖直速度每 tick 乘 0.98 */
  gravity: 0.08,
  verticalDrag: 0.98,
  /** 起跳竖直速度 0.42；疾跑起跳往前加 0.2；落地后按住空格再跳要隔 10 tick */
  jumpPower: 0.42,
  sprintJumpBoost: 0.2,
  jumpDelayTicks: 10,
  /** 输入：方向键合成单位向量后乘 0.98；潜行再乘 0.3 */
  inputScale: 0.98,
  sneakScale: 0.3,
  /** 小于这些的速度清零：水平速度平方 9e-6，竖直 0.003 */
  minHorizontalSq: 9e-6,
  minVertical: 0.003,
  /** 双击空格切换飞行：第一次按下后 7 tick 内（按下的那一 tick 就开始减）再按 */
  doubleTapJumpTicks: 7,
  /** 双击前进疾跑：7 tick 的窗口（游戏选项的默认值） */
  sprintWindowTicks: 7,
  /** 碰撞箱 0.6 × 1.8，眼高 1.62；潜行 0.6 × 1.5，眼高 1.27 */
  width: 0.6,
  height: 1.8,
  eye: 1.62,
  sneakHeight: 1.5,
  sneakEye: 1.27,
  /** 相机的眼高每 tick 向目标走一半（潜行时平滑下蹲） */
  eyeLerp: 0.5,
  /** 方块交互距离：4.5，创造模式加 0.5 */
  reach: 5,
  /** 视角（竖直）默认 70°；飞行乘 1.1，疾跑乘 (1.3 + 1) / 2；每 tick 向目标走一半，限制在 0.1–1.5 倍 */
  fov: 70,
  fovFlying: 1.1,
  fovLerp: 0.5,
  /** 鼠标：灵敏度默认 0.5 → (0.5 × 0.6 + 0.2)³ × 8 = 1，每像素 × 0.15° */
  sensitivity: 0.5,
  degreesPerUnit: 0.15,
  /** 按住左键连续破坏：每次之间隔 5 tick；按住右键连续放置：每次之间隔 4 tick */
  destroyDelayTicks: 5,
  useDelayTicks: 4,
  /** 潜行不掉下方块边缘：最多往下 0.6 格算“不掉”，每次退 0.05 格 */
  maxDownStep: 0.6,
  edgeStep: 0.05,
  /** 准星：界面像素里长 9、粗 1 的十字（画在 15 × 15 的格子正中），反色；方块选框黑色、不透明度 102/255，线宽 max(2.5, 窗口宽 / 1920 × 2.5) 像素 */
  crosshairPx: 9,
  outlineAlpha: 102 / 255,
} as const;

export interface Player {
  /** 脚底中心（这一 tick） */
  pos: Vec3;
  /** 上一 tick 的位置（渲染插值用） */
  prevPos: Vec3;
  /** 速度（格 / tick） */
  vel: Vec3;
  /** 水平朝向（弧度）：0 朝北（−z），π/2 朝东（+x） */
  yaw: number;
  /** 俯仰（弧度）：正值往上看，限制在 ±90° */
  pitch: number;
  flying: boolean;
  /** 穿墙（像旁观模式：一直飞，不碰撞） */
  noclip: boolean;
  onGround: boolean;
  sprinting: boolean;
  crouching: boolean;
  horizontalCollision: boolean;
  /** 双击空格的计时（tick） */
  jumpTriggerTime: number;
  /** 双击前进疾跑的计时（tick） */
  sprintTriggerTime: number;
  noJumpDelay: number;
  /** 相机的眼高（平滑过的）和上一 tick 的 */
  eyeHeight: number;
  eyeHeightOld: number;
  /** 视角倍数（平滑过的）和上一 tick 的 */
  fovMod: number;
  fovModOld: number;
  /** 上一 tick 的按键（判断“刚按下”和“上一 tick 有没有往前”） */
  prevInput: TickInput;
}

/** 一 tick 里按着的键 */
export interface TickInput {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  /** 空格 */
  jump: boolean;
  /** Shift：飞行时下降，走路时潜行 */
  sneak: boolean;
  /** Ctrl */
  sprint: boolean;
}

export const NO_INPUT: TickInput = { forward: false, back: false, left: false, right: false, jump: false, sneak: false, sprint: false };

export interface TickOptions {
  /** 潜行时不从方块边缘掉下去（游戏一直这样；编辑器里可以关） */
  edgeSneak: boolean;
  /** 能不能飞（创造模式能，生存模式不能：双击空格不起飞，正在飞的落下来；游戏的 Abilities.mayfly） */
  mayFly?: boolean;
}

export function newPlayer(pos: Vec3, yaw = 0, pitch = 0, over: Partial<Player> = {}): Player {
  return {
    pos,
    prevPos: [...pos],
    vel: [0, 0, 0],
    yaw,
    pitch,
    flying: false,
    noclip: false,
    onGround: false,
    sprinting: false,
    crouching: false,
    horizontalCollision: false,
    jumpTriggerTime: 0,
    sprintTriggerTime: 0,
    noJumpDelay: 0,
    eyeHeight: FP.eye,
    eyeHeightOld: FP.eye,
    fovMod: 1,
    fovModOld: 1,
    prevInput: NO_INPUT,
    ...over,
  };
}

/** 视线方向（单位向量） */
export function lookDir(p: Pick<Player, 'yaw' | 'pitch'>): Vec3 {
  const c = Math.cos(p.pitch);
  return [Math.sin(p.yaw) * c, Math.sin(p.pitch), -Math.cos(p.yaw) * c];
}

/** 这一 tick 的眼睛位置（准星射线从这里出发） */
export function eyeOf(p: Pick<Player, 'pos' | 'eyeHeight'>): Vec3 {
  return [p.pos[0], p.pos[1] + p.eyeHeight, p.pos[2]];
}

export function crosshairRay(p: Player): Ray {
  return { origin: eyeOf(p), dir: lookDir(p) };
}

const MAX_PITCH = Math.PI / 2;

/** 鼠标移动转视角（像素）：右移向右转，上移抬头；每像素的角度按游戏默认灵敏度 */
export function turn(p: Player, dx: number, dy: number): Player {
  const s = FP.sensitivity * 0.6 + 0.2;
  const k = s * s * s * 8 * FP.degreesPerUnit * (Math.PI / 180);
  return { ...p, yaw: p.yaw + dx * k, pitch: Math.min(MAX_PITCH, Math.max(-MAX_PITCH, p.pitch - dy * k)) };
}

/**
 * 不挡人的方块（游戏里没有碰撞形状的：草、花、树苗、火把、铁轨、按钮、拉杆、告示牌、旗帜、压力板、红石线、藤蔓、蜘蛛网、流体……）。
 * 其余非空气的方块按整格挡（门、栅栏、台阶的真实碰撞形状没做）
 */
const PASSABLE =
  /^(?:short_grass|grass|tall_grass|fern|large_fern|dead_bush|seagrass|tall_seagrass|kelp|kelp_plant|sugar_cane|vine|cave_vines|cave_vines_plant|twisting_vines|twisting_vines_plant|weeping_vines|weeping_vines_plant|glow_lichen|sculk_vein|cobweb|fire|soul_fire|water|lava|redstone_wire|tripwire|lever|ladder|hanging_roots|spore_blossom|small_dripleaf|sunflower|lilac|rose_bush|peony|pitcher_plant|pink_petals|wildflowers|leaf_litter|bush|firefly_bush|short_dry_grass|tall_dry_grass|nether_sprouts|warped_roots|crimson_roots|poppy|dandelion|blue_orchid|allium|azure_bluet|oxeye_daisy|cornflower|lily_of_the_valley|wither_rose|torchflower|open_eyeblossom|closed_eyeblossom|structure_void|light)$|(?:_tulip|_sapling|_propagule|_mushroom|torch|rail|_button|_sign|_banner|_pressure_plate|_fungus|_coral|_coral_fan)$/;

export function blocksMovement(state: string | null): boolean {
  if (!state) return false;
  const s = parseBlockState(state);
  const name = s ? s.name.slice(s.name.indexOf(':') + 1) : state;
  return !PASSABLE.test(name);
}

/** 世界里某一格挡不挡人：y < 0 是地面；结构外面是空气 */
export type SolidAt = (x: number, y: number, z: number) => boolean;

export function solidFromGrid(size: readonly number[], stateAt: (index: number) => string | null): SolidAt {
  const [X, Y, Z] = size as [number, number, number];
  const cache = new Map<string, boolean>();
  return (x, y, z) => {
    if (y < 0) return true;
    if (x < 0 || z < 0 || x >= X || y >= Y || z >= Z) return false;
    const st = stateAt((y * Z + z) * X + x);
    if (st === null) return false;
    let b = cache.get(st);
    if (b === undefined) cache.set(st, (b = blocksMovement(st)));
    return b;
  };
}

// ---- 碰撞（轴对齐包围盒，和整格的方块） ----

interface Box {
  min: Vec3;
  max: Vec3;
}

function boxAt(pos: Vec3, height: number): Box {
  const h = FP.width / 2;
  return { min: [pos[0] - h, pos[1], pos[2] - h], max: [pos[0] + h, pos[1] + height, pos[2] + h] };
}

function boxFree(b: Box, solid: SolidAt): boolean {
  const e = 1e-7;
  for (let y = Math.floor(b.min[1] + e); y <= Math.floor(b.max[1] - e); y++)
    for (let z = Math.floor(b.min[2] + e); z <= Math.floor(b.max[2] - e); z++) for (let x = Math.floor(b.min[0] + e); x <= Math.floor(b.max[0] - e); x++) if (solid(x, y, z)) return false;
  return true;
}

/** 沿一个轴移动，碰到整格方块就停在它的面上（和游戏一样，先算出能走的最大距离） */
function clipAxis(b: Box, axis: 0 | 1 | 2, d: number, solid: SolidAt): number {
  if (d === 0) return 0;
  const e = 1e-7;
  const o1 = (axis + 1) % 3;
  const o2 = (axis + 2) % 3;
  const lo1 = Math.floor(b.min[o1]! + e);
  const hi1 = Math.floor(b.max[o1]! - e);
  const lo2 = Math.floor(b.min[o2]! + e);
  const hi2 = Math.floor(b.max[o2]! - e);
  const cell = (a: number, c1: number, c2: number) => {
    const v: Vec3 = [0, 0, 0];
    v[axis] = a;
    v[o1] = c1;
    v[o2] = c2;
    return solid(v[0], v[1], v[2]);
  };
  if (d > 0) {
    const start = Math.floor(b.max[axis]! - e) + 1;
    const end = Math.floor(b.max[axis]! + d - e);
    for (let a = start; a <= end; a++) for (let c1 = lo1; c1 <= hi1; c1++) for (let c2 = lo2; c2 <= hi2; c2++) if (cell(a, c1, c2)) return Math.max(0, a - b.max[axis]!);
    return d;
  }
  const start = Math.ceil(b.min[axis]! + e) - 1;
  const end = Math.ceil(b.min[axis]! + d + e) - 1;
  for (let a = start; a >= end; a--) for (let c1 = lo1; c1 <= hi1; c1++) for (let c2 = lo2; c2 <= hi2; c2++) if (cell(a, c1, c2)) return Math.min(0, a + 1 - b.min[axis]!);
  return d;
}

function shift(b: Box, axis: 0 | 1 | 2, d: number): Box {
  const min: Vec3 = [...b.min];
  const max: Vec3 = [...b.max];
  min[axis] += d;
  max[axis] += d;
  return { min, max };
}

/** 潜行时不从边缘掉下去：往外挪的那部分如果会让脚下悬空超过 0.6 格，每次退回 0.05 格（游戏的做法） */
function backOffFromEdge(b: Box, dx: number, dz: number, solid: SolidAt): [number, number] {
  const canFall = (ox: number, oz: number) => boxFree({ min: [b.min[0] + ox, b.min[1] - FP.maxDownStep, b.min[2] + oz], max: [b.max[0] + ox, b.min[1], b.max[2] + oz] }, solid);
  const step = FP.edgeStep;
  const back = (v: number) => (Math.abs(v) <= step ? 0 : v - Math.sign(v) * step);
  while (dx !== 0 && canFall(dx, 0)) dx = back(dx);
  while (dz !== 0 && canFall(0, dz)) dz = back(dz);
  while (dx !== 0 && dz !== 0 && canFall(dx, dz)) {
    dx = back(dx);
    dz = back(dz);
  }
  return [dx, dz];
}

/** 按速度移动一 tick：竖直先走，水平按位移大的轴先走；返回新位置和碰撞情况 */
function move(p: Player, d: Vec3, solid: SolidAt, opts: TickOptions): { pos: Vec3; hitX: boolean; hitY: boolean; hitZ: boolean } {
  if (p.noclip) return { pos: [p.pos[0] + d[0], p.pos[1] + d[1], p.pos[2] + d[2]], hitX: false, hitY: false, hitZ: false };
  const dy = d[1];
  let dx = d[0];
  let dz = d[2];
  const height = p.crouching ? FP.sneakHeight : FP.height;
  let b = boxAt(p.pos, height);
  if (opts.edgeSneak && p.crouching && !p.flying && dy <= 0 && (p.onGround || !boxFree({ min: [b.min[0], b.min[1] - FP.maxDownStep, b.min[2]], max: [b.max[0], b.min[1], b.max[2]] }, solid))) {
    [dx, dz] = backOffFromEdge(b, dx, dz, solid);
  }
  const want: Vec3 = [dx, dy, dz];
  const got: Vec3 = [0, 0, 0];
  const order: (0 | 1 | 2)[] = Math.abs(dx) < Math.abs(dz) ? [1, 2, 0] : [1, 0, 2];
  for (const axis of order) {
    const a = clipAxis(b, axis, want[axis], solid);
    got[axis] = a;
    b = shift(b, axis, a);
  }
  const hit = (i: number) => Math.abs(got[i]! - want[i]!) > 1e-9;
  return { pos: [b.min[0] + FP.width / 2, b.min[1], b.min[2] + FP.width / 2], hitX: hit(0), hitY: hit(1), hitZ: hit(2) };
}

/** 输入合成（单位向量 → 乘 0.98 → 潜行乘 0.3 → 斜着走时补到单位正方形，最多 1） */
function moveInput(input: TickInput, crouching: boolean): [number, number] {
  const fwd = (input.forward === input.back ? 0 : input.forward ? 1 : 0) - (input.forward === input.back ? 0 : input.back ? 1 : 0);
  const left = (input.left === input.right ? 0 : input.left ? 1 : 0) - (input.left === input.right ? 0 : input.right ? 1 : 0);
  const len = Math.hypot(left, fwd);
  if (len === 0) return [0, 0];
  let x = (left / len) * FP.inputScale;
  let z = (fwd / len) * FP.inputScale;
  if (crouching) {
    x *= FP.sneakScale;
    z *= FP.sneakScale;
  }
  const l = Math.hypot(x, z);
  const ax = Math.abs(x / l);
  const az = Math.abs(z / l);
  const tan = az > ax ? ax / az : az / ax;
  const m = Math.min(l * Math.sqrt(1 + tan * tan), 1);
  return [(x / l) * m, (z / l) * m];
}

/**
 * 走一 tick（照游戏的顺序）：疾跑判定 → 双击空格切换飞行 → 飞行升降 → 清零很小的速度 → 输入 → 起跳 →
 * 加速度、移动和碰撞、重力、阻力 → 落地停飞 → 相机眼高和视角倍数的平滑
 */
export function tickPlayer(p0: Player, input: TickInput, solid: SolidAt, opts: TickOptions = { edgeSneak: true }): Player {
  const p: Player = { ...p0, prevPos: [...p0.pos], vel: [...p0.vel], eyeHeightOld: p0.eyeHeight, fovModOld: p0.fovMod };
  const prev = p0.prevInput;
  const flyingNow = p.flying || p.noclip;
  if (p.sprintTriggerTime > 0) p.sprintTriggerTime--;
  p.crouching = !flyingNow && input.sneak;
  const forwardImpulse = input.forward && !input.back;
  const hadForward = prev.forward && !prev.back;
  if (prev.sneak || input.back) p.sprintTriggerTime = 0;
  // 疾跑：往前时，双击前进（7 tick 内）或按着 Ctrl；不往前或撞墙就停
  if (!p.sprinting && forwardImpulse && !p.crouching) {
    if (!hadForward) {
      if (p.sprintTriggerTime > 0) p.sprinting = true;
      else p.sprintTriggerTime = FP.sprintWindowTicks;
    }
    if (input.sprint) p.sprinting = true;
  }
  if (p.sprinting && (!forwardImpulse || p.horizontalCollision)) p.sprinting = false;
  if (opts.mayFly === false && !p.noclip) p.flying = false;
  // 双击空格切换飞行（穿墙时一直飞）
  if (opts.mayFly !== false && !p.noclip && !prev.jump && input.jump) {
    if (p.jumpTriggerTime === 0) p.jumpTriggerTime = FP.doubleTapJumpTicks;
    else {
      p.flying = !p.flying;
      if (p.flying && p.onGround) p.vel[1] = Math.max(FP.jumpPower, p.vel[1]);
      p.jumpTriggerTime = 0;
    }
  }
  const flying = p.flying || p.noclip;
  if (flying) {
    const ya = (input.jump ? 1 : 0) - (input.sneak ? 1 : 0);
    if (ya !== 0) p.vel[1] += ya * FP.flyingSpeed * FP.flyVerticalFactor;
  }
  if (p.jumpTriggerTime > 0) p.jumpTriggerTime--;
  if (p.noJumpDelay > 0) p.noJumpDelay--;
  // 很小的速度清零
  if (p.vel[0] * p.vel[0] + p.vel[2] * p.vel[2] < FP.minHorizontalSq) {
    p.vel[0] = 0;
    p.vel[2] = 0;
  }
  if (Math.abs(p.vel[1]) < FP.minVertical) p.vel[1] = 0;
  const [inLeft, inFwd] = moveInput(input, p.crouching);
  // 起跳（走路、站在地上、按着空格）
  if (input.jump && !flying) {
    if (p.onGround && p.noJumpDelay === 0) {
      p.vel[1] = Math.max(FP.jumpPower, p.vel[1]);
      if (p.sprinting) {
        p.vel[0] += Math.sin(p.yaw) * FP.sprintJumpBoost;
        p.vel[2] += -Math.cos(p.yaw) * FP.sprintJumpBoost;
      }
      p.noJumpDelay = FP.jumpDelayTicks;
    }
  } else p.noJumpDelay = 0;
  // 加速度
  const speedAttr = FP.movementSpeed * (p.sprinting ? FP.sprintMultiplier : 1);
  const bf = p.onGround && !flying ? FP.blockFriction : 1;
  const accel = flying ? FP.flyingSpeed * (p.sprinting ? 2 : 1) : p.onGround ? speedAttr * (FP.groundAccelFactor / (bf * bf * bf)) : p.sprinting ? FP.airAccelSprint : FP.airAccel;
  const ilen = Math.hypot(inLeft, inFwd);
  if (ilen > 1e-7) {
    const k = (ilen > 1 ? 1 / ilen : 1) * accel;
    const f = inFwd * k;
    const l = inLeft * k;
    // 前：(sin yaw, −cos yaw)；左：(−cos yaw, −sin yaw)
    p.vel[0] += f * Math.sin(p.yaw) - l * Math.cos(p.yaw);
    p.vel[2] += -f * Math.cos(p.yaw) - l * Math.sin(p.yaw);
  }
  const vyBefore = p.vel[1];
  const m = move(p, p.vel, solid, opts);
  p.pos = m.pos;
  if (m.hitX) p.vel[0] = 0;
  if (m.hitZ) p.vel[2] = 0;
  p.horizontalCollision = m.hitX || m.hitZ;
  p.onGround = m.hitY && p.vel[1] < 0;
  if (m.hitY) p.vel[1] = 0;
  // 重力和阻力
  const drag = bf * FP.airDrag;
  p.vel[0] *= drag;
  p.vel[2] *= drag;
  p.vel[1] = (p.vel[1] - FP.gravity) * FP.verticalDrag;
  // 飞行：竖直速度不受重力，按移动前的值乘 0.6
  if (flying) p.vel[1] = vyBefore * FP.flyVerticalDrag;
  if (p.noclip) p.onGround = false;
  if (p.onGround && p.flying) p.flying = false;
  // 相机：眼高、视角倍数每 tick 向目标走一半
  const eyeTarget = p.crouching ? FP.sneakEye : FP.eye;
  p.eyeHeight += (eyeTarget - p.eyeHeight) * FP.eyeLerp;
  const fovTarget = (flying ? FP.fovFlying : 1) * ((p.sprinting ? FP.sprintMultiplier : 1) + 1) / 2;
  p.fovMod = Math.min(1.5, Math.max(0.1, p.fovMod + (fovTarget - p.fovMod) * FP.fovLerp));
  p.prevInput = input;
  return p;
}

/** 渲染用：在上一 tick 和这一 tick 之间插值（alpha 0–1）的眼睛位置和视角 */
export function renderView(p: Player, alpha: number): { eye: Vec3; fov: number } {
  const a = Math.min(1, Math.max(0, alpha));
  const lerp = (x: number, y: number) => x + (y - x) * a;
  const eyeH = lerp(p.eyeHeightOld, p.eyeHeight);
  return { eye: [lerp(p.prevPos[0], p.pos[0]), lerp(p.prevPos[1], p.pos[1]) + eyeH, lerp(p.prevPos[2], p.pos[2])], fov: FP.fov * lerp(p.fovModOld, p.fovMod) };
}

/**
 * 按住左键（破坏）或右键（放置）时的连续操作：按下的那一 tick 做一次，按住不放每 delay 个 tick 再做一次
 * （破坏 5 tick、放置 4 tick，和游戏一样）。返回这一 tick 要不要做、更新后的倒计时（-1 表示没按着）
 */
export function repeatAction(timer: number, held: boolean, justPressed: boolean, delay: number): { fire: boolean; timer: number } {
  if (!held) return { fire: false, timer: -1 };
  if (justPressed || timer < 0) return { fire: true, timer: delay };
  const t = timer - 1;
  return t <= 0 ? { fire: true, timer: delay } : { fire: false, timer: t };
}

/** 从上帝视角切到第一人称：眼睛在相机的位置，朝着相机看的方向（保持位置），开始时在飞 */
export function playerFromCamera(position: readonly number[], target: readonly number[], noclip = false): Player {
  const d = [target[0]! - position[0]!, target[1]! - position[1]!, target[2]! - position[2]!];
  const len = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
  const pitch = Math.min(MAX_PITCH, Math.max(-MAX_PITCH, Math.asin(d[1]! / len)));
  const yaw = Math.atan2(d[0]!, -d[2]!);
  return newPlayer([position[0]!, position[1]! - FP.eye, position[2]!], yaw, pitch, { flying: true, noclip });
}

/** 从第一人称切回上帝视角：相机放在眼睛的位置，看的方向不变，绕着视线前方 distance 格的点转 */
export function orbitFromPlayer(p: Player, distance: number): Orbit {
  const eye = eyeOf(p);
  const d = lookDir(p);
  const target: Vec3 = [eye[0] + d[0] * distance, eye[1] + d[1] * distance, eye[2] + d[2] * distance];
  return { target, azimuth: Math.atan2(-d[0], -d[2]), elevation: Math.asin(Math.min(1, Math.max(-1, -d[1]))), distance };
}
