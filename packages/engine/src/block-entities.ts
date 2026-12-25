// 结构里的方块实体（箱子、潜影盒、床、旗帜、头颅、潮涌核心、饰纹陶罐、钟、铜傀儡雕像、附魔台和讲台上的书、告示牌、刷怪笼里的生物）：游戏用实体模型按方块状态放好再画（方块模型里没有元素，或者只有架子）。
// 这里照游戏各自 Renderer 的放法
// （26.1.2 本机核对的数值），把 F5 的模型摊成普通的方块面（方块内坐标），和别的方块一起进网格、逐方块变换。
// 静止的样子：箱子、潜影盒合着，旗面不摆（phase 0），头颅不动（animation 0）。旗帜图案、陶片按方块实体数据（有的话）。
import { parseBlockState, type BakedBlock, type BakedQuad, type BlockEntityData, type Face } from '@allay/assets';
import * as THREE from 'three';
import { createEntityModel, layerTexture, modelMatrix } from './entity';
import { ALL_ENTITY_MODELS, bannerLayers, BLOCK_ENTITY_MODELS, COPPER_GOLEM_POSES, COPPER_GOLEM_TEXTURES, copperGolemStatue, decoratedPotLayers, DYE_COLORS, DYE_TEXTURE_COLOR, MORE_BLOCK_ENTITY_MODELS, SIGN_MODELS, SIGN_WOODS, SKULL_MODELS, type BannerLayer, type CopperGolemPose, type DecoratedPotSide, type DyeColorName, type EntityModelDef, type ModelLayer } from './entity-models';

/**
 * 方块实体数据里画面用得上的部分（StructureData.blockEntities 已经在边界上按 BlockEntityDataSchema 校验过）：
 * 旗帜的图案（原版命名空间的图案名，贴图 entity/banner/<名>）、饰纹陶罐的陶片（back、left、right、front）
 */
export type DrawnBlockEntity =
  | { kind: 'banner'; patterns: readonly BannerLayer[] }
  | { kind: 'decorated_pot'; sherds: readonly string[] }
  /** 刷怪笼、试炼刷怪笼里转的生物（实体 ID，minecraft:zombie） */
  | { kind: 'spawner'; entity: string };

/** 只留画面用得上的；告示牌、头颅、容器的名字，和不是原版命名空间的旗帜图案（不知道贴图在哪）不画，返回 null */
export function drawnBlockEntity(data: BlockEntityData): DrawnBlockEntity | null {
  if (data.kind === 'spawner' || data.kind === 'trial_spawner') return data.entity !== undefined ? { kind: 'spawner', entity: data.entity } : null;
  if (data.kind === 'banner') {
    const patterns = data.patterns.flatMap((p) => {
      const m = /^minecraft:([a-z0-9_]+)$/.exec(p.pattern);
      return m ? [{ pattern: m[1]!, color: p.color }] : [];
    });
    return patterns.length > 0 ? { kind: 'banner', patterns } : null;
  }
  if (data.kind === 'decorated_pot') return { kind: 'decorated_pot', sherds: data.sherds };
  return null;
}

/** 陶片的物品 ID → 陶罐那一面的图案名（游戏的 DecoratedPotPatterns：X_pottery_sherd 是 X_pottery_pattern，砖等别的是素面）；素面为 null */
function sherdPattern(item: string): string | null {
  const m = /^(?:minecraft:)?([a-z0-9_]+)_pottery_sherd$/.exec(item);
  return m ? m[1]! : null;
}

const D = Math.PI / 180;
/** 游戏的 Direction.toYRot：南 0、西 90、北 180、东 270 */
const Y_ROT: Readonly<Record<string, number>> = { south: 0, west: 90, north: 180, east: 270 };
const STEP: Readonly<Record<string, readonly [number, number]>> = { south: [0, 1], west: [-1, 0], north: [0, -1], east: [1, 0] };
const OPPOSITE: Readonly<Record<string, string>> = { south: 'north', north: 'south', east: 'west', west: 'east' };
/** 游戏的 Direction.getClockWise（从上往下看顺时针转 90°） */
const CLOCKWISE: Readonly<Record<string, string>> = { north: 'east', east: 'south', south: 'west', west: 'north' };

const M = () => new THREE.Matrix4();
const T = (x: number, y: number, z: number) => M().makeTranslation(x, y, z);
const S = (x: number, y: number, z: number) => M().makeScale(x, y, z);
const RX = (a: number) => M().makeRotationX(a);
const RY = (a: number) => M().makeRotationY(a);
const RZ = (a: number) => M().makeRotationZ(a);
const mul = (...ms: THREE.Matrix4[]) => ms.reduce((a, b) => a.multiply(b), M());
/** rotateAround：以 (x, y, z) 为中心转 */
const around = (r: THREE.Matrix4, x: number, y: number, z: number) => mul(T(x, y, z), r, T(-x, -y, -z));
const PX = () => S(1 / 16, 1 / 16, 1 / 16);

/** 游戏的 Direction.getRotation（潜影盒朝向） */
function directionRotation(d: string): THREE.Matrix4 {
  switch (d) {
    case 'down':
      return RX(Math.PI);
    case 'north':
      return mul(RX(Math.PI / 2), RZ(Math.PI));
    case 'south':
      return RX(Math.PI / 2);
    case 'west':
      return mul(RX(Math.PI / 2), RZ(Math.PI / 2));
    case 'east':
      return mul(RX(Math.PI / 2), RZ(-Math.PI / 2));
    default:
      return M();
  }
}

export interface Placed {
  def: EntityModelDef;
  texture: string;
  /** 部件按变种不同的（冷、暖地区的猪）用哪个变种 */
  variant?: string;
  /** 模型像素 → 方块内坐标（已乘 1/16） */
  matrix: THREE.Matrix4;
  controls?: Record<string, number>;
  /** 某个部件换一张贴图并染色（旗面：图案 base 按底色染） */
  override?: { part: string; texture: string; tint: [number, number, number] };
  /** 叠在部件上的层（饰纹陶罐的四面、旗帜的图案） */
  layers?: readonly ModelLayer[];
  /** 叠层和本体共面时（旗帜的图案），第 k 层沿法线往外挪 k × 这么多（格），不打架、按顺序盖住 */
  layerOffset?: number;
}

const COPPER_RE = /^(?:waxed_)?(?:(exposed|weathered|oxidized)_)?copper_chest$/;
const HEAD_RE = /^(skeleton|wither_skeleton|zombie|creeper|dragon|piglin|player)_(wall_)?(skull|head)$/;
const BANNER_RE = /^([a-z_]+?)_(wall_)?banner$/;
const BED_RE = /^([a-z_]+)_bed$/;
const SHULKER_RE = /^(?:([a-z_]+)_)?shulker_box$/;
const STATUE_RE = /^(?:waxed_)?(?:(exposed|weathered|oxidized)_)?copper_golem_statue$/;
const SIGN_RE = /^([a-z_]+?)_(wall_)?(hanging_)?sign$/;

function hexRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const isDye = (c: string | undefined): c is DyeColorName => (DYE_COLORS as readonly string[]).includes(c ?? '');

/** 大箱子的两半（游戏的 ChestModel.createDoubleBodyRight / LeftLayer）：各宽 15，右半不画东面、左半不画西面 */
function doubleChest(side: 'left' | 'right'): EntityModelDef {
  const right = side === 'right';
  const hide = [right ? ('east' as const) : ('west' as const)];
  const x = right ? 1 : 0;
  const box = (uv: [number, number], from: [number, number, number], size: [number, number, number]) => ({ uv, from, size, hide });
  return {
    ...ALL_ENTITY_MODELS['minecraft:chest']!,
    id: `chest_${side}`,
    parts: [
      { name: 'bottom', pivot: [0, 0, 0], boxes: [box([0, 19], [x, 0, 1], [15, 10, 14])] },
      { name: 'lid', pivot: [0, 9, 1], boxes: [box([0, 0], [x, 0, 0], [15, 5, 14])] },
      { name: 'lock', pivot: [0, 9, 1], boxes: [box([0, 0], [right ? 15 : 0, -2, 14], [1, 4, 1])] },
    ],
  };
}
const CHEST_LEFT = doubleChest('left');
const CHEST_RIGHT = doubleChest('right');

/** 方块状态 → 放好的模型；不是这几种方块实体时为 null */
function place(name: string, props: Readonly<Record<string, string>>, data?: DrawnBlockEntity): Placed | null {
  const facing = props.facing ?? 'north';
  // 箱子：rotationAround(Y, −facing.toYRot) 绕 (0.5, 0, 0.5)；大箱子两半各用一个模型（不画相接的那面）和 _left / _right 的贴图
  const copper = COPPER_RE.exec(name);
  if (name === 'chest' || name === 'trapped_chest' || name === 'ender_chest' || copper) {
    const base = name === 'ender_chest' ? 'ender' : name === 'trapped_chest' ? 'trapped' : copper ? (copper[1] ? `copper_${copper[1]}` : 'copper') : 'normal';
    const type = name === 'ender_chest' ? 'single' : (props.type ?? 'single');
    const half = type === 'left' || type === 'right' ? type : null;
    const def = half === 'left' ? CHEST_LEFT : half === 'right' ? CHEST_RIGHT : ALL_ENTITY_MODELS['minecraft:chest']!;
    return { def, texture: `minecraft:entity/chest/${base}${half ? `_${half}` : ''}`, matrix: mul(around(RY(-(Y_ROT[facing] ?? 0) * D), 0.5, 0, 0.5), PX()), controls: { lid: 0 } };
  }
  // 潜影盒：translation(0.5) · scale(0.9995) · rotate(direction) · scale(1, −1, −1) · translate(0, −1, 0)；不写朝向时朝上
  const shulker = SHULKER_RE.exec(name);
  if (shulker && (shulker[1] === undefined || isDye(shulker[1]))) {
    const texture = `minecraft:entity/shulker/${shulker[1] ? `shulker_${shulker[1]}` : 'shulker'}`;
    const matrix = mul(T(0.5, 0.5, 0.5), S(0.9995, 0.9995, 0.9995), directionRotation(props.facing ?? 'up'), S(1, -1, -1), T(0, -1, 0), PX());
    return { def: ALL_ENTITY_MODELS['minecraft:shulker_box']!, texture, matrix, controls: { open: 0 } };
  }
  // 床：translation(0, 0.5625, 0) · rotate(X 90°) · rotateAround(Z, 180° + facing.toYRot) 绕 (0.5, 0.5, 0.5)
  const bed = BED_RE.exec(name);
  if (bed && isDye(bed[1])) {
    const def = BLOCK_ENTITY_MODELS[props.part === 'foot' ? 'bed_foot' : 'bed_head']!;
    const matrix = mul(T(0, 0.5625, 0), RX(Math.PI / 2), around(RZ((180 + (Y_ROT[facing] ?? 0)) * D), 0.5, 0.5, 0.5), PX());
    return { def, texture: `minecraft:entity/bed/${bed[1]}`, matrix };
  }
  // 旗帜：translation(0.5, 0, 0.5) · rotate(Y, −angle) · scale(2/3, −2/3, −2/3)；插地的 angle = rotation × 22.5°，挂墙的 = facing.toYRot
  const banner = BANNER_RE.exec(name);
  if (banner && isDye(banner[1])) {
    const wall = banner[2] !== undefined;
    const angle = wall ? (Y_ROT[facing] ?? 0) : Number(props.rotation ?? 0) * 22.5;
    const s = 2 / 3;
    const def = BLOCK_ENTITY_MODELS[wall ? 'wall_banner' : 'banner']!;
    return {
      def,
      texture: def.variants.default!,
      matrix: mul(T(0.5, 0, 0.5), RY(-angle * D), S(s, -s, -s), PX()),
      controls: { phase: 0 },
      // 图案 base 在旗面范围里全不透明，盖住 banner_base：旗面只画一遍染了底色的 base
      override: { part: 'flag', texture: 'minecraft:entity/banner/base', tint: hexRgb(DYE_TEXTURE_COLOR[banner[1]]) },
      // 方块实体数据里的图案：叠在旗面上（第一层底色已经由 override 画了）
      ...(data?.kind === 'banner' ? { layers: bannerLayers(banner[1], data.patterns, !wall).slice(1), layerOffset: 1 / 256 } : {}),
    };
  }
  // 潮涌核心（没激活）：translate(0.5, 0.5, 0.5)
  if (name === 'conduit') return { def: MORE_BLOCK_ENTITY_MODELS.conduit, texture: MORE_BLOCK_ENTITY_MODELS.conduit.variants.default!, matrix: mul(T(0.5, 0.5, 0.5), PX()) };
  // 饰纹陶罐：rotateAround(Y, 180° − facing.toYRot) 绕 (0.5, 0.5, 0.5)；四面是素面（陶片在方块实体数据里）
  if (name === 'decorated_pot') {
    const def = MORE_BLOCK_ENTITY_MODELS.decorated_pot;
    // 陶片按 back、left、right、front 的顺序（方块实体数据），没有时是素面
    const sides: Partial<Record<DecoratedPotSide, string>> = {};
    if (data?.kind === 'decorated_pot')
      (['back', 'left', 'right', 'front'] as const).forEach((side, i) => {
        const p = sherdPattern(data.sherds[i] ?? '');
        if (p) sides[side] = p;
      });
    return { def, texture: def.variants.default!, matrix: mul(around(RY((180 - (Y_ROT[facing] ?? 0)) * D), 0.5, 0.5, 0.5), PX()), layers: decoratedPotLayers(sides) };
  }
  // 附魔台的书（EnchantTableRenderer）：translate(0.5, 0.75 + 0.1, 0.5) · rotate(Y, −rot) · rotate(Z, 80°)。
  // 静止的样子：没有玩家在旁边，合着（open 0）、rot 0、不上下浮；翻页进度按 flip 0 算是 0.1、0.9
  if (name === 'enchanting_table')
    return { def: MORE_BLOCK_ENTITY_MODELS.book, texture: MORE_BLOCK_ENTITY_MODELS.book.variants.default!, matrix: mul(T(0.5, 0.85, 0.5), RZ(80 * D), PX()), controls: { open: 0, flip1: 0.1, flip2: 0.9 } };
  // 讲台上的书（LecternRenderer，has_book 时）：translate(0.5, 1.0625, 0.5) · rotate(Y, −facing.clockWise.toYRot) · rotate(Z, 67.5°) · translate(0, −0.125, 0)；
  // 书的样子固定：open (sin 0 × 0.1 + 1.25) × 1.2 = 1.5，翻页 0.1、0.9
  if (name === 'lectern') {
    if (props.has_book !== 'true') return null;
    const yRot = Y_ROT[CLOCKWISE[facing] ?? 'east'] ?? 0;
    return { def: MORE_BLOCK_ENTITY_MODELS.book, texture: MORE_BLOCK_ENTITY_MODELS.book.variants.default!, matrix: mul(T(0.5, 1.0625, 0.5), RY(-yRot * D), RZ(67.5 * D), T(0, -0.125, 0), PX()), controls: { open: 1.5, flip1: 0.1, flip2: 0.9 } };
  }
  // 刷怪笼、试炼刷怪笼里的生物（SpawnerRenderer.submitEntityInSpawner）：translate(0.5, 0.4, 0.5) · rotate(Y, spin) · translate(0, −0.2, 0) · rotate(X, −30°) · scale(s)，
  // s = 0.53125，碰撞箱的宽、高较大的一边超过 1 时再除以它（TrialSpawnerRenderer.extractSpawnerData）。静止的样子：spin 0
  if ((name === 'spawner' || name === 'trial_spawner') && data?.kind === 'spawner') return spawnerMob(data.entity);
  // 钟的钟身：不变换（架子是方块模型）
  if (name === 'bell') return { def: MORE_BLOCK_ENTITY_MODELS.bell, texture: MORE_BLOCK_ENTITY_MODELS.bell.variants.default!, matrix: PX() };
  // 铜傀儡雕像：translation(0.5, 0, 0.5) · rotate(Y, −opposite.toYRot)，模型的根绕 z 转半圈（在模型数据里）
  const statue = STATUE_RE.exec(name);
  if (statue) {
    const pose = (COPPER_GOLEM_POSES as readonly string[]).includes(props.copper_golem_pose ?? '') ? (props.copper_golem_pose as CopperGolemPose) : 'standing';
    const texture = COPPER_GOLEM_TEXTURES[(statue[1] ?? 'unaffected') as keyof typeof COPPER_GOLEM_TEXTURES];
    return { def: copperGolemStatue(pose), texture, matrix: mul(T(0.5, 0, 0.5), RY(-(Y_ROT[OPPOSITE[facing] ?? 'south'] ?? 0) * D), PX()) };
  }
  // 告示牌（StandingSignRenderer）：translate(0.5, 0.5, 0.5) · rotate(Y, −angle) [挂墙的再 translate(0, −0.3125, −0.4375)] · scale(2/3, −2/3, −2/3)；
  // 悬挂的（HangingSignRenderer）：translation(0.5, 0.9375, 0.5) · rotate(Y, −angle) · translate(0, −0.3125, 0) · scale(1, −1, −1)。
  // 插地、吊顶的 angle = rotation × 22.5°，挂墙的 = facing.toYRot。文字另画（signText）
  const signName = SIGN_RE.exec(name);
  if (signName && (SIGN_WOODS as readonly string[]).includes(signName[1]!)) {
    const [, wood, wall, hanging] = signName;
    const angle = wall ? (Y_ROT[facing] ?? 0) : Number(props.rotation ?? 0) * 22.5;
    if (hanging) {
      const def = SIGN_MODELS[wall ? 'hanging_wall' : props.attached === 'true' ? 'hanging_ceiling_middle' : 'hanging_ceiling'];
      return { def, texture: `minecraft:entity/signs/hanging/${wood}`, matrix: mul(T(0.5, 0.9375, 0.5), RY(-angle * D), T(0, -0.3125, 0), S(1, -1, -1), PX()) };
    }
    const s = 2 / 3;
    return { def: SIGN_MODELS[wall ? 'wall' : 'standing'], texture: `minecraft:entity/signs/${wood}`, matrix: mul(T(0.5, 0.5, 0.5), RY(-angle * D), wall ? T(0, -0.3125, -0.4375) : M(), S(s, -s, -s), PX()) };
  }
  // 头颅：插地的 translation(0.5, 0, 0.5) · rotate(Y, −rotation × 22.5°) · scale(−1, −1, 1)；
  // 挂墙的 translation(0.5 − stepX/4, 0.25, 0.5 − stepZ/4) · rotate(Y, −opposite.toYRot) · scale(−1, −1, 1)
  const head = HEAD_RE.exec(name);
  if (head) {
    const def = SKULL_MODELS[`minecraft:${head[1]}_${head[3]}`];
    if (!def) return null;
    let matrix: THREE.Matrix4;
    if (head[2]) {
      const [sx, sz] = STEP[facing] ?? [0, -1];
      matrix = mul(T(0.5 - sx * 0.25, 0.25, 0.5 - sz * 0.25), RY(-(Y_ROT[OPPOSITE[facing] ?? 'south'] ?? 0) * D), S(-1, -1, 1), PX());
    } else matrix = mul(T(0.5, 0, 0.5), RY(-Number(props.rotation ?? 0) * 22.5 * D), S(-1, -1, 1), PX());
    return { def, texture: def.variants.default!, matrix, controls: { animation: 0 } };
  }
  return null;
}

/** 告示牌的种类和转角（文字的变换要用）；不是原版的告示牌时为 null */
export function signPlacement(state: string): { hanging: boolean; wall: boolean; angle: number } | null {
  const parsed = parseBlockState(state);
  const m = parsed ? SIGN_RE.exec(parsed.name.replace(/^minecraft:/, '')) : null;
  if (!parsed || !m || !parsed.name.startsWith('minecraft:') || !(SIGN_WOODS as readonly string[]).includes(m[1]!)) return null;
  const wall = m[2] !== undefined;
  return { hanging: m[3] !== undefined, wall, angle: wall ? (Y_ROT[parsed.props.facing ?? 'north'] ?? 0) : Number(parsed.props.rotation ?? 0) * 22.5 };
}

/** 法线 → 最接近的面方向（面明暗按它取） */
function dirOf(n: THREE.Vector3): Face {
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  if (ay >= ax && ay >= az) return n.y >= 0 ? 'up' : 'down';
  if (ax >= az) return n.x >= 0 ? 'east' : 'west';
  return n.z >= 0 ? 'south' : 'north';
}

const DUMMY = new THREE.DataTexture(new Uint8Array(4), 1, 1);

function modelQuads(p: Placed, only?: (part: string) => boolean): BakedQuad[] {
  // 每层一张占位贴图，画完按材质上的贴图认出是哪一层
  const layerTex = (p.layers ?? []).map((layer) => ({ layer, texture: new THREE.DataTexture(new Uint8Array(4), 1, 1) }));
  const byTexture = new Map<THREE.Texture, { id: string; tint: [number, number, number] | null; k: number }>(layerTex.map((l, k) => [l.texture, { id: l.layer.texture as string, tint: l.layer.tint ? hexRgb(l.layer.tint) : null, k: k + 1 }]));
  const model = createEntityModel(p.def, DUMMY, { matrix: p.matrix, layers: layerTex, ...(p.variant ? { variant: p.variant } : {}) });
  model.setPose({ controls: p.controls ?? {} });
  model.object.updateMatrixWorld(true);
  const flag = p.override ? model.parts.get(p.override.part) : undefined;
  const out: BakedQuad[] = [];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const normal = new THREE.Matrix3();
  model.object.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (only && !only([...model.parts].find(([, part]) => part === o.parent)?.[0] ?? '')) return;
    const geom = o.geometry as THREE.BufferGeometry;
    const pos = geom.getAttribute('position');
    const uv = geom.getAttribute('uv');
    const nor = geom.getAttribute('normal');
    if (!pos || !uv || !nor) return;
    normal.getNormalMatrix(o.matrixWorld);
    const material = o.material as THREE.Material;
    const map = material instanceof THREE.ShaderMaterial ? (material.uniforms.map?.value as THREE.Texture | undefined) : (material as THREE.MeshBasicMaterial).map;
    const layer = map ? byTexture.get(map) : undefined;
    // 旗面：整个部件换成染了底色的 base（叠的层不算）
    const own = !layer && flag !== undefined && o.parent === flag;
    for (let base = 0; base + 3 < pos.count; base += 4) {
      const corners: [number, number, number][] = [];
      const uvs: [number, number][] = [];
      for (let i = 0; i < 4; i++) {
        v.fromBufferAttribute(pos, base + i).applyMatrix4(o.matrixWorld);
        corners.push([v.x, v.y, v.z]);
        uvs.push([uv.getX(base + i), uv.getY(base + i)]);
      }
      n.fromBufferAttribute(nor, base).applyMatrix3(normal).normalize();
      const push = layer && p.layerOffset ? layer.k * p.layerOffset : 0;
      if (push) for (const c of corners) for (let k = 0; k < 3; k++) c[k]! += n.getComponent(k) * push;
      // 网格按 (0, 1, 2)、(0, 2, 3) 画、只画正面：转完以后要逆时针朝外，不是就倒过来
      e1.set(...corners[1]!).sub(v.set(...corners[0]!));
      e2.set(...corners[2]!).sub(v);
      if (e1.cross(e2).dot(n) < 0) {
        corners.reverse();
        uvs.reverse();
      }
      out.push({
        pos: corners.flat(),
        uv: uvs.flat(),
        texture: layer ? layer.id : own ? p.override!.texture : p.texture,
        cull: null,
        dir: dirOf(n),
        tint: layer ? layer.tint : own ? p.override!.tint : null,
        shade: true,
      });
    }
  });
  model.dispose();
  for (const l of layerTex) l.texture.dispose();
  return out;
}

/** 碰撞箱宽、高较大的一边超过 1 的生物（游戏 EntityType 的 sized，26.1.2）；别的都按不超过 1 算 */
const MOB_EXTENT: Readonly<Record<string, number>> = {
  zombie: 1.95, skeleton: 1.99, creeper: 1.7, spider: 1.4, cow: 1.4, sheep: 1.3, villager: 1.95, enderman: 2.9, blaze: 1.8, ghast: 4, witch: 1.95,
  pillager: 1.95, iron_golem: 2.7, horse: 1.6, wither: 3.5, elder_guardian: 1.9975, warden: 2.9, ender_dragon: 16, drowned: 1.95, stray: 1.99, husk: 1.95, wither_skeleton: 2.4, bogged: 1.99, breeze: 1.77, zombie_villager: 1.95, mooshroom: 1.4, giant: 12, illusioner: 1.95, parched: 1.99, creaking: 2.7, happy_ghast: 4, strider: 1.7, sniffer: 1.9, camel_husk: 2.375, camel: 2.375, zombie_horse: 1.6, skeleton_horse: 1.6, mule: 1.6, donkey: 1.5, wandering_trader: 1.95, snow_golem: 1.9, turtle: 1.2, polar_bear: 1.4, panda: 1.3, goat: 1.3, trader_llama: 1.87, llama: 1.87, ravager: 2.2, evoker: 1.95, vindicator: 1.95, zoglin: 1.4, hoglin: 1.4, piglin_brute: 1.95, zombified_piglin: 1.95, piglin: 1.95,
};

/** 刷怪笼里的生物：有模型的（实体坐标的模型）才画；第一个变种（史莱姆是最小的），发光的眼睛那种层不画（不是普通的面） */
/** 刷怪笼、试炼刷怪笼里展示的生物：模型、变种、模型像素 → 方块格的放法；没有模型的返回 null */
export function spawnerMob(entity: string): Placed | null {
  const id = entity.includes(':') ? entity : `minecraft:${entity}`;
  const def = ALL_ENTITY_MODELS[id];
  if (!def || def.space.kind !== 'entity' || def.patterns) return null;
  const variant = Object.keys(def.variants)[0]!;
  const extent = MOB_EXTENT[id.replace(/^minecraft:/, '')] ?? 1;
  const s = 0.53125 / Math.max(1, extent);
  // createEntityModel 把变种的整体缩放（史莱姆的大小）乘在最外面：这里换到模型里面
  const vs = def.variantScale?.[variant] ?? 1;
  const layers = (def.layers ?? []).flatMap((layer): ModelLayer[] => {
    if (layer.kind === 'eyes' || layer.kind === 'emissive' || layer.opacity) return [];
    const texture = layerTexture(layer, variant);
    return texture ? [{ ...layer, texture }] : [];
  });
  return {
    def,
    texture: def.variants[variant]!,
    variant,
    matrix: mul(S(1 / vs, 1 / vs, 1 / vs), T(0.5, 0.4, 0.5), T(0, -0.2, 0), RX(-30 * D), S(s, s, s), modelMatrix(def.space), S(vs, vs, vs)),
    layers,
  };
}

/** 能打开的方块实体拆成不动的和会动的两部分；at(k) 是打开到 k（0 合着、1 全开，可以稍微过头）时会动部分在方块内坐标里的变换 */
export interface OpeningQuads {
  still: BakedQuad[];
  moving: BakedQuad[];
  at(k: number): THREE.Matrix4;
}

/**
 * 箱子（含大箱子的一半）和潜影盒：盖子绕后边转 90°；壳往上升半格、同时转 270°（同 entity-models.ts 的 apply）。
 * 箱盖的角度和 k 成正比：快慢由关键帧的缓动定，不再套一层游戏的缓动。不是这两种时为 null
 */
export function blockEntityOpening(state: string): OpeningQuads | null {
  const parsed = parseBlockState(state);
  const name = parsed?.name.replace(/^minecraft:/, '') ?? '';
  const shell = SHULKER_RE.test(name);
  if (!parsed || (!shell && !/(^|_)chest$/.test(name))) return null;
  const placed = place(name, parsed.props);
  if (!placed) return null;
  const { matrix } = placed;
  const back = matrix.clone().invert();
  const lid = (part: string) => part === 'lid' || part === 'lock';
  const at = shell
    ? (k: number) => mul(matrix, T(0, 24 - k * 8, 0), RY(270 * k * D), T(0, -24, 0), back)
    : (k: number) => mul(matrix, T(0, 9, 1), RX((-k * Math.PI) / 2), T(0, -9, -1), back);
  return { still: modelQuads(placed, (part) => !lid(part)), moving: modelQuads(placed, lid), at };
}

const cache = new Map<string, BakedQuad[] | null>();

/**
 * 一个方块状态（minecraft:chest[facing=east,type=left]）画成的面，data 是这一格的方块实体数据（旗帜图案、陶片）；
 * 不是这几种方块实体时为 null。结果按（状态、数据）缓存
 */
export function blockEntityQuads(state: string, data?: DrawnBlockEntity): BakedQuad[] | null {
  const key = data ? `${state}|${JSON.stringify(data)}` : state;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const parsed = parseBlockState(state);
  const placed = parsed ? place(parsed.name.replace(/^minecraft:/, ''), parsed.props, data) : null;
  const quads = placed ? modelQuads(placed) : null;
  if (cache.size > 4096) cache.clear();
  cache.set(key, quads);
  return quads;
}

/**
 * 烘焙结果里的方块实体（宿主按“不画”或“近似画法”给的）换成实体模型摊成的面。
 * 宿主不知道实体模型：Worker 收到载荷、校验完以后统一换
 */
export function withBlockEntities(baked: readonly (BakedBlock | null)[]): (BakedBlock | null)[] {
  return baked.map((b) => {
    if (!b || (b.fallback !== 'hidden' && b.fallback !== 'entity')) return b;
    const quads = blockEntityQuads(b.state);
    if (!quads) return b;
    // 方块模型有面的（钟的架子）：实体模型的面加在后面
    if (b.parts.length > 0) return { ...b, parts: [...b.parts, { choices: [{ weight: 1, quads }] }] };
    return { ...b, parts: [{ choices: [{ weight: 1, quads }] }], fullFaces: 0, fallback: 'entity', render: null };
  });
}

/**
 * 带方块实体数据的格子（旗帜有图案、陶罐有陶片）：格子下标 → 这一格自己的烘焙结果，代替调色板那一项。
 * baked 是 withBlockEntities 换过的；同样的（状态、数据）共用一个对象。画面用不上的数据、数据和方块对不上的跳过
 */
export function blockEntityCells(grid: { blocks: ArrayLike<number> }, baked: readonly (BakedBlock | null)[], entries: readonly { index: number; data: BlockEntityData }[]): Map<number, BakedBlock> {
  const cells = new Map<number, BakedBlock>();
  const shared = new Map<string, BakedBlock | null>();
  for (const entry of entries) {
    const index = entry.index;
    const data = drawnBlockEntity(entry.data);
    if (!data) continue;
    const b = baked[grid.blocks[index] ?? 0];
    if (!b || b.fallback !== 'entity' || b.parts.length === 0) continue;
    const key = `${b.state}|${JSON.stringify(data)}`;
    let cell = shared.get(key);
    if (cell === undefined) {
      const quads = blockEntityQuads(b.state, data);
      // 没有数据时也画实体模型的（钟、旗帜）：它是最后一个部件，换成带数据的；没有数据时不画的（刷怪笼里的生物）：加在后面
      const keep = blockEntityQuads(b.state) ? b.parts.slice(0, -1) : b.parts;
      cell = quads ? { ...b, parts: [...keep, { choices: [{ weight: 1, quads }] }] } : null;
      shared.set(key, cell);
    }
    if (cell) cells.set(index, cell);
  }
  return cells;
}
