// 方块状态（docs/structures.md 13.3 第 3 步）：一个方块有哪些属性、各能取哪些值（从资源栈的方块状态文件里读出来），
// 放置时按点到的面、点到的高度和视角自动定朝向等属性（规则照游戏放方块时的做法，凭记忆整理，写在这里），
// 面板里手动定下的属性优先。纯函数，单元测试直接测。
import { COMMON_DEFAULT_PROPS } from '@allay/assets';

/** 属性名 → 能取的值（按在文件里第一次出现的顺序） */
export type PropSpec = Readonly<Record<string, readonly string[]>>;

/** 从方块状态 JSON 收集属性和值：variants 的键（a=b,c=d）、multipart 的 when（含 OR、AND、a|b、!a） */
export function propSpecFromBlockstate(json: unknown): PropSpec {
  const out = new Map<string, string[]>();
  const add = (k: string, v: string) => {
    const key = k.trim();
    const val = v.trim().replace(/^!/, '');
    if (!/^[a-z0-9_]+$/.test(key) || !/^[a-z0-9_]+$/.test(val)) return;
    let l = out.get(key);
    if (!l) out.set(key, (l = []));
    if (!l.includes(val)) l.push(val);
  };
  const walkWhen = (w: unknown, depth = 0): void => {
    if (depth > 16 || !w || typeof w !== 'object' || Array.isArray(w)) return;
    for (const [k, v] of Object.entries(w as Record<string, unknown>)) {
      if ((k === 'OR' || k === 'AND') && Array.isArray(v)) for (const c of v) walkWhen(c, depth + 1);
      else if (typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number') for (const part of String(v).split('|')) add(k, part);
    }
  };
  if (json && typeof json === 'object' && !Array.isArray(json)) {
    const j = json as Record<string, unknown>;
    if (j.variants && typeof j.variants === 'object' && !Array.isArray(j.variants)) {
      for (const key of Object.keys(j.variants)) {
        for (const part of key.split(',')) {
          const eq = part.indexOf('=');
          if (eq > 0) add(part.slice(0, eq), part.slice(eq + 1));
        }
      }
    }
    if (Array.isArray(j.multipart)) for (const item of j.multipart.slice(0, 512)) if (item && typeof item === 'object') walkWhen((item as Record<string, unknown>).when);
  }
  // 布尔属性只见到一个值时补上另一个（multipart 常常只写 true）
  for (const [, vals] of out) {
    if (vals.length === 1 && (vals[0] === 'true' || vals[0] === 'false')) vals.push(vals[0] === 'true' ? 'false' : 'true');
  }
  return Object.fromEntries(out);
}

const H4 = ['north', 'east', 'south', 'west'];
const ALL6 = ['down', 'up', 'north', 'south', 'west', 'east'];
const R16 = Array.from({ length: 16 }, (_, k) => String(k));
const BOOL = ['false', 'true'];
/**
 * 游戏用代码画的方块（床、箱子、告示牌、旗帜、头颅、潜影盒、饰纹陶罐）的方块状态文件里只有一个 "" 变体，看不出属性。
 * 这里按方块名补上属性和能取的值（自己写的数据，凭对游戏的记忆）；放置规则、两格的方块（床的头脚）都靠它
 */
const ENTITY_BLOCK_PROPS: readonly [RegExp, PropSpec][] = [
  [/_bed$/, { facing: H4, part: ['foot', 'head'], occupied: BOOL }],
  [/^(?:chest|trapped_chest)$/, { facing: H4, type: ['single', 'left', 'right'], waterlogged: BOOL }],
  [/^ender_chest$/, { facing: H4, waterlogged: BOOL }],
  [/(?:^|_)shulker_box$/, { facing: ALL6 }],
  [/_wall_hanging_sign$/, { facing: H4, waterlogged: BOOL }],
  [/_hanging_sign$/, { rotation: R16, attached: BOOL, waterlogged: BOOL }],
  [/_wall_sign$/, { facing: H4, waterlogged: BOOL }],
  [/_sign$/, { rotation: R16, waterlogged: BOOL }],
  [/_wall_banner$/, { facing: H4 }],
  [/_banner$/, { rotation: R16 }],
  [/_wall_(?:head|skull)$/, { facing: H4, powered: BOOL }],
  [/_(?:head|skull)$/, { rotation: R16, powered: BOOL }],
  [/^decorated_pot$/, { facing: H4, cracked: BOOL, waterlogged: BOOL }],
];

/** 方块的属性表：方块状态文件里收集到的，加上上面按方块名补的（文件里有的优先） */
export function blockPropSpec(id: string, blockstateJson: unknown): PropSpec {
  const name = id.slice(id.indexOf(':') + 1);
  const extra = ENTITY_BLOCK_PROPS.find(([re]) => re.test(name))?.[1] ?? {};
  return { ...extra, ...propSpecFromBlockstate(blockstateJson) };
}

/** 默认值：常见默认值表（和烘焙时补缺的属性同一张表）里有、且是合法值的用它，否则取第一个值 */
export function defaultProps(spec: PropSpec, name = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, vals] of Object.entries(spec)) {
    const common = k === 'up' && /_wall$/.test(name) ? 'true' : COMMON_DEFAULT_PROPS[k];
    out[k] = common !== undefined && vals.includes(common) ? common : vals[0]!;
  }
  return out;
}

/** 规范化的方块状态字符串（属性按键名排序；和 @allay/assets 的 canonicalBlockState 一致） */
export function stateString(id: string, props: Readonly<Record<string, string>>): string {
  const keys = Object.keys(props).sort();
  return keys.length === 0 ? id : `${id}[${keys.map((k) => `${k}=${props[k]}`).join(',')}]`;
}

export type Dir = 'north' | 'south' | 'east' | 'west' | 'up' | 'down';
type Vec3 = readonly [number, number, number];

const OPPOSITE: Record<Dir, Dir> = { north: 'south', south: 'north', east: 'west', west: 'east', up: 'down', down: 'up' };

/** 法线 → 方向（+x 东、+y 上、+z 南） */
export function dirOfNormal(n: Vec3): Dir {
  if (n[1] > 0.5) return 'up';
  if (n[1] < -0.5) return 'down';
  if (Math.abs(n[0]) >= Math.abs(n[2])) return n[0] > 0 ? 'east' : 'west';
  return n[2] > 0 ? 'south' : 'north';
}

/** 视线的水平方向（玩家面朝的方向） */
export function horizontalLook(look: Vec3): Dir {
  if (Math.abs(look[0]) >= Math.abs(look[2])) return look[0] > 0 ? 'east' : 'west';
  return look[2] > 0 ? 'south' : 'north';
}

/** 视线最接近的方向（含上下） */
export function nearestLook(look: Vec3): Dir {
  const ax = Math.abs(look[0]);
  const ay = Math.abs(look[1]);
  const az = Math.abs(look[2]);
  if (ay >= ax && ay >= az) return look[1] > 0 ? 'up' : 'down';
  return horizontalLook(look);
}

export interface PlaceContext {
  /** 点到的那个面的朝外法线（点在地面上是 [0, 1, 0]） */
  normal: Vec3;
  /** 点到的位置在被点的那一格里的高度（0–1；点在地面上是 0） */
  hitY: number;
  /** 视线方向（相机看的方向） */
  look: Vec3;
}

/** 朝向和玩家面朝同一方向的方块（楼梯、门、栅栏门、床、铁砧） */
const FACE_AWAY = /(?:_stairs|_door|_fence_gate|_bed|anvil)$/;
/** 6 个方向里朝着玩家的方块（活塞、发射器、投掷器、木桶、命令方块） */
const POINT_AT_PLAYER = /^(?:piston|sticky_piston|dispenser|dropper|barrel|command_block|chain_command_block|repeating_command_block|crafter)$/;
/** 6 个方向里和玩家视线同向的方块（侦测器） */
const LOOK_SAME = /^(?:observer)$/;
/** 贴在点到的那个面上的方块（末地烛、避雷针、紫水晶簇和芽、梯子、墙上的火把告示牌） */
const ATTACH = /(?:end_rod|lightning_rod|amethyst_cluster|_amethyst_bud|ladder|wall_torch|wall_sign|wall_hanging_sign|wall_banner|wall_head|wall_skull|_fan|cocoa|tripwire_hook|glow_lichen|sculk_vein)$/;

/**
 * 放置时自动定下的属性（只返回这个方块有、而且这条规则管得着的属性）：
 * - axis：点到的那个面的轴（原木放在侧面上是横的）
 * - half / type（台阶）：点在顶面上是下半，点在底面上是上半，点在侧面上看点在上半还是下半
 * - face（按钮、拉杆）：地上、墙上、天花板
 * - facing：楼梯、门这类和玩家面朝同向；活塞这类朝着玩家；侦测器和视线同向；梯子、末地烛这类贴着点到的面；
 *   漏斗朝着点到的方块（往下）；其余（熔炉、箱子……）正面朝着玩家
 * - rotation（地上的告示牌、旗帜、头颅，0–15）：按视线的水平角度，正面朝着玩家
 */
export function autoProps(id: string, spec: PropSpec, ctx: PlaceContext): Record<string, string> {
  const name = id.slice(id.indexOf(':') + 1);
  const out: Record<string, string> = {};
  const set = (k: string, v: string) => {
    if (spec[k]?.includes(v)) out[k] = v;
  };
  const clicked = dirOfNormal(ctx.normal);
  const look = horizontalLook(ctx.look);
  const upper = clicked === 'down' || (clicked !== 'up' && ctx.hitY > 0.5);

  if (spec.axis) set('axis', clicked === 'up' || clicked === 'down' ? 'y' : clicked === 'east' || clicked === 'west' ? 'x' : 'z');
  if (spec.half) {
    if (spec.half.includes('top')) set('half', upper ? 'top' : 'bottom');
    if (spec.half.includes('lower')) set('half', 'lower');
  }
  // 床：放的这一格是床脚，床头在视线方向那一格（multiblock.ts 补另一半）
  if (spec.part?.includes('foot')) set('part', 'foot');
  if (spec.type && /_slab$/.test(name)) set('type', upper ? 'top' : 'bottom');
  if (spec.face) set('face', clicked === 'up' ? 'floor' : clicked === 'down' ? 'ceiling' : 'wall');

  if (spec.facing) {
    const vals = spec.facing;
    const sixWay = vals.includes('up') || vals.includes('down');
    if (spec.face) {
      // 按钮、拉杆：墙上的朝着点到的面的外面，地上、天花板上的跟着玩家面朝的方向
      set('facing', clicked === 'up' || clicked === 'down' ? look : clicked);
    } else if (/_trapdoor$/.test(name)) {
      // 活板门：点在侧面上时贴着那个面，否则正面朝着玩家
      set('facing', clicked === 'up' || clicked === 'down' ? OPPOSITE[look] : clicked);
    } else if (name === 'hopper') {
      set('facing', clicked === 'up' ? 'down' : OPPOSITE[clicked]);
    } else if (ATTACH.test(name)) {
      set('facing', clicked);
    } else if (FACE_AWAY.test(name)) {
      set('facing', look);
    } else if (sixWay && POINT_AT_PLAYER.test(name)) {
      set('facing', OPPOSITE[nearestLook(ctx.look)]);
    } else if (sixWay && LOOK_SAME.test(name)) {
      set('facing', nearestLook(ctx.look));
    } else if (sixWay) {
      set('facing', clicked);
    } else {
      set('facing', OPPOSITE[look]);
    }
  }
  if (spec.rotation && spec.rotation.length === 16) {
    // 游戏的 yaw：0 朝南、90 朝西；地上的告示牌正面朝着玩家
    const yaw = (Math.atan2(-ctx.look[0], ctx.look[2]) * 180) / Math.PI;
    set('rotation', String(Math.round(((yaw + 180) * 16) / 360) & 15));
  }
  return out;
}

/**
 * 放下去的方块状态：默认值 → 自动规则 → 面板里手动定下的（pins 里的值不合法时忽略）
 */
export function placementState(id: string, spec: PropSpec, ctx: PlaceContext, pins: Readonly<Record<string, string>>): string {
  const props = { ...defaultProps(spec, id.slice(id.indexOf(':') + 1)), ...autoProps(id, spec, ctx) };
  for (const [k, v] of Object.entries(pins)) if (spec[k]?.includes(v)) props[k] = v;
  return stateString(id, props);
}
