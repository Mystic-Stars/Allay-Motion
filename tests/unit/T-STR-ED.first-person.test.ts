// 结构编辑器第 6 步（docs/structures.md 13.3、13.5 的 T-STR-ED-7）：第一人称和游戏创造模式的手感一致。
// 期望值按游戏 26.1.2 代码里的规则（本机核对）在测试里另算一遍：每 tick 的速度递推、终端速度、跳跃高度、双击的时间窗、
// 连续破坏和放置的间隔、视角倍数的平滑、鼠标每像素的角度；还有碰撞、穿墙、潜行不掉边、准星射线、视角切换。
import { describe, expect, it } from 'vitest';
import {
  blocksMovement,
  crosshairRay,
  eyeOf,
  FP,
  lookDir,
  newPlayer,
  NO_INPUT,
  orbitFromPlayer,
  playerFromCamera,
  renderView,
  repeatAction,
  solidFromGrid,
  tickPlayer,
  TPS,
  turn,
  type Player,
  type TickInput,
} from '../../apps/desktop/src/renderer/features/structure-editor/firstperson';
import { orbitPosition } from '../../apps/desktop/src/renderer/features/structure-editor/orbit';
import { pickCell } from '../../apps/desktop/src/renderer/features/structure-editor/pick';

const SIZE = [16, 16, 16] as const;
const idx = (x: number, y: number, z: number) => (y * SIZE[2] + z) * SIZE[0] + x;
const world = (cells: Record<number, string> = {}) => solidFromGrid(SIZE, (i) => cells[i] ?? null);
const OPEN = world();
const key = (k: Partial<TickInput>): TickInput => ({ ...NO_INPUT, ...k });
/** 走 n 个 tick，每 tick 的输入由 f 给出 */
function run(p: Player, n: number, f: (t: number) => Partial<TickInput>, solid = OPEN): Player[] {
  const out: Player[] = [];
  let q = p;
  for (let t = 0; t < n; t++) {
    q = tickPlayer(q, key(f(t)), solid);
    out.push(q);
  }
  return out;
}
/** 在空中（远离地面）开始飞 */
const flyer = (over: Partial<Player> = {}) => newPlayer([8, 8, 8], 0, 0, { flying: true, ...over });
/** 站在地上：游戏里站着的玩家每 tick 竖直速度都是 (0 − 0.08) × 0.98，靠它保持贴地 */
const walker = (over: Partial<Player> = {}) => newPlayer([8, 0, 8], 0, 0, { onGround: true, vel: [0, -0.08 * 0.98, 0], ...over });

describe('T-STR-ED-7 创造飞行（依据：游戏 26.1.2 代码）', () => {
  it('从静止起飞按住 W：每 tick v ← (v + 0.05 × 0.98) × 0.91，位移和速度逐 tick 一致；终端约 10.89 格/秒', () => {
    const ticks = run(flyer(), 60, () => ({ forward: true }));
    let v = 0;
    let z = 8;
    ticks.forEach((p) => {
      z -= v + 0.05 * 0.98;
      v = (v + 0.05 * 0.98) * 0.91;
      expect(p.pos[2]).toBeCloseTo(z, 9);
      expect(-p.vel[2]).toBeCloseTo(v, 9);
    });
    const perTick = ticks[59]!.prevPos[2] - ticks[59]!.pos[2];
    expect(perTick * TPS).toBeCloseTo((0.049 / 0.09) * TPS, 1);
  });

  it('疾跑飞行加速度加倍：终端约 21.78 格/秒', () => {
    const ticks = run(flyer({ sprinting: true }), 80, () => ({ forward: true, sprint: true }));
    const last = ticks.at(-1)!;
    expect((last.prevPos[2] - last.pos[2]) * TPS).toBeCloseTo((0.098 / 0.09) * TPS, 1);
  });

  it('升降：每 tick 竖直速度加 0.15，再乘 0.6；终端 0.375 格/tick（7.5 格/秒）', () => {
    const ticks = run(flyer(), 40, () => ({ jump: true }));
    let v = 0;
    let y = 8;
    for (const p of ticks) {
      const moved = v + 0.15;
      y += moved;
      v = moved * 0.6;
      expect(p.pos[1]).toBeCloseTo(y, 9);
    }
    expect((ticks[39]!.pos[1] - ticks[39]!.prevPos[1]) * TPS).toBeCloseTo(7.5, 3);
    // 松开后很快停住：竖直速度每 tick 乘 0.6
    const stop = run(ticks[39]!, 10, () => ({}));
    expect(Math.abs(stop[9]!.vel[1])).toBeLessThan(1e-9);
  });

  it('双击空格：第一次按下后 6 tick 内再按切换飞行，第 7 tick 不算；要先松开', () => {
    for (const gap of [2, 6, 7]) {
      const ticks = run(walker(), gap + 1, (t) => ({ jump: t === 0 || t === gap }));
      expect(ticks.at(-1)!.flying).toBe(gap <= 6);
    }
    // 一直按着不算双击
    expect(run(walker(), 6, () => ({ jump: true })).at(-1)!.flying).toBe(false);
  });

  it('飞到地上自动停飞', () => {
    const ticks = run(newPlayer([8, 1, 8], 0, 0, { flying: true }), 40, () => ({ sneak: true }));
    expect(ticks.at(-1)!.flying).toBe(false);
    expect(ticks.at(-1)!.pos[1]).toBeCloseTo(0, 6);
  });
});

describe('T-STR-ED-7 走路、跳跃、重力、疾跑', () => {
  it('走路：地面加速度 0.1 × 0.216 / 0.6³ × 0.98，阻力 0.6 × 0.91；终端约 4.317 格/秒', () => {
    const ticks = run(walker(), 60, () => ({ forward: true }));
    let v = 0;
    ticks.forEach((p) => {
      v = (v + 0.1 * 0.98) * 0.546;
      expect(-p.vel[2]).toBeCloseTo(v, 9);
    });
    const last = ticks.at(-1)!;
    expect((last.prevPos[2] - last.pos[2]) * TPS).toBeCloseTo((0.098 / 0.454) * TPS, 2);
  });

  it('按 Ctrl 疾跑：移动速度 × 1.3，终端约 5.612 格/秒；松开 W 就停止疾跑', () => {
    const ticks = run(walker(), 60, () => ({ forward: true, sprint: true }));
    const last = ticks.at(-1)!;
    expect(last.sprinting).toBe(true);
    expect((last.prevPos[2] - last.pos[2]) * TPS).toBeCloseTo((0.13 * 0.98 / 0.454) * TPS, 2);
    expect(tickPlayer(last, NO_INPUT, OPEN).sprinting).toBe(false);
  });

  it('双击 W 疾跑：6 tick 内第二次按下开始疾跑，第 7 tick 不算', () => {
    for (const gap of [3, 6, 7]) {
      const ticks = run(walker(), gap + 2, (t) => ({ forward: t === 0 || t >= gap }));
      expect(ticks.at(-1)!.sprinting).toBe(gap <= 6);
    }
  });

  it('起跳：竖直速度 0.42，每 tick 先走再减 0.08、乘 0.98；最高约 1.2522 格', () => {
    const ticks = run(walker(), 20, (t) => ({ jump: t === 0 }));
    let vy = 0.42;
    let y = 0;
    let top = 0;
    for (let t = 0; t < 12; t++) {
      y += vy;
      vy = (vy - 0.08) * 0.98;
      top = Math.max(top, y);
    }
    expect(Math.max(...ticks.map((p) => p.pos[1]))).toBeCloseTo(top, 6);
    expect(top).toBeCloseTo(1.2522, 3);
    expect(ticks.at(-1)!.onGround).toBe(true);
  });

  it('按住空格连跳：落地后隔 10 tick 才再跳', () => {
    const ticks = run(walker(), 40, () => ({ jump: true }));
    const jumps = ticks.map((p, i) => (p.vel[1] > 0.3 && (i === 0 || ticks[i - 1]!.onGround) ? i : -1)).filter((i) => i >= 0);
    expect(jumps[0]).toBe(0);
    expect(jumps.length).toBeGreaterThanOrEqual(2);
  });

  it('潜行：输入乘 0.3，眼高 1.62 → 1.27 每 tick 走一半', () => {
    const ticks = run(walker(), 30, () => ({ forward: true, sneak: true }));
    const last = ticks.at(-1)!;
    expect((last.prevPos[2] - last.pos[2]) * TPS).toBeCloseTo((0.1 * 0.98 * 0.3 / 0.454) * TPS, 2);
    expect(ticks[0]!.eyeHeight).toBeCloseTo(1.62 + (1.27 - 1.62) * 0.5, 9);
    expect(last.eyeHeight).toBeCloseTo(1.27, 6);
  });
});

describe('T-STR-ED-7 碰撞、穿墙、潜行不掉边', () => {
  // 北边 z = 5 一整排两格高的石墙
  const wallCells: Record<number, string> = {};
  for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) wallCells[idx(x, y, 5)] = 'minecraft:stone';
  const wall = world(wallCells);

  it('不能穿墙：停在墙的南面（碰撞箱半宽 0.3），速度清零、撞墙停止疾跑', () => {
    const ticks = run(walker({ sprinting: true }), 40, () => ({ forward: true, sprint: true }), wall);
    const last = ticks.at(-1)!;
    expect(last.pos[2]).toBeCloseTo(6.3, 6);
    expect(last.horizontalCollision).toBe(true);
    expect(ticks.some((p) => !p.sprinting)).toBe(true);
  });

  it('穿墙模式：直接穿过去', () => {
    const ticks = run(walker({ noclip: true, flying: true }), 40, () => ({ forward: true }), wall);
    expect(ticks.at(-1)!.pos[2]).toBeLessThan(4);
  });

  it('潜行不掉下方块边缘；不潜行会掉下去', () => {
    // 站在 y = 2 的平台（z = 5 那排墙顶上），往南走到边上
    const top = newPlayer([8, 2, 5.5], Math.PI, 0, { onGround: true, vel: [0, -0.08 * 0.98, 0] });
    const sneak = run(top, 40, () => ({ forward: true, sneak: true }), wall).at(-1)!;
    expect(sneak.pos[1]).toBeCloseTo(2, 6);
    expect(sneak.pos[2]).toBeLessThan(6 + 0.3 + 1e-6);
    const walk = run(top, 40, () => ({ forward: true }), wall).at(-1)!;
    expect(walk.pos[1]).toBeLessThan(1);
    // 选项关掉时潜行也会掉
    let q = top;
    for (let i = 0; i < 40; i++) q = tickPlayer(q, key({ forward: true, sneak: true }), wall, { edgeSneak: false });
    expect(q.pos[1]).toBeLessThan(1);
  });

  it('草、花、火把、铁轨不挡人；石头、门、楼梯挡', () => {
    expect(blocksMovement('minecraft:short_grass')).toBe(false);
    expect(blocksMovement('minecraft:red_tulip')).toBe(false);
    expect(blocksMovement('minecraft:wall_torch[facing=north]')).toBe(false);
    expect(blocksMovement('minecraft:rail[shape=north_south]')).toBe(false);
    expect(blocksMovement('minecraft:stone')).toBe(true);
    expect(blocksMovement('minecraft:oak_door[facing=north,half=lower]')).toBe(true);
    expect(blocksMovement('minecraft:oak_stairs[facing=north]')).toBe(true);
  });
});

describe('T-STR-ED-7 视角、准星、连续操作', () => {
  it('鼠标：默认灵敏度每像素 0.15°；俯仰限制在 ±90°', () => {
    const t = turn(newPlayer([0, 0, 0]), 100, 0);
    expect((t.yaw * 180) / Math.PI).toBeCloseTo(15, 9);
    expect(turn(newPlayer([0, 0, 0]), 0, -1e6).pitch).toBeCloseTo(Math.PI / 2, 9);
  });

  it('视角倍数：飞行 1.1，疾跑 (1.3 + 1) / 2，每 tick 向目标走一半；渲染时插值', () => {
    const ticks = run(flyer({ sprinting: true }), 20, () => ({ forward: true, sprint: true }));
    expect(ticks[0]!.fovMod).toBeCloseTo(1 + (1.1 * 1.15 - 1) * 0.5, 6);
    expect(ticks.at(-1)!.fovMod).toBeCloseTo(1.1 * 1.15, 4);
    const half = renderView(ticks[0]!, 0.5);
    expect(half.fov).toBeCloseTo(70 * (1 + ticks[0]!.fovMod) / 2, 6);
    expect(half.eye[2]).toBeCloseTo((ticks[0]!.prevPos[2] + ticks[0]!.pos[2]) / 2, 9);
  });

  it('按住左键每 5 tick 破坏一次，按住右键每 4 tick 放置一次（按下那一 tick 先做一次）', () => {
    const fires = (delay: number) => {
      let timer = -1;
      const out: number[] = [];
      for (let t = 0; t < 16; t++) {
        const r = repeatAction(timer, true, t === 0, delay);
        timer = r.timer;
        if (r.fire) out.push(t);
      }
      return out;
    };
    expect(fires(FP.destroyDelayTicks)).toEqual([0, 5, 10, 15]);
    expect(fires(FP.useDelayTicks)).toEqual([0, 4, 8, 12]);
    expect(repeatAction(3, false, false, 5)).toEqual({ fire: false, timer: -1 });
  });

  it('准星从眼睛沿视线，交互距离 5 格', () => {
    const cells = { [idx(8, 1, 5)]: 'minecraft:stone' };
    const p = walker({ pos: [8.5, 0, 8.5] });
    const hit = pickCell([...SIZE] as [number, number, number], crosshairRay(p), (i) => cells[i] !== undefined);
    expect(hit?.hit).toEqual([8, 1, 5]);
    expect(hit?.normal).toEqual([0, 0, 1]);
    expect(FP.reach).toBe(5);
    expect(eyeOf(p)[1]).toBeCloseTo(1.62);
  });

  it('上帝视角 → 第一人称 → 上帝视角：眼睛就在相机的位置，看的方向不变', () => {
    const o = { target: [4, 2, 4] as [number, number, number], azimuth: 0.7, elevation: 0.5, distance: 12 };
    const cam = orbitPosition(o);
    const p = playerFromCamera(cam, o.target);
    eyeOf(p).forEach((v, i) => expect(v).toBeCloseTo(cam[i]!, 9));
    const want = [o.target[0] - cam[0], o.target[1] - cam[1], o.target[2] - cam[2]];
    const len = Math.hypot(...want);
    lookDir(p).forEach((v, i) => expect(v).toBeCloseTo(want[i]! / len, 6));
    const back = orbitFromPlayer(p, 12);
    orbitPosition(back).forEach((v, i) => expect(v).toBeCloseTo(cam[i]!, 6));
  });
});
