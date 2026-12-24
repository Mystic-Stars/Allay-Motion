// 物品（docs/02-engine.md 2.8）：把 16×16 贴图按不透明像素挤出 1 像素厚度的网格。
// 正反面各一层（用 alphaTest 抠出形状），四周补侧壁；同一行（列）上相邻、同色、同朝向的侧壁合并成一个四边形。
// 高度为 1，厚度为 1/16，中心在原点。方块 ID 按方块渲染（03-assets.md 3.7），物品栏视角见 blocks.ts 的 createBlockItem。
import { groupLines } from './look-lines';
import { registerLit, setGloss } from './lighting';
import { markLayer } from './shaders/scene';
import { getBlock, getItem, itemRequiredTextures, normalizeResourceId, PLACEHOLDER_TEXTURE, type BakedQuad, type ItemDisplay, type ItemModelPart, type RenderType, type ResolvedItemModel } from '@allay/assets';
import type { ItemHandle, TextureSwaps } from '@allay/template-sdk';
import * as THREE from 'three';
import { addGlint, DEFAULT_GLINT_ITEMS, iconGlintClock, loadGlintTexture } from './glint';
import { createBlockItem, FACE_SHADE, GUI_BLOCK_ROTATION_DEG, GUI_BLOCK_SCALE, GUI_FACE_SHADE, makeMaterial, texturesPresent } from './blocks';
import { textureRenderClass } from './structure-mesh';
import { createEntityModel, specialEntity } from './entity';
import type { BannerLayer } from './entity-models';
import { GUI_FLAT_ITEM_LIGHTS, GUI_ITEM_LIGHTS } from './player-model';
import { markPaintable, markShape } from './paint';
import { displayTexture, textureInfo, type EngineResources, type TextureInfo, type Warn } from './resources';

/** 侧壁的明暗（与方块的面明暗同一套系数，sRGB 空间） */
const WALL_SHADE = { top: 1.0, bottom: 0.5, left: 0.6, right: 0.6 } as const;

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** 第 0 帧里 (x, y)（左上为原点）的 RGBA */
function pixelAt(info: TextureInfo, x: number, y: number): number {
  const o = (y * info.width + x) * 4;
  const p = info.pixels;
  return ((p[o]! << 24) | (p[o + 1]! << 16) | (p[o + 2]! << 8) | p[o + 3]!) >>> 0;
}

/** 物品网格。纯函数：同一张图永远得到同一个几何体 */
export function buildItemGeometry(info: TextureInfo, shading = true): THREE.BufferGeometry {
  const wall = shading ? WALL_SHADE : { top: 1, bottom: 1, left: 1, right: 1 };
  const W = info.frameWidth;
  const H = info.frameHeight;
  const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && (info.pixels[(y * info.width + x) * 4 + 3] ?? 0) >= 128;
  const s = 1 / H;
  const halfW = (W * s) / 2;
  const depth = 1 / 16;
  const zf = depth / 2;
  const pos: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const quad = (corners: readonly (readonly [number, number, number])[], uvs: readonly number[], shade: number) => {
    const base = pos.length / 3;
    const k = srgbToLinear(shade);
    corners.forEach((c, i) => {
      pos.push(c[0], c[1], c[2]);
      uv.push(uvs[i * 2]!, uvs[i * 2 + 1]!);
      color.push(k, k, k);
    });
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  // 像素 (x, y) 的左上角在网格坐标里的位置
  const X = (x: number) => -halfW + x * s;
  const Y = (y: number) => 0.5 - y * s;
  // 贴图 UV：u = x / W，v = 1 - y / H（贴图在 CPU 上翻过行）
  const U = (x: number) => x / W;
  const V = (y: number) => 1 - y / H;

  // 正面（+z）和背面（−z，左右镜像，和游戏一样从背后看是反的）
  quad([[X(0), Y(H), zf], [X(W), Y(H), zf], [X(W), Y(0), zf], [X(0), Y(0), zf]], [0, 0, 1, 0, 1, 1, 0, 1], 1);
  quad([[X(W), Y(H), -zf], [X(0), Y(H), -zf], [X(0), Y(0), -zf], [X(W), Y(0), -zf]], [1, 0, 0, 0, 0, 1, 1, 1], 1);

  // 上下侧壁：逐行扫描，合并相邻同色的像素
  for (const dir of ['top', 'bottom'] as const) {
    for (let y = 0; y < H; y++) {
      let x = 0;
      while (x < W) {
        const exposed = (xx: number) => opaque(xx, y) && !opaque(xx, dir === 'top' ? y - 1 : y + 1);
        if (!exposed(x)) {
          x++;
          continue;
        }
        const c = pixelAt(info, x, y);
        let x1 = x + 1;
        while (x1 < W && exposed(x1) && pixelAt(info, x1, y) === c) x1++;
        const yy = dir === 'top' ? Y(y) : Y(y + 1);
        const vc = V(y + 0.5);
        if (dir === 'top') quad([[X(x), yy, zf], [X(x1), yy, zf], [X(x1), yy, -zf], [X(x), yy, -zf]], [U(x), vc, U(x1), vc, U(x1), vc, U(x), vc], wall.top);
        else quad([[X(x), yy, -zf], [X(x1), yy, -zf], [X(x1), yy, zf], [X(x), yy, zf]], [U(x), vc, U(x1), vc, U(x1), vc, U(x), vc], wall.bottom);
        x = x1;
      }
    }
  }
  // 左右侧壁：逐列扫描
  for (const dir of ['left', 'right'] as const) {
    for (let x = 0; x < W; x++) {
      let y = 0;
      while (y < H) {
        const exposed = (yy: number) => opaque(x, yy) && !opaque(dir === 'left' ? x - 1 : x + 1, yy);
        if (!exposed(y)) {
          y++;
          continue;
        }
        const c = pixelAt(info, x, y);
        let y1 = y + 1;
        while (y1 < H && exposed(y1) && pixelAt(info, x, y1) === c) y1++;
        const xx = dir === 'left' ? X(x) : X(x + 1);
        const uc = U(x + 0.5);
        if (dir === 'left') quad([[xx, Y(y1), -zf], [xx, Y(y1), zf], [xx, Y(y), zf], [xx, Y(y), -zf]], [uc, V(y1), uc, V(y1), uc, V(y), uc, V(y)], wall.left);
        else quad([[xx, Y(y1), zf], [xx, Y(y1), -zf], [xx, Y(y), -zf], [xx, Y(y), zf]], [uc, V(y1), uc, V(y1), uc, V(y), uc, V(y)], wall.right);
        y = y1;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/**
 * 平面物品一层的材质：游戏里物品按半透明画（直通 alpha 混合，透明度不到 0.1 的丢掉），彩色玻璃板这种半透明的贴图要透出来；
 * 只有全透明、全不透明像素的贴图和以前的镂空一样
 */
function itemLayerMaterial(map: THREE.Texture): THREE.MeshBasicMaterial {
  return registerLit(new THREE.MeshBasicMaterial({ map, vertexColors: true, alphaTest: 0.1, transparent: true }));
}

/** 平面物品的一层；id 是这张贴图的资源 ID，占位的没有。编辑纹理时按改过的像素重做厚度 */
function itemLayerMesh(info: TextureInfo, texture: THREE.Texture, shading: boolean, id: string | null): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const mesh = new THREE.Mesh(buildItemGeometry(info, shading), itemLayerMaterial(displayTexture(texture)));
  if (id !== null) markPaintable(mesh.material, id);
  markShape(mesh, (pixels) => buildItemGeometry({ ...info, pixels }, shading));
  return mesh;
}

/** 场景开了高光时反光的物品：金属和宝石做的工具、武器、装备、锭。木头、皮革的不算 */
export function itemGloss(id: string): number {
  const name = id.replace(/^.*:/, '');
  if (/^(wooden|leather|stone)_/.test(name)) return 0;
  return /(^|_)(sword|pickaxe|axe|shovel|hoe|spear|trident|mace|shears|shield|bucket|helmet|chestplate|leggings|boots|horse_armor|ingot|nugget|diamond|emerald|totem_of_undying)$/.test(name) ? 0.9 : 0;
}

/** ctx.resources.item(id, { optional })（04-templates.md 4.5） */
export async function createItemHandle(resources: EngineResources, id: string, warn: Warn, optional: true, textures?: TextureSwaps): Promise<ItemHandle | null>;
export async function createItemHandle(resources: EngineResources, id: string, warn: Warn, optional?: boolean, textures?: TextureSwaps): Promise<ItemHandle>;
export async function createItemHandle(resources: EngineResources, id: string, warn: Warn, optional = false, textures?: TextureSwaps): Promise<ItemHandle | null> {
  resources = resources.withTextures(textures);
  const base = await createItemHandleBase(resources, id, warn, optional);
  if (!base) return null;
  // 附魔光效（glint.ts）：single({ glint }) 不写时按物品自带的（附魔金苹果、附魔书这些默认就有）
  const glint = await loadGlintTexture(resources, 'item', warn);
  const byDefault = DEFAULT_GLINT_ITEMS.has(normalizeResourceId(id) ?? id);
  return {
    kind: base.kind,
    single(opts) {
      const object = markLayer(base.single(opts), opts?.view === 'gui' ? 'overlay' : 'hand', id);
      const glinted = opts?.glint ?? byDefault;
      const gloss = glinted ? 1 : itemGloss(id);
      if (gloss > 0 && opts?.view !== 'gui')
        object.traverse((o) => {
          if (o instanceof THREE.Mesh) for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as THREE.Material[]) setGloss(m, gloss);
        });
      if (glint && glinted) addGlint(object, glint, 'item', resources);
      return object;
    },
  };
}

async function createItemHandleBase(resources: EngineResources, id: string, warn: Warn, optional: boolean): Promise<ItemHandle | null> {
  if (typeof id !== 'string' || id.length === 0 || id.length > 256) throw new TypeError('invalid item id');
  const required = itemRequiredTextures(id);
  // 两份目录里都没有：按资源栈里的物品定义和模型画（F4，03-assets.md 3.7.1）
  if (required === null) {
    const resolved = await resources.itemModel(normalizeResourceId(id) ?? id);
    if (resolved) {
      const ids = [...new Set([...resolved.model, ...resolved.gui].flatMap((p) => partTextures(p, [])))];
      // 可选：要的贴图在资源栈里不全时返回 null，不记警告
      if (optional && !(await texturesPresent(resources, ids, warn))) return null;
      return createModelItem(resources, resolved, warn);
    }
  }
  // 可选：两份目录里都没有、或者它要的贴图（按目录，方块 ID 取方块的贴图）在资源栈里不全时返回 null，不记警告
  if (optional && !(await texturesPresent(resources, required, warn))) return null;
  const def = getItem(id);
  if (!def && getBlock(id)) {
    const block = await createBlockItem(resources, id, warn);
    return { kind: 'block', single: (opts) => (itemView(opts) === 'gui' ? block.gui() : block.model(opts?.shading !== false)) };
  }
  let texture: THREE.Texture;
  if (def) {
    texture = await resources.texture(normalizeResourceId(def.tex) ?? def.tex, warn);
  } else {
    warn(`item ${id} is not in the item catalog; a placeholder is used`);
    texture = resources.placeholderTexture();
  }
  const info = textureInfo(texture);
  if (!info) throw new Error('texture without pixel data');
  return {
    kind: 'item',
    // 平面物品在物品栏里也是正对镜头的平面，两种视角相同
    single(opts) {
      itemView(opts);
      return itemLayerMesh(info, texture, opts?.shading !== false, def ? (normalizeResourceId(def.tex) ?? def.tex) : null);
    },
  };
}

// ---- 物品栏的图标（结构编辑器的创造物品栏、生存背包） ----

/** 一格的图标：物品 ID、按着色来源换的颜色（药水按颜色叠层：{ potion: [r, g, b] }，sRGB 0–1）、要不要光效 */
export interface ItemIconSpec {
  id: string;
  tints?: Readonly<Record<string, readonly [number, number, number]>>;
  glint?: boolean;
  /** 旗帜的图案（不祥旗帜）；不写只有底色 */
  banner?: readonly BannerLayer[];
}

/**
 * 物品栏视角（gui）的物品，按资源栈里的物品定义和模型画（F4）；边长 1、中心在原点，正面朝 +z（游戏的物品栏一格 16 像素对应 1）。
 * 物品定义只有特殊模型（床、箱子、旗帜、头颅这些）或资源栈里没有时为 null，调用方自己退回别的画法
 */
export async function createItemIcon(resources: EngineResources, spec: ItemIconSpec, warn: Warn): Promise<THREE.Object3D | null> {
  const resolved = await resources.itemModel(normalizeResourceId(spec.id) ?? spec.id);
  if (!resolved || resolved.gui.length === 0) return null;
  const object = (await createModelItem(resources, resolved, warn, spec)).single({ view: 'gui' });
  if (spec.glint) {
    const glint = await loadGlintTexture(resources, 'item', warn);
    if (glint) addGlint(object, glint, 'item', iconGlintClock(glint));
  }
  return object;
}

// ---- 按物品模型画（F4） ----

function partTextures(part: ItemModelPart, banner: readonly BannerLayer[]): string[] {
  if (part.type === 'special') {
    const e = specialEntity(part, banner);
    return e ? [e.texture, ...e.layers.map((l) => (typeof l.texture === 'string' ? l.texture : '')).filter(Boolean)] : [];
  }
  return part.type === 'generated' ? part.layers.map((l) => l.texture) : part.quads.map((q) => q.texture).filter((t) => t !== PLACEHOLDER_TEXTURE);
}

/** 物品模型的句柄：两种视角各自的部分叠在一个 Group 里（平面物品的层按顺序往前偏，避免共面打架） */
async function createModelItem(resources: EngineResources, resolved: ResolvedItemModel, warn: Warn, spec?: Pick<ItemIconSpec, 'tints' | 'banner'>): Promise<ItemHandle> {
  const tints = spec?.tints;
  const banner = spec?.banner ?? [];
  for (const w of resolved.warnings) warn(w);
  const textures = new Map<string, THREE.Texture>();
  for (const part of [...resolved.model, ...resolved.gui]) {
    for (const t of partTextures(part, banner)) if (!textures.has(t)) textures.set(t, await resources.texture(t, warn));
  }
  const tex = (id: string) => textures.get(id) ?? resources.placeholderTexture();
  const build = (parts: readonly ItemModelPart[], view: 'model' | 'gui', shading: boolean): THREE.Object3D => {
    const group = new THREE.Group();
    let layer = 0;
    for (const part of parts) {
      if (part.type === 'generated') {
        for (const l of part.layers) {
          const t = tex(l.texture);
          const info = textureInfo(t);
          if (!info) continue;
          const mesh = itemLayerMesh(info, t, shading, l.texture);
          const material = mesh.material;
          const tint = (l.tintKind ? tints?.[l.tintKind] : undefined) ?? l.tint;
          if (tint) material.color.setRGB(tint[0], tint[1], tint[2], THREE.SRGBColorSpace);
          if (layer > 0) {
            material.polygonOffset = true;
            material.polygonOffsetFactor = -layer;
            material.polygonOffsetUnits = -layer;
          }
          groupLines(group, material);
          group.add(mesh);
          layer++;
        }
      } else if (part.type === 'special') {
        const o = buildSpecialObject(part, view, tex, banner);
        if (o) group.add(o);
      } else {
        group.add(buildElementsObject(part, view, tex, shading));
      }
    }
    return group;
  };
  return {
    kind: resolved.model.some((p) => p.type !== 'generated') ? 'block' : 'item',
    single(opts) {
      const view = itemView(opts);
      return build(view === 'gui' ? resolved.gui : resolved.model, view, opts?.shading !== false);
    },
  };
}

/**
 * 带元素的物品模型：面按贴图分组，中心挪到原点（同方块物品，边长 1 的格子）。
 * gui 视角按模型的 display.gui 转、移、缩（没写时同方块物品的物品栏视角），面明暗用物品栏的那套
 */
function buildElementsObject(part: Extract<ItemModelPart, { type: 'elements' }>, view: 'model' | 'gui', tex: (id: string) => THREE.Texture, shading: boolean): THREE.Object3D {
  const shades = view === 'gui' ? GUI_FACE_SHADE : FACE_SHADE;
  const byTexture = new Map<string, BakedQuad[]>();
  for (const q of part.quads) {
    const list = byTexture.get(q.texture);
    if (list) list.push(q);
    else byTexture.set(q.texture, [q]);
  }
  const keys = [...byTexture.keys()].sort();
  const pos: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const baked: number[] = [];
  const g = new THREE.BufferGeometry();
  const materials: THREE.Material[] = [];
  keys.forEach((key, gi) => {
    const start = index.length;
    for (const q of byTexture.get(key)!) {
      const base = pos.length / 3;
      const k = q.shade && shading ? shades[q.dir] : 1;
      const t = q.tint ?? [1, 1, 1];
      const c = [srgbToLinear(k * t[0]), srgbToLinear(k * t[1]), srgbToLinear(k * t[2])] as const;
      for (let i = 0; i < 4; i++) {
        pos.push(q.pos[i * 3]! - 0.5, q.pos[i * 3 + 1]! - 0.5, q.pos[i * 3 + 2]! - 0.5);
        uv.push(q.uv[i * 2]!, q.uv[i * 2 + 1]!);
        color.push(c[0], c[1], c[2]);
        baked.push(k);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    g.addGroup(start, index.length - start, gi);
    const t = key === PLACEHOLDER_TEXTURE ? null : tex(key);
    const render: RenderType = t ? textureRenderClass(t) : 'opaque';
    const material = makeMaterial(t ?? tex(key), render, false, false);
    if (t) markPaintable(material, key);
    materials.push(material);
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  if (shades === FACE_SHADE) g.userData.faceShade = new Float32Array(baked);
  const mesh = new THREE.Mesh(g, materials);
  if (view === 'model') return mesh;
  return guiDisplay(mesh, part.gui);
}

/**
 * 实体渲染的物品（头颅）：F5 的实体模型，模型像素 /16 后乘物品定义的 transformation，再把 0–1 的格子中心挪到原点（同带元素的模型）。
 * gui 视角按 base 模型的 display.gui 放，光用物品栏的 GUI_ITEM_LIGHTS；model 视角用世界的光
 */
function buildSpecialObject(part: Extract<ItemModelPart, { type: 'special' }>, view: 'model' | 'gui', tex: (id: string) => THREE.Texture, banner: readonly BannerLayer[]): THREE.Object3D | null {
  const e = specialEntity(part, banner);
  if (!e) return null;
  const matrix = new THREE.Matrix4()
    .makeTranslation(-0.5, -0.5, -0.5)
    .multiply(new THREE.Matrix4().fromArray(part.transform))
    .multiply(new THREE.Matrix4().makeScale(1 / 16, 1 / 16, 1 / 16));
  const layers = e.layers.map((layer) => ({ layer, texture: tex(layer.texture as string) }));
  const lights = part.guiLight === 'front' ? GUI_FLAT_ITEM_LIGHTS : GUI_ITEM_LIGHTS;
  const model = createEntityModel(e.def, tex(e.texture), { matrix, layers, ...(view === 'gui' ? { lights } : {}) });
  model.setPose({ controls: e.controls });
  const ids = new Map([[tex(e.texture), e.texture], ...layers.map(({ layer, texture }) => [texture, layer.texture as string] as const)]);
  model.object.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const material = o.material as THREE.ShaderMaterial;
    const id = ids.get((material.uniforms?.map?.value ?? null) as THREE.Texture);
    if (id) markPaintable(material, id);
  });
  if (view === 'model') return model.object;
  return guiDisplay(model.object, part.gui);
}

/** 物品栏视角：按 display.gui 转、移、缩（没写时同方块物品的物品栏视角），包在一个 Group 里 */
function guiDisplay(mesh: THREE.Object3D, d: ItemDisplay | null): THREE.Object3D {
  const [rx, ry, rz] = (d?.rotation ?? GUI_BLOCK_ROTATION_DEG).map(THREE.MathUtils.degToRad) as [number, number, number];
  mesh.rotation.set(rx, ry, rz, 'XYZ');
  if (d) {
    mesh.scale.set(d.scale[0], d.scale[1], d.scale[2]);
    mesh.position.set(d.translation[0] / 16, d.translation[1] / 16, d.translation[2] / 16);
  } else mesh.scale.setScalar(GUI_BLOCK_SCALE);
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}

/** single() 的 view 参数（04-templates.md 4.5）；不认识的值抛 TypeError */
function itemView(opts: { view?: 'model' | 'gui' } | undefined): 'model' | 'gui' {
  const view = opts?.view ?? 'model';
  if (view !== 'model' && view !== 'gui') throw new TypeError(`invalid item view: ${String(view)}`);
  return view;
}
