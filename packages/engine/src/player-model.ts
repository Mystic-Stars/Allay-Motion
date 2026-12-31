// 玩家模型（主控 2026-12-08 的 F3：引擎的公共能力，模板的 ctx.resources.player 和结构编辑器背包里的玩家共用）。
// 几何按皮肤的布局自己写（64 × 64 皮肤：每个部件一个长方体加一层外套），只用这些数值和规则（依据：游戏 26.1.2 本机核对）：
// - 部件（单位 = 皮肤像素 = 1/16 格，模型空间 y 朝下、正面朝 −z）：
//   头 (−4, −8, −4) 8×8×8，贴图 (0, 0)，外套“帽子”(32, 0) 外扩 0.5；身体 (−4, 0, −2) 8×12×4，(16, 16)，外套 (16, 32)；
//   右臂 枢轴 (−5, 2, 0)，粗 (−3, −2, −2) 4×12×4 / 细 (−2, −2, −2) 3×12×4，(40, 16)，外套 (40, 32)；
//   左臂 枢轴 (5, 2, 0)，(−1, −2, −2) 4 或 3 ×12×4，(32, 48)，外套 (48, 48)；
//   右腿 枢轴 (−1.9, 12, 0)，(−2, 0, −2) 4×12×4，(0, 16)，外套 (0, 32)；左腿 枢轴 (1.9, 12, 0)，(16, 48)，外套 (0, 48)；外套都外扩 0.25。
// - 长方体每面的贴图（宽 w、高 h、深 d，贴图起点 (u, v)）：顶 (u+d, v) w×d，底 (u+d+w, v) w×d，右 (u, v+d) d×h，
//   前 (u+d, v+d) w×h，左 (u+d+w, v+d) d×h，后 (u+2d+w, v+d) w×h；每面四个角按 (u1,v0) (u0,v0) (u0,v1) (u1,v1) 对四个顶点。
// - 部件的转动：先移到枢轴，再按 Z、Y、X 的顺序转（角度为弧度时 rotation = Rz·Ry·Rx）。
// - 整个人：缩放 0.9375，模型空间往上挪 1.501 格后翻转到 y 朝上（脚底在原点），身体朝向 0 时正面朝 +z（南）。
// - 明暗：两个方向光，亮度 = min(1, (max(0, L0·n) + max(0, L1·n)) × 0.6 + 0.4)，在 sRGB 里乘；贴图透明度 < 0.1 的像素不画（外套的空处）。
import { createAnchors } from './anchor';
import { fallMatrix, hurtAlpha } from './fall';
import { markLayer } from './shaders/scene';
import type { PartRotation, PlayerHandle, PlayerOptions, PlayerPartName, PlayerPose, PlayerSkin } from '@allay/template-sdk';
import { registerLit } from './lighting';
import * as THREE from 'three';
import { cleanSkin } from './clean-texture';
import { markPaintable } from './paint';
import { attachArmor, poseElytra } from './player-armor';
import { attachCape } from './player-cape';
import { attachFace } from './player-face';
import { applySwings } from './swing';
import { makeDataTexture, textureInfo } from './resources';
import { HEAD_DEFAULT } from './entity-models';
import { addLimbBends, setHandGrip } from './limb-bend';
import { attachHeldItems, checkHeldItems, splitHeadItem, syncHandSlots, type HandSlot, type HeadItemSource, type HeldItemSource } from './held-items';

export type { PartRotation, PlayerPartName, PlayerPose, PlayerSkin } from '@allay/template-sdk';

export interface PlayerModel {
  /** 整个人（单位：格，脚底中心在原点，y 朝上）；加进场景用 */
  object: THREE.Group;
  /** 各部件的枢轴（在模型空间里，单位为皮肤像素；转动它们就能摆姿势） */
  parts: Record<PlayerPartName, THREE.Group>;
  setPose(pose: PlayerPose): void;
  /** 光的方向（指向光源，单位向量）：在 object 所在的坐标系里算 */
  setLights(l0: readonly [number, number, number], l1: readonly [number, number, number]): void;
  dispose(): void;
}

/** 游戏世界里实体的光（指向光源）：(0.2, 1, −0.7)、(−0.2, 1, 0.7)，归一化 */
export const LEVEL_LIGHTS: readonly [readonly [number, number, number], readonly [number, number, number]] = [norm([0.2, 1, -0.7]), norm([-0.2, 1, 0.7])];
/** 界面里的实体（背包里的玩家）的光，在界面空间（像素，y 朝下）里：(0.2, −1, 1)、(−0.2, −1, 0)，归一化 */
export const UI_ENTITY_LIGHTS: readonly [readonly [number, number, number], readonly [number, number, number]] = [norm([0.2, -1, 1]), norm([-0.2, -1, 0])];

/**
 * 物品栏里实体渲染的物品（头颅这些）的光（游戏的 ITEMS_3D）：世界的两盏光乘 scale(1, −1, 1)·rotYXZ(1.0821041, 3.2375858, 0)·rotYXZ(−π/8, 3π/4, 0)，
 * 落在游戏界面的坐标里（y 朝下）。物品图标的相机 y 朝上，所以去掉最前面的 scale(1, −1, 1)，在相机坐标里直接用：方块按物品栏视角转过后，用它算出的六面明暗正好是 GUI_FACE_SHADE（单元测试核对）
 */
export const GUI_ITEM_LIGHTS: readonly [readonly [number, number, number], readonly [number, number, number]] = (() => {
  const yxz = (y: number, x: number) => new THREE.Matrix4().makeRotationY(y).multiply(new THREE.Matrix4().makeRotationX(x));
  const m = yxz(1.0821041, 3.2375858).multiply(yxz(-Math.PI / 8, (Math.PI * 3) / 4));
  const t = (l: readonly [number, number, number]) => new THREE.Vector3(...l).transformDirection(m).toArray() as [number, number, number];
  return [t(LEVEL_LIGHTS[0]), t(LEVEL_LIGHTS[1])] as const;
})();

/**
 * 物品栏里 gui_light 是 front 的物品（盾牌、旗帜这些平的）的光（游戏的 ITEMS_FLAT）：世界的两盏光乘 rotY(−π/8)·rotX(3π/4)，落在游戏界面的坐标里（y 朝下），
 * 再翻一次 y 换到图标相机的坐标（y 朝上）
 */
export const GUI_FLAT_ITEM_LIGHTS: readonly [readonly [number, number, number], readonly [number, number, number]] = (() => {
  const m = new THREE.Matrix4().makeScale(1, -1, 1).multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 8)).multiply(new THREE.Matrix4().makeRotationX((Math.PI * 3) / 4));
  const t = (l: readonly [number, number, number]) => new THREE.Vector3(...l).transformDirection(m).toArray() as [number, number, number];
  return [t(LEVEL_LIGHTS[0]), t(LEVEL_LIGHTS[1])] as const;
})();

function norm(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}

interface Box {
  uv: [number, number];
  from: [number, number, number];
  size: [number, number, number];
  grow: number;
}

interface PartSpec {
  pivot: [number, number, number];
  boxes: Box[];
}

/** 各部件的长方体（皮肤布局，见文件头） */
export function playerParts(slim: boolean): Record<PlayerPartName, PartSpec> {
  const armW = slim ? 3 : 4;
  return {
    head: { pivot: [0, 0, 0], boxes: [{ uv: [0, 0], from: [-4, -8, -4], size: [8, 8, 8], grow: 0 }, { uv: [32, 0], from: [-4, -8, -4], size: [8, 8, 8], grow: 0.5 }] },
    body: { pivot: [0, 0, 0], boxes: [{ uv: [16, 16], from: [-4, 0, -2], size: [8, 12, 4], grow: 0 }, { uv: [16, 32], from: [-4, 0, -2], size: [8, 12, 4], grow: 0.25 }] },
    rightArm: { pivot: [-5, 2, 0], boxes: [{ uv: [40, 16], from: [slim ? -2 : -3, -2, -2], size: [armW, 12, 4], grow: 0 }, { uv: [40, 32], from: [slim ? -2 : -3, -2, -2], size: [armW, 12, 4], grow: 0.25 }] },
    leftArm: { pivot: [5, 2, 0], boxes: [{ uv: [32, 48], from: [-1, -2, -2], size: [armW, 12, 4], grow: 0 }, { uv: [48, 48], from: [-1, -2, -2], size: [armW, 12, 4], grow: 0.25 }] },
    rightLeg: { pivot: [-1.9, 12, 0], boxes: [{ uv: [0, 16], from: [-2, 0, -2], size: [4, 12, 4], grow: 0 }, { uv: [0, 32], from: [-2, 0, -2], size: [4, 12, 4], grow: 0.25 }] },
    leftLeg: { pivot: [1.9, 12, 0], boxes: [{ uv: [16, 48], from: [-2, 0, -2], size: [4, 12, 4], grow: 0 }, { uv: [0, 48], from: [-2, 0, -2], size: [4, 12, 4], grow: 0.25 }] },
  };
}

/**
 * 一个长方体的六个面：每面 4 个顶点（模型空间，皮肤像素）、法线、贴图坐标（皮肤像素，左上为原点）。
 * 顺序：底（y 小，翻过来后是顶）、顶、西、北、东、南
 */
export function boxFaces(b: Box): { corners: [number, number, number][]; normal: [number, number, number]; uv: [number, number][] }[] {
  const [x0, y0, z0] = [b.from[0] - b.grow, b.from[1] - b.grow, b.from[2] - b.grow];
  const [x1, y1, z1] = [b.from[0] + b.size[0] + b.grow, b.from[1] + b.size[1] + b.grow, b.from[2] + b.size[2] + b.grow];
  const [w, h, d] = b.size;
  const [u, v] = b.uv;
  const t0: [number, number, number] = [x0, y0, z0];
  const t1: [number, number, number] = [x1, y0, z0];
  const t2: [number, number, number] = [x1, y1, z0];
  const t3: [number, number, number] = [x0, y1, z0];
  const l0: [number, number, number] = [x0, y0, z1];
  const l1: [number, number, number] = [x1, y0, z1];
  const l2: [number, number, number] = [x1, y1, z1];
  const l3: [number, number, number] = [x0, y1, z1];
  const uvs = (ua: number, va: number, ub: number, vb: number): [number, number][] => [
    [ub, va],
    [ua, va],
    [ua, vb],
    [ub, vb],
  ];
  return [
    { corners: [l1, l0, t0, t1], normal: [0, -1, 0], uv: uvs(u + d, v, u + d + w, v + d) },
    { corners: [t2, t3, l3, l2], normal: [0, 1, 0], uv: uvs(u + d + w, v + d, u + d + w + w, v) },
    { corners: [t0, l0, l3, t3], normal: [-1, 0, 0], uv: uvs(u, v + d, u + d, v + d + h) },
    { corners: [t1, t0, t3, t2], normal: [0, 0, -1], uv: uvs(u + d, v + d, u + d + w, v + d + h) },
    { corners: [l1, t1, t2, l2], normal: [1, 0, 0], uv: uvs(u + d + w, v + d, u + d + w + d, v + d + h) },
    { corners: [l0, l1, l2, l3], normal: [0, 0, 1], uv: uvs(u + d + w + d, v + d, u + d + w + d + w, v + d + h) },
  ];
}

function partGeometry(spec: PartSpec, texW: number, texH: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const b of spec.boxes)
    for (const f of boxFaces(b)) {
      const base = pos.length / 3;
      for (let i = 0; i < 4; i++) {
        pos.push(...f.corners[i]!);
        nor.push(...f.normal);
        // 引擎的贴图第一行在 v = 1（数据在 CPU 上翻过），所以 v 取 1 − v
        uv.push(f.uv[i]![0] / texW, 1 - f.uv[i]![1] / texH);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const VERTEX = /* glsl */ `
uniform vec2 uvOffset;
varying vec2 vUv;
varying vec3 vNormal;
void main() {
  vUv = uv + uvOffset;
  vec4 at = vec4(position, 1.0);
  vec3 n = normal;
#ifdef USE_INSTANCING
  at = instanceMatrix * at;
  n = mat3(instanceMatrix) * n;
#endif
  // 法线按模型矩阵转到 object 的父坐标系（只有转动、等比缩放和翻转，不用逆转置）
  vNormal = normalize(mat3(modelMatrix) * n);
  gl_Position = projectionMatrix * modelViewMatrix * at;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec3 light0;
uniform vec3 light1;
uniform vec4 overlay;
uniform vec3 tint;
varying vec2 vUv;
varying vec3 vNormal;
vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
void main() {
  vec4 t = texture2D(map, vUv);
  if (t.a < 0.1) discard;
  vec3 n = normalize(vNormal);
  float l = min(1.0, (max(0.0, dot(light0, n)) + max(0.0, dot(light1, n))) * 0.6 + 0.4);
  // 贴图按 sRGB 解码成了线性；游戏在 sRGB 里乘明暗：转回 sRGB 乘完再转成线性，最后按输出的色彩空间编码
  // （模板的帧管线是线性的半浮点目标，最后统一转 sRGB；结构编辑器直接画到 sRGB 的画布上）
  // 受伤的红色叠加（F5）：在乘完明暗的颜色和 overlay.rgb 之间按 overlay.a 混（0 时不变）
  // 染色（皮革盔甲）：和游戏一样在 sRGB 里乘
  gl_FragColor = vec4(toLinear(mix(toSrgb(t.rgb) * tint * l, overlay.rgb, overlay.a)), t.a);
  #include <colorspace_fragment>
}`;

/** 实体的材质（玩家和 F5 的生物、方块实体共用）：游戏实体的两盏光、在 sRGB 里乘明暗、透明度 < 0.1 的像素不画 */
export function createEntityMaterial(texture: THREE.Texture): THREE.ShaderMaterial {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: texture },
      light0: { value: new THREE.Vector3(...LEVEL_LIGHTS[0]) },
      light1: { value: new THREE.Vector3(...LEVEL_LIGHTS[1]) },
      overlay: { value: new THREE.Vector4(1, 0, 0, 0) },
      tint: { value: new THREE.Vector3(1, 1, 1) },
      // 贴图滚动（ModelLayer.scroll）：加在 three 的 uv 上
      uvOffset: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: THREE.DoubleSide,
  });
  material.userData.figure = true;
  return registerLit(material);
}

/** 光的方向（指向光源，单位向量），在 object 所在的坐标系里 */
export function setEntityLights(material: THREE.ShaderMaterial, l0: readonly [number, number, number], l1: readonly [number, number, number]): void {
  (material.uniforms.light0!.value as THREE.Vector3).set(...l0);
  (material.uniforms.light1!.value as THREE.Vector3).set(...l1);
}

/** 蹲下的姿势（游戏 26.1.2）：身体前倾 0.5 弧度、两臂再前摆 0.4，腿往后 4 像素，头下来 4.2、身体和手臂下来 3.2 像素，整个人矮 2/16 格 */
export const CROUCH = { bodyXRot: 0.5, armXRot: 0.4, legZ: 4, headY: 4.2, bodyY: 3.2, drop: 2 / 16 } as const;

/** 用一张皮肤贴图（64 × 64）建一个玩家模型 */
export function createPlayerModel(texture: THREE.Texture, opts: { slim?: boolean } = {}): PlayerModel {
  return buildPlayerRig(texture, opts.slim ?? false);
}

// 单独展示装备时只建部件枢轴，装备仍由 attachArmor 挂到各自的枢轴上。
function buildPlayerRig(texture: THREE.Texture | null, slim: boolean): PlayerModel {
  const material = texture ? createEntityMaterial(texture) : null;
  if (material) markPaintable(material, 'skin');
  const object = new THREE.Group();
  object.name = 'player';
  // 模型空间 → 世界：缩放 1/16（皮肤像素 → 格），往上挪 1.501 格，缩放 0.9375，绕 x 转半圈（y 朝下 → 朝上，正面 −z → +z）
  const model = new THREE.Group();
  model.matrixAutoUpdate = false;
  const base = new THREE.Matrix4()
    .makeRotationX(Math.PI)
    .multiply(new THREE.Matrix4().makeScale(0.9375, 0.9375, 0.9375))
    .multiply(new THREE.Matrix4().makeTranslation(0, -1.501, 0))
    .multiply(new THREE.Matrix4().makeScale(1 / 16, 1 / 16, 1 / 16));
  model.matrix.copy(base);
  object.add(model);
  const specs = playerParts(slim);
  const geoms: THREE.BufferGeometry[] = [];
  const parts = {} as Record<PlayerPartName, THREE.Group>;
  for (const name of Object.keys(specs) as PlayerPartName[]) {
    const spec = specs[name];
    const g = new THREE.Group();
    g.name = name;
    g.position.set(...spec.pivot);
    g.rotation.order = 'ZYX';
    if (material) {
      const geom = partGeometry(spec, 64, 64);
      geoms.push(geom);
      g.add(new THREE.Mesh(geom, material));
    }
    model.add(g);
    parts[name] = g;
  }
  const rad = THREE.MathUtils.degToRad;
  return {
    object,
    parts,
    setPose(pose: PlayerPose) {
      // 游戏的 yaw 顺时针（从上往下看），three 的 rotation.y 逆时针
      object.rotation.y = -rad(pose.bodyYaw ?? 0);
      for (const name of Object.keys(parts) as PlayerPartName[]) {
        const r = pose.parts?.[name];
        parts[name].rotation.set(rad(r?.x ?? 0), rad(r?.y ?? 0), rad(r?.z ?? 0), 'ZYX');
        parts[name].position.set(...specs[name].pivot);
      }
      // 蹲下（HumanoidModel.setupAnim 的 isCrouching、AvatarRenderer.getRenderOffset）：模型空间里 y 朝下、正面朝 −z
      const crouch = pose.crouch === true;
      model.matrix.copy(base);
      if (crouch) {
        parts.body.rotation.x += CROUCH.bodyXRot;
        parts.rightArm.rotation.x += CROUCH.armXRot;
        parts.leftArm.rotation.x += CROUCH.armXRot;
        parts.rightLeg.position.z += CROUCH.legZ;
        parts.leftLeg.position.z += CROUCH.legZ;
        parts.head.position.y += CROUCH.headY;
        parts.body.position.y += CROUCH.bodyY;
        parts.rightArm.position.y += CROUCH.bodyY;
        parts.leftArm.position.y += CROUCH.bodyY;
        // 整个人往下 2 像素（世界里的格，在模型的缩放之外）
        model.matrix.premultiply(new THREE.Matrix4().makeTranslation(0, -CROUCH.drop, 0));
      }
      const fallen = fallMatrix(pose.fall);
      if (fallen) model.matrix.premultiply(fallen);
      model.matrixWorldNeedsUpdate = true;
      if (material) (material.uniforms.overlay!.value as THREE.Vector4).w = hurtAlpha(pose.hurt);
      // 头：模型空间里低头是 x 正（y 朝下的坐标系里）
      parts.head.rotation.x += rad(pose.headPitch ?? 0);
      parts.head.rotation.y += rad(pose.headYaw ?? 0);
    },
    setLights(l0, l1) {
      if (material) setEntityLights(material, l0, l1);
    },
    dispose() {
      for (const g of geoms) g.dispose();
      material?.dispose();
    },
  };
}

/** 站着时手臂的轻微摆动（游戏的 bobArms）：age 是 tick 数（可以带小数）；返回两只手臂的转动（度） */
export function idleArms(age: number): { rightArm: PartRotation; leftArm: PartRotation } {
  const z = (Math.cos(age * 0.09) * 0.05 + 0.05) * (180 / Math.PI);
  const x = Math.sin(age * 0.067) * 0.05 * (180 / Math.PI);
  return { rightArm: { x, z }, leftArm: { x: -x, z: -z } };
}

/**
 * 背包里的玩家跟着鼠标转（游戏的 InventoryScreen.extractEntityInInventoryFollowsMouse）：
 * 框 (x0, y0)–(x1, y1) 的中心到鼠标的偏移，ax = atan((cx − mx) / 40)、ay = atan((cy − my) / 40)；
 * 身体朝向 180 + ax × 20，头相对身体 ax × 20，抬头 −ay × 20（度）；整个人再绕 x 转 ay × 20 度
 */
export function followMouse(box: { x0: number; y0: number; x1: number; y1: number }, mx: number, my: number): { bodyYaw: number; headYaw: number; headPitch: number; tilt: number } {
  const ax = Math.atan(((box.x0 + box.x1) / 2 - mx) / 40);
  const ay = Math.atan(((box.y0 + box.y1) / 2 - my) / 40);
  return { bodyYaw: 180 + ax * 20, headYaw: ax * 20, headPitch: -ay * 20, tilt: ay * 20 };
}

/**
 * 界面里画实体的矩阵（游戏的 PictureInPictureRenderer + GuiEntityRenderer）：画布 w × h 像素、y 朝下；
 * 移到 (w/2, h/2)，缩放 (s, s, −s)（s = 界面倍数 × size），往下挪 (实体高 / 2 + offsetY)，再转 rotation（绕 z 半圈，再绕 x 转 tilt 度）
 */
export function uiEntityMatrix(w: number, h: number, s: number, height: number, offsetY: number, tilt: number): THREE.Matrix4 {
  return new THREE.Matrix4()
    .makeTranslation(w / 2, h / 2, 0)
    .multiply(new THREE.Matrix4().makeScale(s, s, -s))
    .multiply(new THREE.Matrix4().makeTranslation(0, height / 2 + offsetY, 0))
    .multiply(new THREE.Matrix4().makeRotationZ(Math.PI))
    .multiply(new THREE.Matrix4().makeRotationX(THREE.MathUtils.degToRad(tilt)));
}

/** 原版默认皮肤（运行时从资源栈取，不打包） */
export const DEFAULT_SKIN_TEXTURE = { wide: 'minecraft:entity/player/wide/steve', slim: 'minecraft:entity/player/slim/alex' } as const;

/** 皮肤库里用户皮肤的贴图 ID（宿主的资源解析认这个前缀，从皮肤库读 PNG） */
export const userSkinTexture = (id: string): string => `skin:${id}`;


/**
 * 皮肤图整理成 64 × 64（按皮肤格式的规则；pixels 自上而下 RGBA）：
 * - 旧版 64 × 32 皮肤没有左手臂、左腿和外套层：左边的照右边的左右镜像（顶、底、前、后各自镜像，外侧和内侧对调），
 *   帽子那一块（32–64, 0–32）要是没有一个透明的像素，整块当透明；
 * - 不管新旧，身体本体那几块（不是外套的地方）一律不透明。
 * 宽不是 64、高不是 32 或 64 的不认，返回 null。
 */
export function normalizeSkin(width: number, height: number, pixels: Uint8Array): Uint8Array | null {
  if (width !== 64 || (height !== 32 && height !== 64) || pixels.length !== width * height * 4) return null;
  const out = new Uint8Array(64 * 64 * 4);
  out.set(pixels);
  const at = (x: number, y: number) => (y * 64 + x) * 4;
  if (height === 32) {
    // 一条四肢 4 × 4 × 12：相对它的贴图起点，[原来的面, 镜像后放到的面]，面 = [x, y, 宽, 高]
    const faces: [[number, number], [number, number], number, number][] = [
      [[4, 0], [4, 0], 4, 4], // 顶
      [[8, 0], [8, 0], 4, 4], // 底
      [[0, 4], [8, 4], 4, 12], // 外侧 → 内侧
      [[4, 4], [4, 4], 4, 12], // 前
      [[8, 4], [0, 4], 4, 12], // 内侧 → 外侧
      [[12, 4], [12, 4], 4, 12], // 后
    ];
    for (const [from, to] of [[[0, 16], [16, 48]], [[40, 16], [32, 48]]] as const)
      for (const [[sx, sy], [dx, dy], w, h] of faces)
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const src = at(from[0] + sx + x, from[1] + sy + y);
            out.set(out.subarray(src, src + 4), at(to[0] + dx + (w - 1 - x), to[1] + dy + y));
          }
    let anyClear = false;
    for (let y = 0; y < 32 && !anyClear; y++) for (let x = 32; x < 64; x++) if (out[at(x, y) + 3]! < 128) { anyClear = true; break; }
    if (!anyClear) for (let y = 0; y < 32; y++) for (let x = 32; x < 64; x++) out[at(x, y) + 3] = 0;
  }
  for (const [x0, y0, x1, y1] of [[0, 0, 32, 16], [0, 16, 64, 32], [16, 48, 48, 64]] as const)
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out[at(x, y) + 3] = 255;
  return out;
}

type TextureSource = { texture(id: string, warn: (m: string) => void, optional: boolean): Promise<THREE.Texture | null> };
// 整理过的皮肤贴图跟着原贴图缓存（原贴图由资源缓存管）
const normalized = new WeakMap<THREE.Texture, Map<number, THREE.Texture>>();

function skinTexture(tex: THREE.Texture, clean: number): THREE.Texture {
  const made = normalized.get(tex) ?? new Map<number, THREE.Texture>();
  normalized.set(tex, made);
  const hit = made.get(clean);
  if (hit) return hit;
  const info = textureInfo(tex);
  const pixels = info && !info.missing ? normalizeSkin(info.width, info.height, info.pixels) : null;
  const out = pixels ? makeDataTexture(64, 64, clean > 0 ? cleanSkin(pixels, clean) : pixels) : tex;
  made.set(clean, out);
  return out;
}

/**
 * 取皮肤贴图：用户皮肤取不到（被删了、读不了）时退回同一种手臂的默认皮肤并记警告（工程里的引用不动）；
 * 默认皮肤或直接给的贴图 ID 取不到时，optional 返回 null，否则照 resources.texture 用占位贴图并记警告
 */
export async function loadSkin(resources: TextureSource, skin: PlayerSkin, slimOverride: boolean | undefined, optional: boolean, warn: (m: string) => void, clean = 0): Promise<{ texture: THREE.Texture; slim: boolean } | null> {
  if (typeof clean !== 'number' || !(clean >= 0 && clean <= 1)) throw new TypeError('clean must be a number between 0 and 1');
  const model = typeof skin === 'object' && skin !== null ? skin.model : 'wide';
  const slim = slimOverride ?? model === 'slim';
  let tex: THREE.Texture | null = null;
  if (typeof skin === 'string') tex = await resources.texture(skin, warn, optional);
  else if (skin?.source === 'preset') tex = await resources.texture(skin.texture, warn, optional);
  else {
    if (skin?.source === 'user') {
      tex = await resources.texture(userSkinTexture(skin.id), warn, true);
      if (!tex) warn(`skin ${skin.id} is missing; the default skin is used`);
    }
    tex ??= await resources.texture(DEFAULT_SKIN_TEXTURE[slim ? 'slim' : 'wide'], warn, optional);
  }
  return tex ? { texture: skinTexture(tex, clean), slim } : null;
}

/**
 * 模板的 ctx.resources.player：皮肤（skin 参数的值、贴图 ID 或 null = 默认皮肤），世界里的光（LEVEL_LIGHTS）。
 * 细手臂默认跟着皮肤的 model，opts.slim 可以改
 */
export async function createPlayerHandle(
  resources: TextureSource,
  skin: PlayerSkin,
  opts: (PlayerOptions & { optional?: boolean }) | undefined,
  warn: (m: string) => void,
  held?: HeldItemSource,
  headItems?: HeadItemSource,
): Promise<PlayerHandle | null> {
  const loaded = opts?.hideBody === true
    ? { texture: null, slim: opts.slim ?? (typeof skin === 'object' && skin?.model === 'slim') }
    : await loadSkin(resources, skin, opts?.slim, opts?.optional === true, warn, opts?.clean);
  if (!loaded) return null;
  const model = buildPlayerRig(loaded.texture, loaded.slim);
  model.setLights(LEVEL_LIGHTS[0], LEVEL_LIGHTS[1]);
  const anchor = createAnchors(model.object, Object.entries(model.parts), true);
  // 头上戴的物品（armor.head 写 { item }，CustomHeadLayer 的 DEFAULT）；其余的照盔甲
  const { armor, headItem } = splitHeadItem(opts?.armor);
  if (armor) await attachArmor(resources, model.parts, armor, warn);
  if (headItem) {
    const object = headItems ? await headItems(headItem, HEAD_DEFAULT) : null;
    if (!headItems) warn('head items are not available here');
    if (object) model.parts.head.add(object);
  }
  // 手里的东西（PlayerItemInHandLayer、PlayerModel.translateToHand：细手臂的枢轴临时往外挪 0.5 像素）
  const items = checkHeldItems(opts?.items);
  let slots: HandSlot[] = [];
  if (items?.mainHand ?? items?.offHand) {
    if (!held) warn('held items are not available here');
    else {
      const s = loaded.slim ? 0.5 : 0;
      slots = await attachHeldItems(items, { right: { arm: model.parts.rightArm, shift: [s, 0, 0] }, left: { arm: model.parts.leftArm, shift: [-s, 0, 0] } }, held);
    }
  }
  const face = opts?.face && loaded.texture ? attachFace(model.parts.head, loaded.texture, opts.face, LEVEL_LIGHTS) : null;
  const chest = typeof armor?.chest === 'object' ? armor.chest.material : armor?.chest;
  const cape = opts?.cape && loaded.texture && chest !== 'elytra' ? await attachCape(model.parts.body, opts.cape, chest !== undefined, resources, LEVEL_LIGHTS, warn) : null;
  const bend = opts?.bend === true ? addLimbBends(model.parts, model.object) : null;
  const raised = { right: items?.mainHand !== undefined, left: items?.offHand !== undefined };
  const setPose = (p: PlayerPose) => {
    model.setPose(p);
    // 拿着东西的那只手：游戏的 ITEM 姿势在站着时就是往前抬 π/10（走路时的摆臂减半那部分由模板自己的转动给）
    if (raised.right) model.parts.rightArm.rotation.x -= Math.PI / 10;
    if (raised.left) model.parts.leftArm.rotation.x -= Math.PI / 10;
    poseElytra(model.parts, p.elytraSpread ?? 0, p.crouch === true);
    syncHandSlots(slots);
    applySwings(model.object, Object.entries(model.parts), p.swing);
    bend?.(p.bends, p.reach);
    cape?.(p.cape);
    face?.setPose(p.face);
    for (const m of face?.materials ?? []) (m.uniforms.overlay!.value as THREE.Vector4).w = hurtAlpha(p.hurt);
    for (const s of slots) setHandGrip(s, s.hand, s.hand === 'right' ? p.grip?.mainHand : p.grip?.offHand);
  };
  setPose(opts?.pose ?? {});
  return { object: markLayer(model.object, 'entities', 'minecraft:player'), setPose, idleArms, anchor };
}
