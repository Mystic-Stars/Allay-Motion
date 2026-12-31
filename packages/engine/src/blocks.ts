// 方块（docs/02-engine.md 2.8）：形状来自应用自带的方块目录（03-assets.md 3.7），贴图经资源栈解析。
// 每种（几何，材质）组合一个 InstancedMesh，单个方块最多 6 个材质组（有侧面叠加层时另加一组），不做图集。
// 面的明暗用固定系数烘进顶点色：顶 1.0、底 0.5、南北 0.8、东西 0.6。
// 逐实例的不透明度和染色：InstancedBufferAttribute + onBeforeCompile，在这里实现一次。
import { registerLit } from './lighting';
import { markLayer } from './shaders/scene';
import { blockRequiredTextures, FACES, getBlock, PLACEHOLDER_TEXTURE, resolveBlockFaces, tintRgb, type BakedQuad, type Face, type FaceTexture, type RenderType, type ResolvedBlockFaces } from '@allay/assets';
import type { BlockHandle, BlockInstances, BlockParticle, TextureSwaps } from '@allay/template-sdk';
import * as THREE from 'three';
import { withBlockEntities } from './block-entities';
import { bakedBlockQuads } from './block-object';
import { textureRenderClass } from './structure-mesh';
import { markPaintable } from './paint';
import { displayTexture, type EngineResources, type Warn } from './resources';

/** 面明暗（sRGB 空间的系数，和游戏一样乘在贴图颜色上） */
export const FACE_SHADE: Readonly<Record<Face, number>> = { up: 1.0, down: 0.5, north: 0.8, south: 0.8, east: 0.6, west: 0.6 };

/**
 * 物品栏里的方块物品（ItemHandle.single({ view: 'gui' })，04-templates.md 4.5）：游戏 models/block/block.json 的
 * display.gui（绕 X 30°、绕 Y 225°，按 JOML rotationXYZ 即 Three 的 Euler 'XYZ'；缩到 0.625；不平移）。
 */
export const GUI_BLOCK_ROTATION_DEG: readonly [number, number, number] = [30, 225, 0];
export const GUI_BLOCK_SCALE = 0.625;

/**
 * 物品栏里方块各面的明暗（sRGB 空间）。游戏在界面里画方块物品不用世界里的面明暗，而用两盏方向光：
 * light.glsl 的 min(1, (max(0, L0·n) + max(0, L1·n)) × 0.6 + 0.4)，n 是转到界面视角后的面法线。
 * 按游戏的常量算出、取 4 位小数写死（推导和核对在 tests/unit/T-ITEM-GUI.item-gui-view.test.ts）：
 * 看得见的三面是顶 1、左（东）0.6505、右（北）0.4。两盏光的方向是凭记忆的，见 docs/decisions.md“模板接口补能力”第 1 项。
 */
export const GUI_FACE_SHADE: Readonly<Record<Face, number>> = { up: 1.0, down: 0.4, north: 0.4, south: 1.0, east: 0.6505, west: 0.494 };

/**
 * 立方体各面的四个角（逆时针，从面外看），以及 UV：贴图的上边朝 +y（顶面朝北、底面朝南）。
 * 坐标：+x 东，+y 上，+z 南。边长 1，中心在原点。
 */
const FACE_QUADS: Readonly<Record<Face, readonly (readonly [number, number, number])[]>> = {
  // 顺序：左下、右下、右上、左上（从面外看）
  up: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]],
  down: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]],
  north: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]],
  south: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]],
  east: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]],
  west: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]],
};
const QUAD_UV = [0, 0, 1, 0, 1, 1, 0, 1] as const;
const SIDES: readonly Face[] = ['north', 'south', 'east', 'west'];

/** sRGB 系数 → 线性系数（顶点色在线性空间里乘） */
function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** shade 是各面的明暗系数（null 为不加明暗） */
function faceColor(face: Face, tex: FaceTexture, shade: Readonly<Record<Face, number>> | null): [number, number, number] {
  const k = shade ? shade[face] : 1;
  const tint = tex.tint ? tintRgb(tex.tint) : ([1, 1, 1] as const);
  return [srgbToLinear(k * tint[0]), srgbToLinear(k * tint[1]), srgbToLinear(k * tint[2])];
}

/** 图层的染色（线性空间，乘在贴图上）。方块有按群系着色的面时（草方块的草、树叶）只染那些面，没有时整块都染 */
type Dye = readonly [number, number, number];
const WHITE: Dye = [1, 1, 1];

function parseDye(color: string | undefined): Dye | null {
  if (color === undefined) return null;
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new TypeError('color must be #RRGGBB');
  return [1, 3, 5].map((i) => srgbToLinear(Number.parseInt(color.slice(i, i + 2), 16) / 255)) as unknown as Dye;
}

interface Group {
  face: Face;
  tex: FaceTexture;
  overlay: boolean;
}

/** 立方体几何：每个面一个材质组（同一张贴图的面共用一个材质下标） */
function buildCubeGeometry(groups: readonly Group[], textureIds: readonly string[], shade: Readonly<Record<Face, number>> | null, dye: Dye | null): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const shades: number[] = [];
  const index: number[] = [];
  const g = new THREE.BufferGeometry();
  const partly = groups.some((grp) => grp.tex.tint);
  groups.forEach((grp, i) => {
    const base = pos.length / 3;
    const d = dye && (!partly || grp.tex.tint) ? dye : WHITE;
    const c = faceColor(grp.face, grp.tex, shade).map((v, k) => v * d[k]!);
    FACE_QUADS[grp.face].forEach((p, k) => {
      pos.push(p[0], p[1], p[2]);
      uv.push(QUAD_UV[k * 2]!, QUAD_UV[k * 2 + 1]!);
      color.push(...c);
      shades.push(shade?.[grp.face] ?? 1);
    });
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    g.addGroup(i * 6, 6, textureIds.indexOf(grp.tex.texture + (grp.overlay ? '#overlay' : '')));
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  if (shade === FACE_SHADE) g.userData.faceShade = new Float32Array(shades);
  return g;
}

/**
 * 方块材质的着色器修补（docs/decisions.md M8“剪辑点整帧 254”）：
 *
 * 1. 顶点颜色只有 RGB（面明暗和染色），但 Three 的 color_fragment 是 `diffuseColor *= vColor`，连 alpha 一起乘；
 *    vColor.a 在每个顶点上都是 1.0，可它是按透视插值的 varying，三角形内部插出来略小于 1（实测约 1e-4），
 *    不透明方块写进 sceneRT 的 alpha 因此不是 1（半浮点存成 0.99951）。在显卡上累积后还能取整回 255，
 *    在按截断写半浮点的渲染器（WARP）上 8 个以上子帧就掉到 254。改成只乘 RGB，alpha 不经过任何插值。
 * 2. 实例化方块的逐实例不透明度在 alphaTest 之后乘上（cutout 的阈值只看贴图本身的 alpha）；
 *    它对一个实例是常数，用 flat，不做插值，同样避免 1.0 插成 0.9999。
 */
function patchBlockShader(material: THREE.MeshBasicMaterial, instanced: boolean): THREE.MeshBasicMaterial {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )\n\tdiffuseColor.rgb *= vColor.rgb;\n#endif');
    if (!instanced) return;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float instanceOpacity;\nflat varying float vInstanceOpacity;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInstanceOpacity = instanceOpacity;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nflat varying float vInstanceOpacity;')
      .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\nif (vInstanceOpacity <= 0.0) discard;\ndiffuseColor.a *= vInstanceOpacity;');
  };
  material.customProgramCacheKey = () => (instanced ? 'allay-block-instanced' : 'allay-block');
  return material;
}

/** 方块材质（结构网格也用，docs/structures.md 5.8） */
export function makeMaterial(map: THREE.Texture, render: RenderType, overlay: boolean, instanced: boolean): THREE.MeshBasicMaterial {
  // interpolate 的动画贴图换成混好的当前帧（resources.ts displayTexture），其余原样
  const m = new THREE.MeshBasicMaterial({ map: displayTexture(map), vertexColors: true });
  // 侧面叠加层（草方块侧面）：抠图并往前偏一点，避免和侧面打架
  if (overlay || render === 'cutout') m.alphaTest = 0.5;
  if (overlay) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -1;
    m.polygonOffsetUnits = -1;
  }
  // 逐实例不透明度要混合，所以实例化的方块一律走透明队列（不透明度为 1 时结果与不透明一样）
  m.transparent = instanced || render === 'translucent';
  // 光影按它区分“贴图本身半透明”和“只为逐实例淡出才走透明队列”
  m.userData.render = render;
  if (overlay) m.userData.overlay = true;
  return registerLit(patchBlockShader(m, instanced));
}

interface BlockParts {
  /** shading 不写时按装载时的选项 */
  geometry: (shading?: boolean) => THREE.BufferGeometry;
  /** 物品栏视角用的几何体：面明暗换成 GUI_FACE_SHADE */
  guiGeometry: () => THREE.BufferGeometry;
  /** render：这张贴图自己的渲染类型（按方块模型画的方块逐贴图判断）；没有时用整块的 render */
  textures: Map<string, { tex: THREE.Texture; overlay: boolean; render?: RenderType }>;
  textureIds: string[];
  render: RenderType;
  /** 每个面的贴图（不含侧面叠加层），BlockHandle.faceTexture 用 */
  faceTextures: Record<Face, THREE.Texture>;
}

/** 带元素的方块模型的几何：面按贴图分组，坐标挪到中心在原点（同 items.ts 的 buildElementsObject） */
function buildQuadGeometry(quads: readonly BakedQuad[], textureIds: readonly string[], shade: Readonly<Record<Face, number>> | null, dye: Dye | null): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const shades: number[] = [];
  const index: number[] = [];
  const g = new THREE.BufferGeometry();
  const partly = quads.some((q) => q.tint);
  textureIds.forEach((key, gi) => {
    const start = index.length;
    for (const q of quads) {
      if (q.texture !== key) continue;
      const base = pos.length / 3;
      const k = shade && q.shade ? shade[q.dir] : 1;
      const t = q.tint ?? [1, 1, 1];
      const d = dye && (!partly || q.tint) ? dye : WHITE;
      const c = [srgbToLinear(k * t[0]) * d[0], srgbToLinear(k * t[1]) * d[1], srgbToLinear(k * t[2]) * d[2]] as const;
      for (let i = 0; i < 4; i++) {
        pos.push(q.pos[i * 3]! - 0.5, q.pos[i * 3 + 1]! - 0.5, q.pos[i * 3 + 2]! - 0.5);
        uv.push(q.uv[i * 2]!, q.uv[i * 2 + 1]!);
        color.push(c[0], c[1], c[2]);
        shades.push(k);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    g.addGroup(start, index.length - start, gi);
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  if (shade === FACE_SHADE) g.userData.faceShade = new Float32Array(shades);
  return g;
}

/**
 * 不在方块目录里的方块（docs/03-assets.md 3.7.2）：按资源栈里的方块状态取默认状态的模型（宿主烘焙，资源种类 block-model）。
 * 模型画不出面（资源栈里没有，或者游戏另外用代码画）时为 null，调用方画占位
 */
async function loadModelParts(resources: EngineResources, id: string, shading: boolean, warn: Warn, dye: Dye | null): Promise<BlockParts | null> {
  // 箱子、潜影盒这些由实体模型画的，和结构里一样换成实体模型摊成的面
  const [baked] = withBlockEntities([await resources.blockModel(id).catch(() => null)]);
  if (!baked || baked.fallback === 'placeholder') return null;
  const quads = bakedBlockQuads(baked);
  if (quads.length === 0) return null;
  const textures = new Map<string, { tex: THREE.Texture; overlay: boolean; render?: RenderType }>();
  for (const q of quads) {
    if (textures.has(q.texture)) continue;
    const tex = q.texture === PLACEHOLDER_TEXTURE ? resources.placeholderTexture() : await resources.texture(q.texture, warn);
    textures.set(q.texture, { tex, overlay: false, render: q.translucent ? 'translucent' : baked.render ?? textureRenderClass(tex) });
  }
  const textureIds = [...textures.keys()].sort();
  // faceTexture：朝这个方向的第一个面的贴图，没有朝这个方向的面时用第一个面的
  const faceTextures = Object.fromEntries(FACES.map((face) => [face, textures.get((quads.find((q) => q.dir === face) ?? quads[0]!).texture)!.tex])) as Record<Face, THREE.Texture>;
  return {
    geometry: (on = shading) => buildQuadGeometry(quads, textureIds, on ? FACE_SHADE : null, dye),
    guiGeometry: () => buildQuadGeometry(quads, textureIds, GUI_FACE_SHADE, dye),
    textures,
    textureIds,
    render: 'opaque',
    faceTextures,
  };
}

async function loadParts(resources: EngineResources, id: string, shading: boolean, warn: Warn, dye: Dye | null = null): Promise<BlockParts> {
  const def = getBlock(id);
  let faces: ResolvedBlockFaces;
  if (def) {
    faces = resolveBlockFaces(def);
  } else {
    const model = await loadModelParts(resources, id, shading, warn, dye);
    if (model) return model;
    warn(`block ${id} is not in the block catalog; a placeholder is used`);
    const missing: FaceTexture = { texture: PLACEHOLDER_TEXTURE };
    faces = { faces: { up: missing, down: missing, north: missing, south: missing, east: missing, west: missing }, render: 'opaque' };
  }
  const groups: Group[] = FACES.map((face) => ({ face, tex: faces.faces[face], overlay: false }));
  if (faces.sideOverlay) for (const face of SIDES) groups.push({ face, tex: faces.sideOverlay, overlay: true });
  const textures = new Map<string, { tex: THREE.Texture; overlay: boolean }>();
  for (const grp of groups) {
    const key = grp.tex.texture + (grp.overlay ? '#overlay' : '');
    if (textures.has(key)) continue;
    const tex = def ? await resources.texture(grp.tex.texture, warn) : resources.placeholderTexture();
    textures.set(key, { tex, overlay: grp.overlay });
  }
  const textureIds = [...textures.keys()];
  const faceTextures = Object.fromEntries(FACES.map((face) => [face, textures.get(faces.faces[face].texture)!.tex])) as Record<Face, THREE.Texture>;
  return {
    geometry: (on = shading) => buildCubeGeometry(groups, textureIds, on ? FACE_SHADE : null, dye),
    guiGeometry: () => buildCubeGeometry(groups, textureIds, GUI_FACE_SHADE, dye),
    textures,
    textureIds,
    render: faces.render,
    faceTextures,
  };
}

/** ctx.resources.blockParticle(state)：模型里写的粒子贴图；没写、没有素材时按方块目录取底面的 */
export async function blockParticle(resources: EngineResources, state: string, opts: { textures?: TextureSwaps } | undefined, warn: Warn): Promise<BlockParticle> {
  if (typeof state !== 'string' || state.length === 0 || state.length > 4096) throw new TypeError('invalid block state');
  resources = resources.withTextures(opts?.textures);
  const baked = await resources.blockModel(state).catch(() => null);
  const quads = baked && baked.fallback !== 'placeholder' ? bakedBlockQuads(baked) : [];
  const def = getBlock(state.replace(/\[.*$/, ''));
  const down = def && resolveBlockFaces(def).faces.down;
  const id = baked?.particle ?? down?.texture ?? (quads.find((q) => q.dir === 'down') ?? quads[0])?.texture ?? PLACEHOLDER_TEXTURE;
  const tint = quads.find((q) => q.texture === id && q.tint)?.tint ?? (down?.texture === id && down.tint ? tintRgb(down.tint) : [1, 1, 1]);
  const texture = id === PLACEHOLDER_TEXTURE ? resources.placeholderTexture() : await resources.texture(id, warn);
  return { texture, color: `#${tint.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}` };
}

function partMaterials(parts: BlockParts, instanced: boolean): THREE.MeshBasicMaterial[] {
  return parts.textureIds.map((k) => {
    const t = parts.textures.get(k)!;
    const material = makeMaterial(t.tex, t.render ?? parts.render, t.overlay, instanced);
    if (k !== PLACEHOLDER_TEXTURE) markPaintable(material, k.replace(/#overlay$/, ''));
    return material;
  });
}

/**
 * 可选句柄的前置检查（04-templates.md 4.5）：这些贴图在资源栈里是否都有。逐个按可选贴图去问，缺的不记警告；
 * 都有时它们已经进了贴图缓存，随后建句柄时直接取到。
 */
export async function texturesPresent(resources: EngineResources, ids: readonly string[] | null, warn: Warn): Promise<boolean> {
  if (!ids || ids.length === 0) return false;
  const found = await Promise.all(ids.map((tex) => resources.texture(tex, warn, true)));
  return found.every((t) => t !== null);
}

/** ctx.resources.block(id, { shading, optional })（04-templates.md 4.5） */
export async function createBlockHandle(resources: EngineResources, id: string, opts: { shading?: boolean; optional: true; textures?: TextureSwaps; clean?: number; color?: string }, warn: Warn): Promise<BlockHandle | null>;
export async function createBlockHandle(resources: EngineResources, id: string, opts: { shading?: boolean; optional?: boolean; textures?: TextureSwaps; clean?: number; color?: string } | undefined, warn: Warn): Promise<BlockHandle>;
export async function createBlockHandle(resources: EngineResources, id: string, opts: { shading?: boolean; optional?: boolean; textures?: TextureSwaps; clean?: number; color?: string } | undefined, warn: Warn): Promise<BlockHandle | null> {
  if (typeof id !== 'string' || id.length === 0 || id.length > 256) throw new TypeError('invalid block id');
  resources = resources.withTextures(opts?.textures).withClean(opts?.clean);
  // 可选：方块目录里没有、或者它要的贴图（按方块目录）在资源栈里不全时返回 null，不记警告
  if (opts?.optional === true && !(await texturesPresent(resources, blockRequiredTextures(id), warn))) return null;
  const parts = await loadParts(resources, id, opts?.shading !== false, warn, parseDye(opts?.color));
  return {
    single() {
      return markLayer(new THREE.Mesh(parts.geometry(), partMaterials(parts, false)), 'terrain', id);
    },
    instanced(count) {
      if (!Number.isInteger(count) || count < 1 || count > 100_000) throw new RangeError('instance count must be an integer between 1 and 100000');
      const batch = createInstances(parts.geometry(), partMaterials(parts, true), count);
      markLayer(batch.object, 'terrain', id);
      return batch;
    },
    faceTexture(face) {
      if (!(FACES as readonly string[]).includes(face)) throw new TypeError(`invalid block face: ${String(face)}`);
      return parts.faceTextures[face];
    },
  };
}

/**
 * 方块 ID 当物品（ItemHandle，04-templates.md 4.5）：model 是和 BlockHandle.single() 一样的立方体（带面明暗）；
 * gui 是物品栏里的样子：立方体按 GUI_BLOCK_ROTATION_DEG 转、缩到 GUI_BLOCK_SCALE，面明暗用 GUI_FACE_SHADE，
 * 包在一个 Group 里（模板改这个 Group 的位置、缩放、朝向，不会盖掉里面的界面视角）。
 */
export async function createBlockItem(resources: EngineResources, id: string, warn: Warn): Promise<{ model(shading?: boolean): THREE.Object3D; gui(): THREE.Object3D }> {
  const parts = await loadParts(resources, id, true, warn);
  return {
    model: (shading = true) => new THREE.Mesh(parts.geometry(shading), partMaterials(parts, false)),
    gui() {
      const mesh = new THREE.Mesh(parts.guiGeometry(), partMaterials(parts, false));
      const [x, y, z] = GUI_BLOCK_ROTATION_DEG.map(THREE.MathUtils.degToRad) as [number, number, number];
      mesh.rotation.set(x, y, z, 'XYZ');
      mesh.scale.setScalar(GUI_BLOCK_SCALE);
      const group = new THREE.Group();
      group.add(mesh);
      return group;
    },
  };
}

function createInstances(geometry: THREE.BufferGeometry, materials: THREE.Material[], count: number): BlockInstances {
  const opacity = new Float32Array(count).fill(1);
  const opacityAttr = new THREE.InstancedBufferAttribute(opacity, 1);
  geometry.setAttribute('instanceOpacity', opacityAttr);
  const mesh = new THREE.InstancedMesh(geometry, materials, count);
  // 实例分散在整个舞台上，包围球没有意义
  mesh.frustumCulled = false;
  // 包围球固定在原点：Three 在第一次渲染时按当时的实例矩阵算包围球并缓存下来，透明队列按它的中心排序。
  // 不固定的话，几组实例之间的绘制顺序（以及深度相等时谁胜出）取决于这个 Worker 先渲染了哪一帧，
  // 画面就不再是时间的纯函数（docs/decisions.md M3“实例包围球与绘制顺序”）。
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1e9);
  const white = new THREE.Color(1, 1, 1);
  for (let i = 0; i < count; i++) mesh.setColorAt(i, white);
  const tmp = new THREE.Color();
  let dirtyColor = true;
  let dirtyOpacity = true;
  let dirtyMatrix = true;
  const check = (i: number) => {
    if (!Number.isInteger(i) || i < 0 || i >= count) throw new RangeError(`instance index out of range: ${i}`);
  };
  return {
    object: mesh,
    count,
    setMatrix(i, matrix) {
      check(i);
      mesh.setMatrixAt(i, matrix);
      dirtyMatrix = true;
    },
    setOpacity(i, value) {
      check(i);
      opacity[i] = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
      dirtyOpacity = true;
    },
    setTint(i, color) {
      check(i);
      mesh.setColorAt(i, tmp.set(color));
      dirtyColor = true;
    },
    commit() {
      if (dirtyMatrix) mesh.instanceMatrix.needsUpdate = true;
      if (dirtyColor && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (dirtyOpacity) opacityAttr.needsUpdate = true;
      dirtyMatrix = dirtyColor = dirtyOpacity = false;
    },
  };
}
