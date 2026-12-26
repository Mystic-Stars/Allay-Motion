// 结构编辑器的视口（docs/structures.md 13.3）：在它自己的 Worker 里、画到 OffscreenCanvas 上。
// 和模板没有关系：不装载任何模板代码，也不经过模板接口（硬性规则 3、1.6 第 7 条不受影响）。
// 网格用和模板同一个网格器（structure-mesh.ts），按 16³ 分块各建一份；改了几格只重建它们所在（和贴着的）分块。
// 贴图经宿主的 resolveResource 取，和预览一样。
import { BlockEntityDataSchema, PLACEHOLDER_TEXTURE, potionColor, stackHasGlint, type BakedBlock, type BlockEntityData, type CreativeStack, type StructureData } from '@allay/assets';
import { OMINOUS_BANNER_LAYERS } from './entity-models';
import { DEFAULT_GLINT_ITEMS } from './glint';
import type { SkinValue } from '@allay/template-sdk';
import * as THREE from 'three';
import { attachArmor, setArmorLights } from './player-armor';
import { attachHeadBlock, attachHeadSkull, wornToArmor, type Worn } from './player-worn';
import { createPlayerModel, followMouse, idleArms, loadSkin, uiEntityMatrix, UI_ENTITY_LIGHTS, type PlayerModel } from './player-model';
import { createItemIcon, type ItemIconSpec } from './items';
import { EngineResources, type ResolveResource } from './resources';
import { buildStructureObject, planStructureMesh, StructureBudgetError, textureRenderClass, type StructureObject } from './structure-mesh';
import { parseStructurePayload } from './structure-payload';
import { createGlyphSource, rasterizeText, SUB } from './text';
import { BakedBlocksSchema } from '@allay/assets';
import { blockEntityCells, withBlockEntities } from './block-entities';
import { blockEntityItemCells } from './block-entity-items';
import { withSignText } from './sign-text';

/** 分块边长（格），和桌面端 pick.ts 的 CHUNK 一致 */
export const VIEW_CHUNK = 16;

export interface ViewCamera {
  mode: 'ortho' | 'persp';
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  /** 透视的竖直视角（度） */
  fov: number;
  /** 正交时视口的高度（格） */
  orthoHeight: number;
  /**
   * 第一人称的视角摇晃（游戏的 bobView）：观察空间里的 4 × 4 矩阵（列主序 16 个数），乘在相机变换之前（裁剪 = 投影 × 摇晃 × 观察）。
   * 不给就不摇
   */
  bob?: readonly number[];
  /** 手里方块的模型视图矩阵（观察空间，列主序 16 个数；方块的 [0,1]³ 先移到中心）；null 或不给时不画手里的方块 */
  hand?: readonly number[] | null;
}

export interface ViewStats {
  /** 网格里画出来的方块数（至少有一个面看得见的）：只是渲染统计，界面上的“方块数”用 StructureData.stats.solid */
  drawnBlocks: number;
  triangles: number;
  drawCalls: number;
  warnings: string[];
}

/** 一批图标画在一张图里（renderIcons） */
export interface IconSheet {
  sheet: ImageBitmap;
  cols: number;
  /** 每格的像素边长 */
  size: number;
  cells: (number | null)[];
  /** 这一批的耗时：取贴图、渲染（毫秒） */
  stats: { count: number; textureMs: number; renderMs: number };
}

/** 一次编辑：调色板（整张，含新加的项）和新加项的烘焙结果、改了哪些格子 */
export interface ViewEdits {
  palette: string[];
  /** 从下标 bakedFrom 起的烘焙结果（新加的调色板项） */
  bakedFrom: number;
  baked: unknown[];
  /** [格子下标, 新的调色板下标] */
  cells: [number, number][];
  /** 改了的格子里带方块实体数据的（旗帜图案、陶片等）：[格子下标, 数据]，在 cells 之后生效 */
  entities?: [number, BlockEntityData][];
}

const key = (cx: number, cy: number, cz: number) => `${cx},${cy},${cz}`;
/** 编辑器里告示牌文字贴图的 ID 键（一个视口一张，重排时换掉） */
const SIGN_TEXT_KEY = 'view';

export class StructureView {
  private renderer: THREE.WebGLRenderer | null = null;
  private resources: EngineResources | null = null;
  private readonly scene = new THREE.Scene();
  private readonly persp = new THREE.PerspectiveCamera(35, 1, 0.05, 8000);
  private readonly ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 8000);
  private camera: THREE.Camera = this.ortho;
  private aspect = 1;
  private orthoHeight = 10;
  private readonly chunks = new Map<string, StructureObject>();
  private readonly chunkGroup = new THREE.Group();
  private readonly helpers = new THREE.Group();
  private hover: THREE.LineSegments | null = null;
  private data: StructureData | null = null;
  private baked: (BakedBlock | null)[] = [];
  /** 带方块实体数据的格子（改了那一格就去掉） */
  private cells = new Map<number, BakedBlock>();
  /** 其中有告示牌文字的格子（文字贴图整张重排） */
  private signCells = new Set<number>();
  private readonly textures = new Map<string, THREE.Texture>();
  private missing = new Set<string>();
  private generation = 0;
  private triangles = new Map<string, number>();
  private drawn = new Map<string, number>();
  private budgetWarning: string | null = null;

  init(canvas: OffscreenCanvas, width: number, height: number, pixelRatio: number, background: string, resolve: ResolveResource): void {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(2, Math.max(1, pixelRatio)));
    renderer.setSize(width, height, false);
    this.renderer = renderer;
    this.aspect = Math.max(1, width) / Math.max(1, height);
    this.resources = new EngineResources(resolve, () => undefined);
    this.setBackground(background);
    this.scene.add(this.chunkGroup, this.helpers);
  }

  setBackground(color: string): void {
    this.scene.background = new THREE.Color(/^#[0-9a-fA-F]{6}$/.test(color) ? color : '#202226');
  }

  /** 资源栈变了：清掉贴图缓存（下一次 setStructure 重新取） */
  setStamp(stamp: string): void {
    this.resources?.setStamp(stamp);
    this.textures.clear();
  }

  private async loadTextures(blocks: readonly (BakedBlock | null)[]): Promise<void> {
    const resources = this.resources!;
    const ids = new Set<string>();
    for (const b of blocks) if (b) for (const p of b.parts) for (const c of p.choices) for (const q of c.quads) if (!this.textures.has(q.texture)) ids.add(q.texture);
    await Promise.all(
      [...ids].map(async (t) => {
        const tex = t === PLACEHOLDER_TEXTURE ? null : await resources.texture(t, () => undefined, true);
        if (!tex && t !== PLACEHOLDER_TEXTURE) this.missing.add(t);
        this.textures.set(t, tex ?? resources.placeholderTexture());
      }),
    );
  }

  /** 整个结构重建（打开、新建时） */
  async setStructure(raw: { data: unknown; baked: unknown; warnings: readonly string[] }): Promise<ViewStats> {
    if (!this.resources) throw new Error('view not initialised');
    const gen = ++this.generation;
    const loaded = parseStructurePayload(raw);
    this.missing = new Set();
    const signs = await withSignText(this.resources, SIGN_TEXT_KEY, loaded.data, loaded.baked, loaded.data.blockEntities, loaded.cells, () => undefined);
    const signKeys = [...signs.cells.keys()].filter((i) => !loaded.cells.has(i));
    for (const [i, b] of await blockEntityItemCells(this.resources, loaded.data, loaded.baked, loaded.data.blockEntities, signs.cells, () => undefined)) signs.cells.set(i, b);
    if (signs.texture) this.textures.set(signs.texture.userData.allay.id as string, signs.texture);
    await this.loadTextures([...loaded.baked, ...new Set(signs.cells.values())]);
    if (gen !== this.generation) return this.stats([]);
    this.data = loaded.data;
    this.baked = loaded.baked;
    this.cells = signs.cells;
    this.signCells = new Set(signKeys);
    for (const c of this.chunks.values()) {
      c.object.removeFromParent();
      c.dispose();
    }
    this.chunks.clear();
    this.triangles.clear();
    this.drawn.clear();
    this.budgetWarning = null;
    const [X, Y, Z] = loaded.data.size;
    for (let cy = 0; cy < Math.ceil(Y / VIEW_CHUNK); cy++)
      for (let cz = 0; cz < Math.ceil(Z / VIEW_CHUNK); cz++) for (let cx = 0; cx < Math.ceil(X / VIEW_CHUNK); cx++) this.rebuildChunk(cx, cy, cz);
    this.rebuildHelpers(loaded.data.size);
    this.resources.applyAnimations(0);
    this.render();
    return this.stats([...loaded.warnings]);
  }

  /** 改了几格：更新本地的数据，只重建受影响的分块 */
  async applyEdits(edits: ViewEdits): Promise<ViewStats> {
    const data = this.data;
    if (!data) throw new Error('no structure');
    const newBaked = withBlockEntities(BakedBlocksSchema.parse(edits.baked));
    if (!Number.isInteger(edits.bakedFrom) || edits.bakedFrom !== this.baked.length || edits.bakedFrom + newBaked.length !== edits.palette.length) throw new TypeError('palette and baked blocks out of step');
    await this.loadTextures(newBaked);
    data.palette = [...edits.palette];
    this.baked = [...this.baked, ...newBaked];
    const [X, Y, Z] = data.size;
    const dirty = new Set<string>();
    for (const [index, p] of edits.cells) {
      if (!Number.isInteger(index) || index < 0 || index >= data.blocks.length || !Number.isInteger(p) || p < 0 || p >= data.palette.length) continue;
      data.blocks[index] = p;
      this.cells.delete(index);
      const x = index % X;
      const z = Math.floor(index / X) % Z;
      const y = Math.floor(index / (X * Z));
      for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        const nz = z + dz;
        if (nx < 0 || ny < 0 || nz < 0 || nx >= X || ny >= Y || nz >= Z) continue;
        dirty.add(key(Math.floor(nx / VIEW_CHUNK), Math.floor(ny / VIEW_CHUNK), Math.floor(nz / VIEW_CHUNK)));
      }
    }
    // 带方块实体数据的格子（粘贴的旗帜、撤销回来的陶罐）：校验，算出这几格自己的烘焙结果
    const withData = (edits.entities ?? []).flatMap(([index, raw]) => {
      const parsed = BlockEntityDataSchema.safeParse(raw);
      return Number.isInteger(index) && index >= 0 && index < data.blocks.length && parsed.success ? [{ index, data: parsed.data }] : [];
    });
    if (withData.length > 0) {
      const cells = blockEntityCells(data, this.baked, withData.sort((a, b) => a.index - b.index));
      // 营火、宝库上摆的物品
      for (const [index, b] of await blockEntityItemCells(this.resources!, data, this.baked, withData, cells, () => undefined)) cells.set(index, b);
      await this.loadTextures([...new Set(cells.values())]);
      for (const [index, b] of cells) this.cells.set(index, b);
    }
    // 视口自己那份方块实体数据跟着改（告示牌的文字要整张重排）
    const entities = new Map((data.blockEntities ?? []).map((e) => [e.index, e.data] as const));
    let signsChanged = false;
    for (const [index] of edits.cells) {
      if (entities.get(index)?.kind === 'sign') signsChanged = true;
      entities.delete(index);
    }
    for (const e of withData) {
      if (e.data.kind === 'sign') signsChanged = true;
      entities.set(e.index, e.data);
    }
    data.blockEntities = [...entities].sort((a, b) => a[0] - b[0]).map(([index, d]) => ({ index, data: d }));
    if (data.blockEntities.length === 0) delete data.blockEntities;
    if (signsChanged) {
      const before = this.signCells;
      for (const i of before) this.cells.delete(i);
      const signs = await withSignText(this.resources!, SIGN_TEXT_KEY, data, this.baked, data.blockEntities, new Map(), () => undefined);
      if (signs.texture) this.textures.set(signs.texture.userData.allay.id as string, signs.texture);
      await this.loadTextures([...new Set(signs.cells.values())]);
      for (const [i, b] of signs.cells) this.cells.set(i, b);
      this.signCells = new Set(signs.cells.keys());
      // 文字贴图换了：有告示牌的分块都重建
      for (const i of [...before, ...this.signCells]) {
        const x = i % X;
        const z = Math.floor(i / X) % Z;
        const y = Math.floor(i / (X * Z));
        dirty.add(key(Math.floor(x / VIEW_CHUNK), Math.floor(y / VIEW_CHUNK), Math.floor(z / VIEW_CHUNK)));
      }
    }
    for (const k of dirty) {
      const [cx, cy, cz] = k.split(',').map(Number) as [number, number, number];
      this.rebuildChunk(cx, cy, cz);
    }
    this.render();
    return this.stats([]);
  }

  private rebuildChunk(cx: number, cy: number, cz: number): void {
    const data = this.data!;
    const k = key(cx, cy, cz);
    const old = this.chunks.get(k);
    if (old) {
      old.object.removeFromParent();
      old.dispose();
      this.chunks.delete(k);
    }
    const min: [number, number, number] = [cx * VIEW_CHUNK, cy * VIEW_CHUNK, cz * VIEW_CHUNK];
    const max: [number, number, number] = [min[0] + VIEW_CHUNK, min[1] + VIEW_CHUNK, min[2] + VIEW_CHUNK];
    try {
      const plan = planStructureMesh(data, this.baked, { renderOf: (t) => textureRenderClass(this.textures.get(t) ?? this.resources!.placeholderTexture()), region: { min, max }, cells: this.cells });
      this.triangles.set(k, plan.triangles);
      this.drawn.set(k, plan.blockCount);
      if (plan.groups.length === 0) return;
      const textures = new Map<string, THREE.Texture>();
      for (const g of plan.groups) textures.set(g.texture, this.textures.get(g.texture) ?? this.resources!.placeholderTexture());
      const obj = buildStructureObject(plan, textures);
      this.chunks.set(k, obj);
      this.chunkGroup.add(obj.object);
    } catch (error) {
      if (!(error instanceof StructureBudgetError)) throw error;
      this.budgetWarning = error.message;
    }
  }

  private stats(warnings: string[]): ViewStats {
    let triangles = 0;
    let drawn = 0;
    let drawCalls = 0;
    for (const v of this.triangles.values()) triangles += v;
    for (const v of this.drawn.values()) drawn += v;
    for (const c of this.chunks.values()) drawCalls += c.drawCalls;
    const extra = [...(this.missing.size > 0 ? [`${this.missing.size} textures are missing`] : []), ...(this.budgetWarning ? [this.budgetWarning] : [])];
    return { drawnBlocks: drawn, triangles, drawCalls, warnings: [...warnings, ...extra] };
  }

  /** 地面网格（y = 0，每格一条线）和结构的包围框 */
  private rebuildHelpers(size: readonly [number, number, number]): void {
    for (const c of [...this.helpers.children]) {
      c.removeFromParent();
      const m = c as THREE.LineSegments;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    }
    this.hover = null;
    const [X, Y, Z] = size;
    const pts: number[] = [];
    for (let x = 0; x <= X; x++) pts.push(x, 0, 0, x, 0, Z);
    for (let z = 0; z <= Z; z++) pts.push(0, 0, z, X, 0, z);
    const grid = new THREE.BufferGeometry();
    grid.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.helpers.add(new THREE.LineSegments(grid, new THREE.LineBasicMaterial({ color: 0x5a5f66, transparent: true, opacity: 0.5 })));
    const box = new THREE.EdgesGeometry(new THREE.BoxGeometry(X, Y, Z));
    box.translate(X / 2, Y / 2, Z / 2);
    this.helpers.add(new THREE.LineSegments(box, new THREE.LineBasicMaterial({ color: 0x7c8590, transparent: true, opacity: 0.6 })));
  }

  /** 悬停的格子：一个略大一点的线框方块；null 时隐藏 */
  setHover(cell: readonly [number, number, number] | null, color = '#3CB7F4'): void {
    if (!this.hover) {
      const geom = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004));
      this.hover = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
      this.hover.renderOrder = 1e6;
      this.helpers.add(this.hover);
    }
    this.hover.visible = cell !== null;
    if (cell) this.hover.position.set(cell[0] + 0.5, cell[1] + 0.5, cell[2] + 0.5);
    (this.hover.material as THREE.LineBasicMaterial).color.set(/^#[0-9a-fA-F]{6}$/.test(color) ? color : '#3CB7F4');
    this.render();
  }

  private selection: THREE.LineSegments | null = null;

  /** 框选的范围（两头都含，格坐标）：一个不被遮挡的线框；null 时隐藏 */
  setSelection(box: { min: readonly [number, number, number]; max: readonly [number, number, number] } | null, color = '#3CB7F4'): void {
    if (this.selection) {
      this.selection.removeFromParent();
      this.selection.geometry.dispose();
      (this.selection.material as THREE.Material).dispose();
      this.selection = null;
    }
    if (box) {
      const sx = box.max[0] - box.min[0] + 1;
      const sy = box.max[1] - box.min[1] + 1;
      const sz = box.max[2] - box.min[2] + 1;
      const geom = new THREE.EdgesGeometry(new THREE.BoxGeometry(sx + 0.02, sy + 0.02, sz + 0.02));
      geom.translate(box.min[0] + sx / 2, box.min[1] + sy / 2, box.min[2] + sz / 2);
      this.selection = new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#3CB7F4', depthTest: false, transparent: true }));
      this.selection.renderOrder = 1e6;
      this.scene.add(this.selection);
    }
    this.render();
  }

  setCamera(cam: ViewCamera): void {
    const pos = cam.position;
    const target = cam.target;
    if (cam.mode === 'persp') {
      this.persp.fov = Math.min(120, Math.max(10, cam.fov));
      this.camera = this.persp;
    } else {
      this.orthoHeight = Math.max(0.5, cam.orthoHeight);
      this.camera = this.ortho;
    }
    this.camera.position.set(pos[0], pos[1], pos[2]);
    // lookAt 从世界矩阵取相机位置；自动更新关着，要先把新位置写进矩阵，否则朝向按上一次的位置算
    this.camera.updateMatrix();
    this.camera.lookAt(target[0], target[1], target[2]);
    // 相机矩阵自己算：第一人称的摇晃乘在观察空间里（相机的世界矩阵 × 摇晃的逆）
    this.camera.updateMatrix();
    if (cam.bob && cam.bob.length === 16 && cam.bob.every(Number.isFinite)) this.camera.matrix.multiply(new THREE.Matrix4().fromArray(cam.bob).invert());
    this.camera.matrixAutoUpdate = false;
    this.camera.updateMatrixWorld(true);
    this.handMatrix = cam.hand && cam.hand.length === 16 && cam.hand.every(Number.isFinite) ? new THREE.Matrix4().fromArray(cam.hand) : null;
    this.updateProjection();
    this.render();
  }

  // ---- 第一人称手里的方块（游戏的 ItemInHandRenderer：单独的场景，竖直视角固定 70°，画在世界上面，先清深度） ----

  private readonly handScene = new THREE.Scene();
  private readonly handCamera = new THREE.PerspectiveCamera(70, 1, 0.05, 100);
  private handObject: THREE.Object3D | null = null;
  private handMatrix: THREE.Matrix4 | null = null;
  private handGeneration = 0;

  /** 换手里的方块（方块状态和烘焙结果；null 是空手） */
  async setHeld(state: string | null, baked: unknown): Promise<void> {
    const gen = ++this.handGeneration;
    const resources = this.resources;
    const parsed = baked === null || baked === undefined ? null : BakedBlocksSchema.safeParse([baked]);
    const b = parsed && parsed.success ? (withBlockEntities(parsed.data)[0] ?? null) : null;
    let object: THREE.Object3D | null = null;
    if (state && b && resources) {
      await this.loadTextures([b]);
      if (gen !== this.handGeneration) return;
      const grid = { size: [1, 1, 1] as [number, number, number], palette: ['minecraft:air', state], blocks: Uint16Array.from([1]) };
      const plan = planStructureMesh(grid, [null, b], { renderOf: (t) => textureRenderClass(this.textures.get(t) ?? resources.placeholderTexture()) });
      if (plan.groups.length > 0) {
        const textures = new Map<string, THREE.Texture>();
        for (const g of plan.groups) textures.set(g.texture, this.textures.get(g.texture) ?? resources.placeholderTexture());
        object = buildStructureObject(plan, textures).object;
        object.matrixAutoUpdate = false;
      }
    }
    if (this.handObject) {
      this.handScene.remove(this.handObject);
      this.handObject.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    this.handObject = object;
    if (object) this.handScene.add(object);
    this.render();
  }

  private updateProjection(): void {
    this.persp.aspect = this.aspect;
    this.persp.updateProjectionMatrix();
    const hh = this.orthoHeight / 2;
    this.ortho.left = -hh * this.aspect;
    this.ortho.right = hh * this.aspect;
    this.ortho.top = hh;
    this.ortho.bottom = -hh;
    this.ortho.updateProjectionMatrix();
  }

  resize(width: number, height: number, pixelRatio: number): void {
    if (!this.renderer) return;
    this.renderer.setPixelRatio(Math.min(2, Math.max(1, pixelRatio)));
    this.renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    this.aspect = Math.max(1, width) / Math.max(1, height);
    this.updateProjection();
    this.render();
  }

  render(): void {
    const r = this.renderer;
    if (!r) return;
    r.render(this.scene, this.camera);
    if (this.handObject && this.handMatrix && this.camera === this.persp) {
      this.handObject.matrix.copy(this.handMatrix);
      this.handObject.matrixWorldNeedsUpdate = true;
      this.handCamera.aspect = this.aspect;
      this.handCamera.updateProjectionMatrix();
      const auto = r.autoClear;
      r.autoClear = false;
      r.clearDepth();
      r.render(this.handScene, this.handCamera);
      r.autoClear = auto;
    }
  }

  // ---- 方块面板的小图标（主控要求：用烘焙后的模型画，像游戏物品栏那样的等轴小方块） ----

  private iconRenderer: THREE.WebGLRenderer | null = null;
  private readonly crispCache = new WeakMap<THREE.Texture, THREE.Texture>();
  private readonly iconScene = new THREE.Scene();
  private readonly iconCamera = new THREE.OrthographicCamera(-0.95, 0.95, 0.95, -0.95, 0.1, 10);

  /**
   * 画一批方块的图标：每个方块是 1×1×1 的结构，按 bakeBlockStates 的结果用和视口同一个网格器画（带面明暗），
   * 正交相机从东北上方看（看得见顶、东、北三面，和游戏物品栏里方块的朝向一致），透明底。
   * 一批画进一张图（每格 size 像素，按行排），只传回一张 ImageBitmap；先把这一批要的贴图一起取完再画（以前逐个方块取，
   * 每张贴图都要经宿主、主进程往返一次，一批几十个图标要好几秒）。cells[i] 是第 i 个方块在图里的格子序号，画不出来为 null
   */
  private glyphs: ReturnType<typeof createGlyphSource> | null = null;

  /**
   * 用游戏默认字体（资源栈里的原版字体，没有时退到内嵌的 Unifont / 系统字体）画一行字，带游戏那样的投影。
   * 给编辑器界面用（快捷栏上方的物品名）。返回的图是子像素（一个字体像素 = SUB 个），scale 就是 SUB
   */
  async renderLabel(text: string, color = '#FFFFFF', shadow = true): Promise<{ bitmap: ImageBitmap; width: number; height: number; scale: number; pad: number } | null> {
    const resources = this.resources;
    if (!resources || !text) return null;
    this.glyphs ??= createGlyphSource(await resources.defaultFont().catch(() => null));
    const raster = rasterizeText(text.slice(0, 200), this.glyphs, 1e6, 'left', () => undefined, { bold: false, italic: false, underline: false, strikethrough: false, shadow, outline: null }, color);
    const w = raster.width + 2 * raster.pad;
    const h = raster.height + 2 * raster.pad;
    if (w <= 0 || h <= 0) return null;
    const bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(raster.pixels), w, h));
    return { bitmap, width: w, height: h, scale: SUB, pad: raster.pad };
  }

  async renderIcons(items: { state: string; baked: unknown }[], size: number): Promise<IconSheet> {
    const resources = this.resources;
    if (!resources) throw new Error('view not initialised');
    const px = Math.min(256, Math.max(16, Math.round(size)));
    const t0 = performance.now();
    const baked = items.map((item) => {
      const parsed = BakedBlocksSchema.safeParse([item.baked]);
      return parsed.success ? (withBlockEntities(parsed.data)[0] ?? null) : null;
    });
    await this.loadTextures(baked);
    const t1 = performance.now();
    const n = items.length;
    const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
    const rows = Math.max(1, Math.ceil(n / cols));
    const r = this.iconSurface(px * cols, px * rows);
    const cells: (number | null)[] = [];
    for (let i = 0; i < n; i++) {
      const b = baked[i];
      if (!b) {
        cells.push(null);
        continue;
      }
      const grid = { size: [1, 1, 1] as [number, number, number], palette: ['minecraft:air', items[i]!.state], blocks: Uint16Array.from([1]) };
      const plan = planStructureMesh(grid, [null, b], { renderOf: (t) => textureRenderClass(this.textures.get(t) ?? resources.placeholderTexture()) });
      if (plan.groups.length === 0) {
        cells.push(null);
        continue;
      }
      const textures = new Map<string, THREE.Texture>();
      for (const g of plan.groups) textures.set(g.texture, this.textures.get(g.texture) ?? resources.placeholderTexture());
      const obj = buildStructureObject(plan, textures);
      obj.object.position.set(-0.5, -0.5, -0.5);
      crispTextures(obj.object, this.crispCache);
      this.iconScene.add(obj.object);
      // WebGL 的视口原点在左下：第 i 格（从左上按行数）换算过去
      const cx = i % cols;
      const cy = rows - 1 - Math.floor(i / cols);
      r.setViewport(cx * px, cy * px, px, px);
      r.setScissor(cx * px, cy * px, px, px);
      r.render(this.iconScene, this.iconCamera);
      obj.object.removeFromParent();
      obj.dispose();
      cells.push(i);
    }
    r.setScissorTest(false);
    const sheet = (r.domElement as unknown as OffscreenCanvas).transferToImageBitmap();
    const t2 = performance.now();
    return { sheet, cols, size: px, cells, stats: { count: n, textureMs: t1 - t0, renderMs: t2 - t1 } };
  }

  /** 图标用的离屏渲染器（两种图标共用一个）。不开 MSAA：游戏界面里的物品不抗锯齿，开了轮廓每边多出半透的一圈 */
  private iconSurface(w: number, h: number): THREE.WebGLRenderer {
    if (!this.iconRenderer) {
      const canvas = new OffscreenCanvas(w, h);
      this.iconRenderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: false });
      this.iconRenderer.outputColorSpace = THREE.SRGBColorSpace;
      this.iconRenderer.setClearColor(0x000000, 0);
      this.iconRenderer.autoClear = false;
      // 东北上方：+x 东、−z 北，仰角约 30°
      this.iconCamera.position.set(2, 1.63, -2);
      this.iconCamera.lookAt(0, 0, 0);
      this.itemCamera.position.set(0, 0, 5);
      this.itemCamera.lookAt(0, 0, 0);
    }
    const r = this.iconRenderer;
    r.setPixelRatio(1);
    r.setSize(w, h, false);
    r.setScissorTest(false);
    r.clear();
    r.setScissorTest(true);
    return r;
  }

  private readonly itemCamera = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 10);

  /**
   * 画一批物品栏里的物品图标（创造物品栏、生存背包）：按资源栈里的物品定义和模型、物品栏视角（gui）画，
   * 和游戏一样一格 16 像素对应模型的 1，正交相机从正面看；药水一类按药水的颜色叠层，附魔过的、自带光效的叠附魔光效（停在 t = 0）。
   * 只有特殊模型（床、箱子、旗帜、头颅这些）、资源栈里没有的那格为 null，调用方退回方块图标
   */
  async renderItemIcons(stacks: readonly CreativeStack[], size: number): Promise<IconSheet> {
    const items = stacks.map(itemIconSpecOf);
    const resources = this.resources;
    if (!resources) throw new Error('view not initialised');
    const px = Math.min(256, Math.max(16, Math.round(size)));
    const t0 = performance.now();
    const objects = await Promise.all(items.map((spec) => createItemIcon(resources, spec, () => undefined).catch(() => null)));
    const t1 = performance.now();
    const n = items.length;
    const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
    const rows = Math.max(1, Math.ceil(n / cols));
    const r = this.iconSurface(px * cols, px * rows);
    const cells: (number | null)[] = [];
    for (let i = 0; i < n; i++) {
      const obj = objects[i];
      if (!obj) {
        cells.push(null);
        continue;
      }
      crispTextures(obj, this.crispCache);
      this.iconScene.add(obj);
      const cx = i % cols;
      const cy = rows - 1 - Math.floor(i / cols);
      r.setViewport(cx * px, cy * px, px, px);
      r.setScissor(cx * px, cy * px, px, px);
      r.render(this.iconScene, this.itemCamera);
      obj.removeFromParent();
      disposeObject(obj);
      cells.push(i);
    }
    r.setScissorTest(false);
    const sheet = (r.domElement as unknown as OffscreenCanvas).transferToImageBitmap();
    return { sheet, cols, size: px, cells, stats: { count: n, textureMs: t1 - t0, renderMs: performance.now() - t1 } };
  }

  // ---- 背包里的玩家（F3 的玩家模型，和模板的 ctx.resources.player 同一份） ----

  private playerRenderer: THREE.WebGLRenderer | null = null;
  private readonly playerScene = new THREE.Scene();
  private readonly playerRoot = new THREE.Group();
  private player: { model: PlayerModel; key: string; undress: () => void } | null = null;

  /**
   * 画背包里的玩家（游戏的 InventoryScreen.extractEntityInInventoryFollowsMouse）：框 w × h 界面像素、界面倍数 guiScale，
   * 实体大小 size（生存背包 30、创造模式物品栏 20），鼠标相对框左上角 (mx, my)（界面像素），age 是 tick 数。
   * skin 是编辑器里选的皮肤（skin 参数同样的值；不给时是粗手臂的默认皮肤），规则同 ctx.resources.player：
   * 皮肤库里没有了的退回同一种手臂的默认皮肤；默认皮肤运行时从资源栈取，取不到返回 null。
   * worn 是盔甲栏里的物品 ID（头、胸、腿、脚）：盔甲穿上，雕刻过的南瓜和头颅戴在头上（player-worn.ts）
   */
  async renderPlayer(opts: { w: number; h: number; guiScale: number; size: number; mx: number; my: number; age: number; skin?: SkinValue; worn?: Worn }): Promise<ImageBitmap | null> {
    const resources = this.resources;
    if (!resources) return null;
    const value: SkinValue = opts.skin ?? { source: 'default', model: 'wide' };
    const worn = opts.worn ?? {};
    const key = `${value.source === 'user' ? value.id : value.source === 'preset' ? value.texture : 'default'}|${value.model}|${worn.head ?? ''}|${worn.chest ?? ''}|${worn.legs ?? ''}|${worn.feet ?? ''}`;
    if (!this.player || this.player.key !== key) {
      const skin = await loadSkin(resources, value, undefined, true, () => undefined);
      if (!skin) return null;
      this.player?.undress();
      this.player?.model.dispose();
      this.player?.model.object.removeFromParent();
      const model = createPlayerModel(skin.texture, { slim: skin.slim });
      const { armor, headBlock, headSkull } = wornToArmor(worn);
      const undress = [await attachArmor(resources, model.parts, armor, () => undefined)];
      if (headBlock) undress.push(await attachHeadBlock(resources, model.parts.head, headBlock, () => undefined));
      if (headSkull) undress.push(await attachHeadSkull(resources, model.parts.head, headSkull, UI_ENTITY_LIGHTS, () => undefined));
      model.setLights(UI_ENTITY_LIGHTS[0], UI_ENTITY_LIGHTS[1]);
      setArmorLights(model.parts, UI_ENTITY_LIGHTS[0], UI_ENTITY_LIGHTS[1]);
      this.player = { model, key, undress: () => undress.forEach((u) => u()) };
      this.playerRoot.matrixAutoUpdate = false;
      this.playerRoot.add(model.object);
      this.playerScene.add(this.playerRoot);
    }
    const pw = Math.max(1, Math.round(opts.w * opts.guiScale));
    const ph = Math.max(1, Math.round(opts.h * opts.guiScale));
    if (!this.playerRenderer) {
      const canvas = new OffscreenCanvas(pw, ph);
      this.playerRenderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, premultipliedAlpha: false });
      this.playerRenderer.outputColorSpace = THREE.SRGBColorSpace;
      this.playerRenderer.setClearColor(0x000000, 0);
    }
    const r = this.playerRenderer;
    r.setPixelRatio(1);
    r.setSize(pw, ph, false);
    const f = followMouse({ x0: 0, y0: 0, x1: opts.w, y1: opts.h }, opts.mx, opts.my);
    const arms = idleArms(opts.age);
    this.player.model.setPose({ bodyYaw: f.bodyYaw, headYaw: f.headYaw, headPitch: f.headPitch, parts: arms });
    // 玩家站着高 1.8 格，往下挪的 offsetY 是 0.0625（游戏的固定值）
    this.playerRoot.matrix.copy(uiEntityMatrix(pw, ph, opts.guiScale * opts.size, 1.8, 0.0625, f.tilt));
    this.playerRoot.matrixWorldNeedsUpdate = true;
    // 像素坐标、y 朝下的正交相机（游戏的 setupOrtho(−1000, 1000, w, h, invertY)）
    const cam = new THREE.OrthographicCamera(0, pw, 0, ph, -1000, 1000);
    r.clear();
    r.render(this.playerScene, cam);
    return (r.domElement as unknown as OffscreenCanvas).transferToImageBitmap();
  }

  dispose(): void {
    this.player?.undress();
    this.player?.model.dispose();
    this.playerRenderer?.dispose();
    this.playerRenderer = null;
    this.iconRenderer?.dispose();
    this.iconRenderer = null;
    for (const c of this.chunks.values()) c.dispose();
    this.chunks.clear();
    this.resources?.dispose();
    this.renderer?.dispose();
    this.renderer = null;
  }
}

/** 释放一个临时物体的几何和材质（贴图归资源缓存，不动） */
/**
 * 图标里的贴图不做 mipmap、缩小也取最近的像素：游戏界面里的物品按界面倍数画、不糊，斜着看的面（床面、方块顶面）
 * 照样是清楚的像素。共享的贴图不改，按原贴图缓存一份只改过滤方式的副本（像素数据共用）
 */
export function crispTextures(object: THREE.Object3D, cache: WeakMap<THREE.Texture, THREE.Texture>): void {
  const crisp = (t: THREE.Texture): THREE.Texture => {
    let c = cache.get(t);
    if (!c) {
      c = t.clone();
      c.minFilter = THREE.NearestFilter;
      c.generateMipmaps = false;
      c.needsUpdate = true;
      cache.set(t, c);
    }
    return c;
  };
  object.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m instanceof THREE.ShaderMaterial) {
        // 实体着色器的 map、光效的 mask（底层的透明度，要和底层取同一个像素）；光效贴图本身照旧
        for (const k of ['map', 'mask']) {
          const u = m.uniforms[k];
          if (u?.value instanceof THREE.Texture) u.value = crisp(u.value);
        }
      } else if ((m as THREE.MeshBasicMaterial).map) (m as THREE.MeshBasicMaterial).map = crisp((m as THREE.MeshBasicMaterial).map!);
    }
  });
}

function disposeObject(object: THREE.Object3D): void {
  object.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) (m as THREE.Material).dispose();
  });
}

const POTION_ITEMS = /^minecraft:(potion|splash_potion|lingering_potion|tipped_arrow)$/;

/** 一叠东西的图标怎么画：药水一类按药水的颜色叠层（游戏的 potion 着色），附魔过的和自带光效的物品叠光效 */
export function itemIconSpecOf(stack: CreativeStack): ItemIconSpec {
  const spec: ItemIconSpec = { id: stack.id, glint: stackHasGlint(stack, (id) => DEFAULT_GLINT_ITEMS.has(id)) };
  if (POTION_ITEMS.test(stack.id)) {
    const hex = potionColor(stack.components?.potion);
    const n = Number.parseInt(hex.slice(1), 16);
    spec.tints = { potion: [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255] };
  }
  if (stack.components?.ominousBanner) spec.banner = OMINOUS_BANNER_LAYERS;
  return spec;
}
