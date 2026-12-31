// ctx.resources.entity()（F5，docs/decisions.md“生物和方块实体模型的接口”）：按 entity-models.ts 的数据建模型，
// 贴图运行时从资源栈取，明暗和玩家模型一样（游戏世界里实体的两盏光）。画面只由模板给的姿势决定。
import { createAnchors } from './anchor';
import { fallMatrix, hurtAlpha } from './fall';
import { applySwings } from './swing';
import { markLayer } from './shaders/scene';
import type { ItemModelPart } from '@allay/assets';
import type { EntityHandle, EntityOptions, EntityPose } from '@allay/template-sdk';
import { groupLines } from './look-lines';
import { registerLit } from './lighting';
import * as THREE from 'three';
import { markPaintable } from './paint';
import { boxesGeometry, buildBoxModel } from './box-model';
import type { GlintClock } from './glint';
import { addLimbBends, setHandGrip } from './limb-bend';
import { attachHeldItems, checkHeldItems, heldItemId, splitHeadItem, syncHandSlots, type HandSlot, type HeadItemSource, type HeldItemSource } from './held-items';
import { ALL_ENTITY_MODELS, babyModelDef, olderModelDef, MAX_ENTITY_COPIES, type PoseOp, type RootOp, bannerLayers, BLOCK_ENTITY_MODELS, COPPER_GOLEM_POSES, COPPER_GOLEM_TEXTURES, copperGolemStatue, decoratedPotLayers, DYE_COLORS, MORE_BLOCK_ENTITY_MODELS, patternLayers, type CopperGolemPose, type CarryOp, SKULL_MODELS, type BannerLayer, type DyeColorName, type EntityModelDef, type ModelLayer, type ModelSpace, type PartState } from './entity-models';
import { WHITE_TEXTURE } from './object-models';
import { attachArmor, mobArmorBoxes, srgb } from './player-armor';
import { createEntityMaterial, LEVEL_LIGHTS, loadSkin, setEntityLights } from './player-model';

type TextureSource = { texture(id: string, warn: (m: string) => void, optional: boolean): Promise<THREE.Texture | null>; glintOffset?: GlintClock['glintOffset'] };
/** 方块模型（中心在原点、边长 1，同 ctx.resources.block().single()）；取不到时 null */
export type BlockSource = (id: string) => Promise<THREE.Object3D | null>;

/** EntityModelDef.blocks 的放法：模型像素里的矩阵（先放大 16 倍，格 → 像素，再按 PoseStack 的顺序右乘） */
export function poseOpsMatrix(ops: readonly PoseOp[]): THREE.Matrix4 {
  const m = new THREE.Matrix4().makeScale(16, 16, 16);
  for (const op of ops) {
    if ('t' in op) m.multiply(new THREE.Matrix4().makeTranslation(op.t[0], op.t[1], op.t[2]));
    else if ('ry' in op) m.multiply(new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(op.ry)));
    else m.multiply(new THREE.Matrix4().makeScale(op.s[0], op.s[1], op.s[2]));
  }
  return m;
}

/**
 * EntityModelDef.rootPose 的矩阵（实体坐标：格、y 朝上、正面朝 +z）。游戏那时的坐标正面朝 −z（身体朝向转了 180° − bodyRot），
 * 所以按游戏的写法乘完再前后各绕 y 转半圈换过来
 */
export function rootOpsMatrix(ops: readonly RootOp[]): THREE.Matrix4 {
  const rad = THREE.MathUtils.degToRad;
  const half = new THREE.Matrix4().makeRotationY(Math.PI);
  const m = new THREE.Matrix4();
  for (const op of ops) {
    if ('t' in op) m.multiply(new THREE.Matrix4().makeTranslation(op.t[0], op.t[1], op.t[2]));
    else if ('rx' in op) m.multiply(new THREE.Matrix4().makeRotationX(rad(op.rx)));
    else if ('ry' in op) m.multiply(new THREE.Matrix4().makeRotationY(rad(op.ry)));
    else if ('rz' in op) m.multiply(new THREE.Matrix4().makeRotationZ(rad(op.rz)));
    else m.multiply(new THREE.Matrix4().makeScale(op.s, op.s, op.s));
  }
  return half.clone().multiply(m).multiply(half);
}

/** 模型空间（像素）→ 实体坐标（格，底面中心在原点，y 朝上，正面朝 +z） */
export function modelMatrix(space: ModelSpace): THREE.Matrix4 {
  const px = new THREE.Matrix4().makeScale(1 / 16, 1 / 16, 1 / 16);
  switch (space.kind) {
    case 'entity': {
      const s = space.scale ?? 1;
      // 绕 x 转半圈（y 朝下 → 朝上，正面 −z → +z），缩放，脚底 y = 24 像素（再加 0.001 格）落到原点
      return new THREE.Matrix4()
        .makeTranslation(...(space.offset ?? [0, 0, 0]))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI))
        .multiply(new THREE.Matrix4().makeScale(s, s, s))
        .multiply(new THREE.Matrix4().makeTranslation(0, -1.501, 0))
        .multiply(px);
    }
    case 'block-up':
      return new THREE.Matrix4().makeTranslation(-(space.width ?? 1) / 2, 0, -0.5).multiply(px);
    case 'raw':
      return px;
    case 'skull': {
      // 绕 x 转半圈：y 朝下 → 朝上，正面 −z → +z，底面 y = 0 不动；再整体缩放、挪
      const s = space.scale ?? 1;
      return new THREE.Matrix4()
        .makeTranslation(...(space.offset ?? [0, 0, 0]))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI))
        .multiply(new THREE.Matrix4().makeScale(s, s, s))
        .multiply(px);
    }
    case 'block-down':
      // 底面 y = 24 像素落到原点，y 和 z 翻过来
      return new THREE.Matrix4().makeScale(1, -1, -1).multiply(new THREE.Matrix4().makeTranslation(0, -1.5, 0)).multiply(px);
  }
}

export interface EntityModel {
  def: EntityModelDef;
  object: THREE.Group;
  /** 模型像素坐标的根（部件的父节点） */
  root: THREE.Object3D;
  parts: ReadonlyMap<string, THREE.Group>;
  setPose(pose: EntityPose): void;
  dispose(): void;
}

/** 一层的材质：cutout 和本体一样（可染色）；translucent 半透明；eyes 不受光、加法混合。index 是第几层（从 0 起） */
function layerMaterial(layer: ModelLayer, texture: THREE.Texture, color: string | undefined, index: number): THREE.Material {
  if (layer.kind === 'eyes')
    return registerLit(new THREE.MeshBasicMaterial({ map: texture, color: new THREE.Color().setRGB(...srgb(layer.tint ?? '#FFFFFF'), THREE.SRGBColorSpace), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), { kind: 'unlit' });
  if (layer.kind === 'emissive') return registerLit(new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide }), { kind: 'unlit', over: index + 1 });
  const m = createEntityMaterial(texture);
  setEntityLights(m, LEVEL_LIGHTS[0], LEVEL_LIGHTS[1]);
  if (layer.tint) (m.uniforms.tint!.value as THREE.Vector3).set(...srgb(color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : layer.tint));
  if (layer.kind === 'translucent') {
    m.transparent = true;
    m.depthWrite = false;
  }
  return m;
}

/** 这个变种的这一层用哪张贴图（没有时不画） */
export function layerTexture(layer: ModelLayer, variant: string): string | null {
  return typeof layer.texture === 'string' ? layer.texture : (layer.texture[variant] ?? null);
}

/** EntityModelDef.carry 的变换（像素，按顺序右乘） */
export function carryMatrix(ops: readonly CarryOp[]): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const step = new THREE.Matrix4();
  for (const op of ops) {
    if ('t' in op) step.makeTranslation(op.t[0], op.t[1], op.t[2]);
    else if ('rx' in op) step.makeRotationX(op.rx);
    else if ('ry' in op) step.makeRotationY(op.ry);
    else step.makeRotationZ(op.rz);
    m.multiply(step);
  }
  return m;
}

/** 用一张贴图（和各层的贴图）建一个实体模型 */
export function createEntityModel(
  def: EntityModelDef,
  texture: THREE.Texture,
  opts: {
    baby?: boolean;
    variant?: string;
    color?: string;
    layers?: readonly { layer: ModelLayer; texture: THREE.Texture }[];
    /** 本体的贴图 ID：编辑器能在它上面画 */
    paint?: string;
    /** 模型像素 → 外面的坐标，代替 def.space 的放法（物品里的头颅按物品定义的 transformation 放） */
    matrix?: THREE.Matrix4;
    /** 光（不写是世界里的光 LEVEL_LIGHTS） */
    lights?: readonly [readonly [number, number, number], readonly [number, number, number]];
    /** 控制量的默认值，盖过 def.controls（骷髅拿着弓时 bow = 1）；pose.controls 写了的仍以写的为准 */
    controlDefaults?: Readonly<Record<string, number>>;
    /** 每次 setPose 摆好以后调用（控制量是合并后的） */
    onPose?(controls: Readonly<Record<string, number>>): void;
  } = {},
): EntityModel {
  const lights = opts.lights ?? LEVEL_LIGHTS;
  const material = createEntityMaterial(texture);
  if (opts.paint !== undefined) markPaintable(material, opts.paint);
  setEntityLights(material, lights[0], lights[1]);
  const built = buildBoxModel(def.variantParts?.[opts.variant ?? ''] ?? def.parts, def.texSize, material);
  const materials: THREE.Material[] = [material];
  const faded: { layer: ModelLayer; material: THREE.Material }[] = [];
  // 按控制量染色的（热带鱼）：本体和 tintOf 的层
  const tinted: { of: (c: Readonly<Record<string, number>>) => string; material: THREE.ShaderMaterial | THREE.MeshBasicMaterial }[] = def.tint ? [{ of: def.tint.bind(def), material }] : [];
  // 滚动的层用一份自己的贴图（同一张图，按重复取样）：着色器材质改 uvOffset，别的改贴图的 offset
  const scrolled: { scroll: NonNullable<ModelLayer['scroll']>; texture: THREE.Texture; material: THREE.Material }[] = [];
  for (const [index, { layer, texture: shared }] of (opts.layers ?? []).entries()) {
    let tex = shared;
    if (layer.scroll) {
      tex = shared.clone();
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.needsUpdate = true;
    }
    const m = layerMaterial(layer, tex, opts.color, index);
    const id = layerTexture(layer, opts.variant ?? '');
    // 滚动的层是贴图的副本，画上去对不准
    if (opts.paint !== undefined && id !== null && !layer.scroll) markPaintable(m, id);
    if (layer.scroll) scrolled.push({ scroll: layer.scroll, texture: tex, material: m });
    if (m instanceof THREE.ShaderMaterial) setEntityLights(m, lights[0], lights[1]);
    materials.push(m);
    groupLines(material, m);
    if (layer.opacity) faded.push({ layer, material: m });
    if (layer.tintOf && (m instanceof THREE.ShaderMaterial || m instanceof THREE.MeshBasicMaterial)) tinted.push({ of: layer.tintOf.bind(layer), material: m });
    for (const [name, boxes] of Object.entries(layer.boxes)) {
      const g = boxesGeometry(boxes, layer.texSize[0], layer.texSize[1]);
      const part = built.parts.get(name);
      if (!g || !part) continue;
      built.geometries.push(g);
      const mesh = new THREE.Mesh(g, m);
      // 同形叠着的几层按顺序画（村民：衣服、职业、等级徽章），透明的几层最后画
      mesh.renderOrder = (layer.kind === 'translucent' || layer.kind === 'eyes' || layer.kind === 'emissive' ? 100 : 1) + index;
      part.add(mesh);
    }
  }
  const model = new THREE.Group();
  model.matrixAutoUpdate = false;
  const upright = (opts.matrix ?? modelMatrix(def.space)).clone();
  model.matrix.copy(upright);
  model.matrixWorldNeedsUpdate = true;
  model.add(built.root);
  const object = new THREE.Group();
  object.name = def.id;
  // 幼年没有专门模型的（EntityModelDef.baby）：整体缩小一半；有的由 createEntityHandle 换成幼年的定义、这里不缩
  object.scale.setScalar((opts.baby ? 0.5 : 1) * (def.variantScale?.[opts.variant ?? ''] ?? 1));
  // 有渲染器整体变换的生物（熊猫坐、打滚……）：在身体朝向和模型之间多一层
  const rootPose = def.rootPose;
  const rootGroup = rootPose ? new THREE.Group() : null;
  if (rootGroup) {
    rootGroup.name = 'root_pose';
    rootGroup.matrixAutoUpdate = false;
    rootGroup.add(model);
  }
  const body = rootGroup ?? model;
  // 画几份的（幻术师的分身）：每份一个不随朝向转的挪动，第一份是模型本身，其余是复制（几何、材质共用），姿势在 setPose 里同步
  const copySlots: THREE.Group[] = [];
  const copyPairs: [THREE.Object3D, THREE.Object3D][] = [];
  if (def.copies) {
    for (let i = 0; i < MAX_ENTITY_COPIES; i++) {
      const slot = new THREE.Group();
      slot.name = `copy${i}`;
      if (i === 0) slot.add(body);
      else {
        const twin = body.clone(true);
        slot.add(twin);
        const a: THREE.Object3D[] = [];
        const b: THREE.Object3D[] = [];
        body.traverse((o) => a.push(o));
        twin.traverse((o) => b.push(o));
        for (const [k, o] of a.entries()) copyPairs.push([o, b[k]!]);
      }
      copySlots.push(slot);
      object.add(slot);
    }
  } else object.add(body);
  const pivots = new Map<string, THREE.Vector3>();
  for (const [name, g] of built.parts) pivots.set(name, g.position.clone());
  // 初始的缩放（ModelPart.scale，等比）：关键帧的缩放通道在这上面加
  const scales = new Map<string, number>();
  for (const [name, g] of built.parts) scales.set(name, g.scale.x);
  const rad = THREE.MathUtils.degToRad;
  const overlays = materials.flatMap((m) => (m instanceof THREE.ShaderMaterial ? [m.uniforms.overlay!.value as THREE.Vector4] : []));
  const setPose = (pose: EntityPose) => {
    const controls: Record<string, number> = { ...def.controls };
    for (const [k, v] of Object.entries(opts.controlDefaults ?? {})) if (k in controls && Number.isFinite(v)) controls[k] = v;
    for (const [k, v] of Object.entries(pose.controls ?? {})) if (k in controls && typeof v === 'number' && Number.isFinite(v)) controls[k] = v;
    const state: Record<string, PartState> = {};
    for (const [name] of built.parts) {
      const r = built.rest.get(name)!;
      const p = pivots.get(name)!;
      const k = scales.get(name)!;
      state[name] = { rotation: [r[0], r[1], r[2]], position: [p.x, p.y, p.z], scale: [k, k, k] };
    }
    def.apply?.(controls, state);
    if (rootGroup && rootPose) {
      rootGroup.matrix.copy(rootOpsMatrix(rootPose(controls)));
      rootGroup.matrixWorldNeedsUpdate = true;
    }
    // 倒下：在朝向之内、渲染器的整体变换之外
    const fallen = fallMatrix(pose.fall);
    if (!rootGroup) model.matrix.copy(upright);
    if (fallen) body.matrix.premultiply(fallen);
    body.matrixWorldNeedsUpdate = true;
    for (const s of scrolled) {
      const t = controls[s.scroll.control] ?? 0;
      // 游戏的 v 朝下，three 的 uv 在 boxesGeometry 里是 1 − v，所以 v 取反
      const u = (t * s.scroll.u) % 1;
      const v = -((t * s.scroll.v) % 1);
      if (s.material instanceof THREE.ShaderMaterial) (s.material.uniforms.uvOffset!.value as THREE.Vector2).set(u, v);
      else s.texture.offset.set(u, v);
    }
    for (const t of tinted) {
      const c = t.of(controls);
      if (!/^#[0-9a-fA-F]{6}$/.test(c)) continue;
      if (t.material instanceof THREE.ShaderMaterial) (t.material.uniforms.tint!.value as THREE.Vector3).set(...srgb(c));
      else t.material.color.setRGB(...srgb(c), THREE.SRGBColorSpace);
    }
    for (const f of faded) {
      const o = Math.min(1, Math.max(0, f.layer.opacity!(controls)));
      f.material.opacity = o;
      f.material.visible = o > 0;
    }
    for (const [name, g] of built.parts) {
      const s = state[name]!;
      const extra = pose.parts?.[name];
      g.position.set(...s.position);
      g.visible = s.visible ?? true;
      if (s.scale) g.scale.set(...s.scale);
      for (const m of g.children) if (m instanceof THREE.Mesh) m.visible = !s.skipDraw;
      g.rotation.set(s.rotation[0] + rad(extra?.x ?? 0), s.rotation[1] + rad(extra?.y ?? 0), s.rotation[2] + rad(extra?.z ?? 0), 'ZYX');
    }
    // 游戏的 yaw 顺时针（从上往下看），three 的 rotation.y 逆时针
    object.rotation.y = -rad(pose.yaw ?? 0);
    if (def.copies) {
      const offs = def.copies(controls).slice(0, MAX_ENTITY_COPIES);
      const up = new THREE.Vector3(0, 1, 0);
      for (const [i, slot] of copySlots.entries()) {
        const o = offs[i];
        slot.visible = i === 0 || o !== undefined;
        // 挪动不随朝向转：object 绕 y 转了 −yaw，这里先反着转回来
        if (o) slot.position.set(o[0], o[1], o[2]).applyAxisAngle(up, rad(pose.yaw ?? 0));
        else slot.position.set(0, 0, 0);
      }
      for (const [a, b] of copyPairs) {
        b.position.copy(a.position);
        b.quaternion.copy(a.quaternion);
        b.scale.copy(a.scale);
        b.visible = a.visible;
        if (!a.matrixAutoUpdate) {
          b.matrix.copy(a.matrix);
          b.matrixWorldNeedsUpdate = true;
        }
      }
    }
    for (const o of overlays) o.w = hurtAlpha(pose.hurt);
    opts.onPose?.(controls);
  };
  setPose({});
  return {
    def,
    object,
    root: built.root,
    parts: built.parts,
    setPose,
    dispose() {
      for (const g of built.geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const s of scrolled) s.texture.dispose();
    },
  };
}

let white: THREE.DataTexture | null = null;
function whiteTexture(): THREE.DataTexture {
  if (!white) {
    white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.colorSpace = THREE.SRGBColorSpace;
    white.needsUpdate = true;
  }
  return white;
}

/** 贴图上的一点（0–1，v 朝下）是不是不透明 */
function opaqueAt(texture: THREE.Texture, [u, v]: readonly [number, number]): boolean {
  const { width, height, data } = texture.image as { width: number; height: number; data: Uint8Array };
  const y = Math.floor(v * height);
  return data[((texture.flipY ? y : height - 1 - y) * width + Math.floor(u * width)) * 4 + 3]! > 0;
}

/** 模板的 ctx.resources.entity：不认识的 id 或变种装载失败（可选的返回 null）；贴图取不到时占位贴图加警告（可选的返回 null） */
export async function createEntityHandle(
  resources: TextureSource,
  id: string,
  opts: EntityOptions | undefined,
  warn: (m: string) => void,
  blocks?: BlockSource,
  held?: HeldItemSource,
  headItems?: HeadItemSource,
): Promise<EntityHandle | null> {
  const optional = opts?.optional === true;
  const adult = ALL_ENTITY_MODELS[id];
  const variants = adult ? Object.keys(adult.variants) : [];
  const variant = opts?.variant ?? variants[0];
  if (!adult || variant === undefined || !(variant in adult.variants)) {
    if (optional) return null;
    throw new Error(adult ? `unknown variant "${String(opts?.variant)}" for ${id} (${variants.join(', ')})` : `unknown entity "${id}"`);
  }
  // 幼年有专门模型的换成幼年的定义（原大小）；没有的照成年的定义、整体缩小一半。
  // 旧版本的素材里没有幼年贴图（26.1 才有），或模型整个换过（兔子）：依次用成年的、旧模型的定义，用资源栈里有贴图的第一个
  const babyDef = opts?.baby === true ? babyModelDef(adult) : null;
  const candidates = [babyDef, adult, olderModelDef(adult)].filter((d) => d !== null);
  let def = candidates[0]!;
  let texture: THREE.Texture | null = null;
  let paint: string | undefined;
  if (id === 'minecraft:player_head' && opts?.skin !== undefined)
    // 玩家头带皮肤时用皮肤（规则同 player()：皮肤库里没有了的退回默认皮肤）
    texture = (await loadSkin(resources, opts.skin, undefined, optional, warn))?.texture ?? null;
  else {
    for (const d of candidates) {
      texture = await resources.texture(d.variants[variant]!, warn, true);
      if (!texture) continue;
      paint = d.variants[variant]!;
      // 名字没变、布局是旧的（蝙蝠）：同一张贴图换旧模型
      const mark = d.older?.opaqueAt;
      def = (mark && opaqueAt(texture, mark) ? olderModelDef(d) : null) ?? d;
      break;
    }
    // 都没有：按本来该用的那一张报缺失、画占位贴图
    paint ??= def.variants[variant]!;
    texture ??= await resources.texture(paint, warn, optional);
  }
  if (!texture) return null;
  // 各层的贴图：取不到的那一层不画（本体照样有），记一条警告
  const layers: { layer: ModelLayer; texture: THREE.Texture }[] = [];
  for (const layer of def.layers ?? []) {
    const id = layerTexture(layer, variant);
    if (!id) continue;
    const tex = id === WHITE_TEXTURE ? whiteTexture() : await resources.texture(id, warn, true);
    if (tex) layers.push({ layer, texture: tex });
    else if (!optional) warn(`entity layer texture missing: ${id}`);
  }
  // 旗帜、盾牌：变种是底色时叠图案层（底色一层 + patterns），贴图取不到的那层不画
  if (def.patterns && (DYE_COLORS as readonly string[]).includes(variant)) {
    for (const layer of patternLayers(def.patterns.dir, def.patterns.boxes, variant as DyeColorName, checkPatterns(opts?.patterns, id))) {
      const tex = await resources.texture(layer.texture as string, warn, true);
      if (tex) layers.push({ layer, texture: tex });
      else if (!optional) warn(`entity layer texture missing: ${String(layer.texture)}`);
    }
  } else if (opts?.patterns !== undefined && opts.patterns.length > 0 && !optional) warn(`${id} (${variant}) has no pattern layers`);
  // 手里的东西（ItemInHandLayer）：先检查写法；骷髅主手拿弓时 bow 默认 1（端弓要 aggressive）
  const items = checkHeldItems(opts?.items);
  const holding = Boolean(items?.mainHand ?? items?.offHand);
  const slots: HandSlot[] = [];
  const hands = def.hands;
  // 嘴里、爪子里的物品跟随指定部件或模型根，每次摆好姿势后更新局部变换。
  let carried: THREE.Group | null = null;
  let carriedParts: ReadonlyMap<string, THREE.Group> = new Map();
  const controlDefaults = 'bow' in def.controls && items?.mainHand && heldItemId(items.mainHand) === 'minecraft:bow' ? { bow: 1 } : undefined;
  const model = createEntityModel(def, texture, {
    baby: opts?.baby === true && def !== babyDef,
    variant,
    ...(paint === undefined ? {} : { paint }),
    ...(opts?.color ? { color: opts.color } : {}),
    layers,
    ...(controlDefaults ? { controlDefaults } : {}),
    onPose: (c) => {
      syncHandSlots(slots, hands?.when ? hands.when(c) : true);
      if (carried && def.carry) {
        const ops = def.carry(c, (name) => {
          const g = carriedParts.get(name);
          return g ? [g.position.x, g.position.y, g.position.z] : [0, 0, 0];
        });
        carried.visible = ops !== null;
        if (ops) {
          carried.matrix.copy(carryMatrix(ops));
          // 手动更新的局部矩阵，在下一次渲染前查询世界坐标时也要生效。
          carried.matrixWorldNeedsUpdate = true;
        }
      }
    },
  });
  const anchor = createAnchors(model.object, model.parts, true);
  const blockId = def.blocks?.block[variant];
  if (def.blocks && blockId && blocks && opts?.baby !== true) {
    for (const at of def.blocks.at) {
      if (at.only && !at.only.includes(variant)) continue;
      const obj = await blocks(blockId);
      const parent = at.part ? model.parts.get(at.part) : model.root;
      if (!obj || !parent) continue;
      const g = new THREE.Group();
      g.name = `block:${blockId}`;
      g.matrixAutoUpdate = false;
      g.matrix.copy(poseOpsMatrix(at.ops));
      g.add(obj);
      parent.add(g);
    }
  }
  // 人形怪的盔甲（HumanoidArmorLayer）：写法同 player()，挂在部件上跟着动；幼年暂时也是成年的盔甲跟着整体缩小（幼年的专门模型以后补）
  // 头上戴的物品（armor.head 写 { item }，CustomHeadLayer）挂在 head 部件上；其余的照盔甲
  const { armor, headItem } = splitHeadItem(opts?.armor);
  if (headItem) {
    const headPart = model.parts.get('head');
    if (!def.head || !headPart) warn(`${id} can't wear items on its head`);
    else if (!headItems) warn('head items are not available here');
    else {
      const object = await headItems(headItem, def.head);
      if (object) headPart.add(object);
    }
  }
  if (armor && Object.values(armor).some((v) => v)) {
    const kind = def.armor;
    const body = model.parts.get('body');
    if (kind && body) await attachArmor(resources, { ...Object.fromEntries(model.parts), body }, armor, warn, (slot) => mobArmorBoxes(kind, slot));
    else warn(`${id} can't wear armor`);
  }
  if (holding && def.carry) {
    if (items?.offHand) warn(`${id} only holds items in its mouth (mainHand)`);
    const object = items?.mainHand && held ? await held(items.mainHand, def.carryAs ?? 'ground') : null;
    if (!held) warn('held items are not available here');
    if (object) {
      carried = new THREE.Group();
      carried.name = 'carry';
      carried.matrixAutoUpdate = false;
      carried.add(object);
      const anchor = def.carryPart ? model.parts.get(def.carryPart) : model.root;
      if (!anchor) throw new Error(`missing carry part for ${id}: ${def.carryPart}`);
      anchor.add(carried);
      carriedParts = model.parts;
    }
  } else if (holding) {
    if (!hands) warn(`${id} can't hold items`);
    else if (!held) warn('held items are not available here');
    else {
      const arm = (a: (typeof hands)['right']) => {
        const part = model.parts.get(a.part);
        return part ? { arm: part, ...(a.shift ? { shift: a.shift } : {}) } : undefined;
      };
      slots.push(...(await attachHeldItems(items, { right: arm(hands.right), left: arm(hands.left) }, held)));
    }
  }
  let bend: ReturnType<typeof addLimbBends> | null = null;
  if (opts?.bend === true) {
    const [rightArm, leftArm, rightLeg, leftLeg] = ['right_arm', 'left_arm', 'right_leg', 'left_leg'].map((n) => model.parts.get(n));
    if (rightArm && leftArm && rightLeg && leftLeg && !def.copies) bend = addLimbBends({ rightArm, leftArm, rightLeg, leftLeg }, model.object);
    else warn(`${id} has no elbows and knees`);
  }
  const setPose = (p: EntityPose) => {
    model.setPose(p);
    applySwings(model.object, model.parts, p.swing);
    bend?.(p.bends, p.reach);
    for (const s of slots) setHandGrip(s, s.hand, s.hand === 'right' ? p.grip?.mainHand : p.grip?.offHand);
  };
  setPose(opts?.pose ?? {});
  return {
    id,
    variant,
    object: markLayer(model.object, 'entities', id),
    parts: [...model.parts.keys()],
    controls: Object.keys(def.controls),
    setPose,
    anchor,
  };
}

/** EntityOptions.patterns：最多 16 层，图案名是小写字母、数字、下划线（可带命名空间），颜色是 16 种染料之一 */
function checkPatterns(patterns: EntityOptions['patterns'], id: string): BannerLayer[] {
  if (patterns === undefined) return [];
  if (!Array.isArray(patterns) || patterns.length > 16) throw new TypeError(`${id}: patterns must be an array of at most 16 layers`);
  return patterns.map((p, i) => {
    const pattern = typeof p?.pattern === 'string' ? p.pattern.replace(/^minecraft:/, '') : '';
    if (!/^[a-z0-9_]{1,64}$/.test(pattern) || !(DYE_COLORS as readonly string[]).includes(p?.color)) throw new TypeError(`${id}: bad pattern layer ${i}`);
    return { pattern, color: p.color as DyeColorName };
  });
}

/** 物品定义里头颅的 kind → 头颅模型的 ID */
const HEAD_KINDS: Readonly<Record<string, string>> = {
  skeleton: 'minecraft:skeleton_skull',
  wither_skeleton: 'minecraft:wither_skeleton_skull',
  zombie: 'minecraft:zombie_head',
  creeper: 'minecraft:creeper_head',
  dragon: 'minecraft:dragon_head',
  piglin: 'minecraft:piglin_head',
  player: 'minecraft:player_head',
};

/** 物品定义的贴图名（minecraft:red）→ entity/<目录>/<名> 的贴图 ID */
function entityTexture(name: string, dir: string): string {
  const [ns, path] = name.includes(':') ? (name.split(':', 2) as [string, string]) : ['minecraft', name];
  return `${ns}:entity/${dir}${path}`;
}

/** 物品的 special 部分要画的实体模型：模型、本体贴图、叠上去的层（旗帜的图案） */
export interface SpecialModel {
  def: EntityModelDef;
  texture: string;
  layers: readonly ModelLayer[];
  /** 固定的控制量（龙头下巴、旗面的摆动） */
  controls: Readonly<Record<string, number>>;
}

/**
 * 物品的 special 部分用哪个实体模型、哪张贴图（游戏的各种 SpecialModelRenderer）；认不出为 null。
 * banner 是物品带的旗帜图案（不祥旗帜），没有时只有底色
 */
export function specialEntity(part: Extract<ItemModelPart, { type: 'special' }>, banner: readonly BannerLayer[] = []): SpecialModel | null {
  const animation = { animation: part.animation };
  switch (part.renderer) {
    case 'head':
    case 'player_head': {
      const id = part.renderer === 'player_head' ? 'minecraft:player_head' : HEAD_KINDS[part.kind ?? ''];
      const def = id ? SKULL_MODELS[id] : undefined;
      if (!def) return null;
      return { def, texture: part.texture ? entityTexture(part.texture, '') : def.variants.default!, layers: [], controls: animation };
    }
    case 'chest':
      return { def: ALL_ENTITY_MODELS['minecraft:chest']!, texture: entityTexture(part.texture ?? 'normal', 'chest/'), layers: [], controls: { lid: 0 } };
    case 'shulker_box':
      return { def: ALL_ENTITY_MODELS['minecraft:shulker_box']!, texture: entityTexture(part.texture ?? 'shulker', 'shulker/'), layers: [], controls: { open: 0 } };
    case 'bed': {
      const def = BLOCK_ENTITY_MODELS[part.part === 'foot' ? 'bed_foot' : 'bed_head']!;
      return { def, texture: entityTexture(part.texture ?? 'red', 'bed/'), layers: [], controls: {} };
    }
    case 'banner': {
      const color = (DYE_COLORS as readonly string[]).includes(part.color ?? '') ? (part.color as DyeColorName) : 'white';
      const def = BLOCK_ENTITY_MODELS.banner!;
      return { def, texture: def.variants.default!, layers: bannerLayers(color, banner), controls: { phase: 0 } };
    }
    case 'conduit':
      return { def: MORE_BLOCK_ENTITY_MODELS.conduit, texture: MORE_BLOCK_ENTITY_MODELS.conduit.variants.default!, layers: [], controls: {} };
    case 'decorated_pot':
      return { def: MORE_BLOCK_ENTITY_MODELS.decorated_pot, texture: MORE_BLOCK_ENTITY_MODELS.decorated_pot.variants.default!, layers: decoratedPotLayers(), controls: {} };
    case 'copper_golem_statue': {
      // 贴图写的是完整路径（minecraft:textures/entity/copper_golem/copper_golem.png）
      const pose = (COPPER_GOLEM_POSES as readonly string[]).includes(part.kind ?? '') ? (part.kind as CopperGolemPose) : 'standing';
      const m = part.texture ? /^(?:([a-z0-9_.-]+):)?textures\/(entity\/[a-z0-9_/.-]+)\.png$/.exec(part.texture) : null;
      return { def: copperGolemStatue(pose), texture: m ? `${m[1] ?? 'minecraft'}:${m[2]}` : COPPER_GOLEM_TEXTURES.unaffected, layers: [], controls: {} };
    }
    case 'shield': {
      const def = BLOCK_ENTITY_MODELS.shield!;
      return { def, texture: def.variants.default!, layers: [], controls: {} };
    }
    default:
      return null;
  }
}

/** 有模型的实体 ID（给文档和测试） */
export const ENTITY_IDS: readonly string[] = Object.keys(ALL_ENTITY_MODELS).sort();
