// 在画面上画贴图（docs/model-editor.md 1）：编辑器在预览引擎里临时换掉某几个图层的贴图，并把画面上的点换算成贴图的像素。
// 只在预览里用，不进模板接口，也不改模板的状态：清掉以后画面和原来一样。
// 图层靠模板写在物体上的 userData.layer 认，能画的材质靠引擎写在材质上的 userData.paint（贴图的 ID）认：材质 clone 之后还在。
import { ModelDataSchema } from '@allay/assets';
import type { LivePaint, PaintHits, PaintImage, PaintPick, PaintSource, Rig, RigRequest } from '@allay/template-sdk';
import * as THREE from 'three';
import { atlasTexture, writeAtlasSlot } from './structure-mesh';
import { facesGeometry, restFaces, modelTextureId, type Faces } from './model-geometry';
import { anchorsOf, boneOf, describeBones, describeCell, outsideBones } from './rig';
import { flipRowsInto, makeDataTexture, textureInfo, wholeTexture } from './resources';

/** 离屏合成在画面里的一块：命中它的点换到它自己的场景里接着找 */
export interface PaintSurface {
  mesh: THREE.Object3D;
  scene: THREE.Scene;
  camera: THREE.Camera;
}

interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** 引擎在能画的材质上做的记号：贴图的资源 ID（玩家的皮肤是 skin）；好多张拼成图集的（大建筑）是每一张在图集里的位置 */
export function markPaintable(material: THREE.Material, paint: string | Readonly<Record<string, Slot>>): void {
  material.userData.paint = paint;
}

/** 结构里第几个方块是什么（方块状态），右键时只挑那一种方块的贴图 */
const blockNames = new WeakMap<THREE.Object3D, (index: number) => string>();
const blockPlaces = new WeakMap<THREE.Object3D, (index: number) => [number, number, number]>();
export function markBlocks(object: THREE.Object3D, stateAt: (index: number) => string, cellAt: (index: number) => [number, number, number]): void {
  blockNames.set(object, stateAt);
  blockPlaces.set(object, cellAt);
}
function blocksOf(o: THREE.Object3D): ((index: number) => string) | null {
  for (let at: THREE.Object3D | null = o; at; at = at.parent) {
    const found = blockNames.get(at);
    if (found) return found;
  }
  return null;
}
/** 射线点中的是结构里的哪一格 */
function blockAt(hit: THREE.Intersection): Rig['block'] {
  const ids = (hit.object as THREE.Mesh).geometry.getAttribute('blockId') as THREE.BufferAttribute | undefined;
  if (!ids || !hit.face) return undefined;
  const index = ids.getX(hit.face.a);
  for (let at: THREE.Object3D | null = hit.object; at; at = at.parent) {
    const [state, place] = [blockNames.get(at), blockPlaces.get(at)];
    if (state && place) return { at: place(index), state: state(index) };
  }
  return undefined;
}
const nameOf = (state: string): string => state.split('[', 1)[0]!;

/** 形状跟着贴图走的网格（平面物品的厚度）：按改过的像素重做一份 */
const shapes = new WeakMap<THREE.Mesh, (pixels: Uint8Array) => THREE.BufferGeometry>();
export function markShape(mesh: THREE.Mesh, build: (pixels: Uint8Array) => THREE.BufferGeometry): void {
  shapes.set(mesh, build);
}

const paintId = (m: THREE.Material): string | null => (typeof m.userData.paint === 'string' ? m.userData.paint : null);
const slotsOf = (m: THREE.Material): [string, Slot][] => (typeof m.userData.paint === 'object' && m.userData.paint !== null ? Object.entries(m.userData.paint as Record<string, Slot>) : []);
const canPaint = (m: THREE.Material): boolean => m.userData.paint !== undefined;
/** 图集里的一点（像素，从左上角数）是哪一张；正好压在边上时算近的那张 */
const slotAt = (slots: readonly [string, Slot][], x: number, y: number) => slots.find(([, s]) => x >= s.x - 1 && x <= s.x + s.w && y >= s.y - 1 && y <= s.y + s.h);
const listOf = (mesh: THREE.Mesh): THREE.Material[] => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);

function mapOf(m: THREE.Material): THREE.Texture | null {
  if (m instanceof THREE.ShaderMaterial) return (m.uniforms.map?.value as THREE.Texture | null | undefined) ?? null;
  return (m as THREE.MeshBasicMaterial).map ?? null;
}
function setMap(m: THREE.Material, map: THREE.Texture | null): void {
  if (m instanceof THREE.ShaderMaterial) m.uniforms.map!.value = map;
  else (m as THREE.MeshBasicMaterial).map = map;
}

/** 换几何：附魔光效的那一层和本体共用几何，一起换 */
function setGeometry(mesh: THREE.Mesh, geometry: THREE.BufferGeometry): void {
  mesh.geometry = geometry;
  for (const c of mesh.children) if (c instanceof THREE.Mesh && c.name === 'glint') c.geometry = geometry;
}

/** 释放临时的几何。逐实例的数据和原来的几何共用，先拿下来，免得把它的缓冲一起删了 */
function discard(geometry: THREE.BufferGeometry): void {
  for (const [name, attribute] of Object.entries(geometry.attributes)) if (attribute instanceof THREE.InstancedBufferAttribute) geometry.deleteAttribute(name);
  geometry.dispose();
}

function rootOf(o: THREE.Object3D): THREE.Object3D {
  let at = o;
  while (at.parent) at = at.parent;
  return at;
}

function shown(o: THREE.Object3D): boolean {
  for (let at: THREE.Object3D | null = o; at; at = at.parent) if (!at.visible) return false;
  return true;
}

export class PaintSession {
  private live: LivePaint | null = null;
  /** 编辑中的形状：只有一张贴图；骨骼是静止的姿势，全在一个网格里 */
  private shape: Faces | null = null;
  /** 编辑中的贴图，按 ID */
  private readonly textures = new Map<string, THREE.DataTexture>();
  /** 编辑形状时从骨骼里拿出来的网格和它原来的地方；藏起来的其余网格 */
  private readonly lifted = new Map<THREE.Mesh, THREE.Object3D>();
  private readonly hidden = new Set<THREE.Mesh>();
  /** 换下来的贴图、几何；实例重建后旧的随之回收 */
  private readonly before = new Map<THREE.Material, THREE.Texture | null>();
  /** 编辑中的图集：原来的 → 换了几格的一份 */
  private readonly atlases = new Map<THREE.Texture, THREE.DataTexture>();
  private readonly geometries = new Map<THREE.Mesh, THREE.BufferGeometry>();
  /** 现在画的是哪几张；这一次已经写过的图集 */
  private painted: ReadonlySet<string> = new Set();
  private readonly fresh = new Set<THREE.Texture>();
  private readonly turned = new Set<THREE.Object3D>();
  private readonly ray = new THREE.Raycaster();

  private holders(scenes: readonly THREE.Scene[], layer: string): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const scene of scenes) scene.traverse((o) => o.userData.layer === layer && out.push(o));
    return out;
  }

  private meshes(scenes: readonly THREE.Scene[], layer: string, usable = canPaint): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const holder of this.holders(scenes, layer)) holder.traverse((o) => o instanceof THREE.Mesh && listOf(o as THREE.Mesh).some(usable) && out.push(o as THREE.Mesh));
    return out;
  }

  /** 射线点中的是结构里的哪种方块，它用到哪几张贴图；点中的不是结构时为 null */
  private kindAt(meshes: readonly THREE.Mesh[], hit: THREE.Intersection | undefined): Set<string> | null {
    const mesh = hit?.object as THREE.Mesh | undefined;
    const states = mesh ? blocksOf(mesh) : null;
    const ids = mesh?.geometry.getAttribute('blockId') as THREE.BufferAttribute | undefined;
    if (!states || !ids || !hit?.face) return null;
    const name = nameOf(states(ids.getX(hit.face.a)));
    const same = new Map<number, boolean>();
    const out = new Set<string>();
    for (const m of meshes) {
      const blocks = m.geometry.getAttribute('blockId') as THREE.BufferAttribute | undefined;
      const uv = m.geometry.getAttribute('uv');
      const material = listOf(m)[0]!;
      const id = paintId(material);
      const slots = slotsOf(material);
      const size = (mapOf(material)?.image as { width: number } | undefined)?.width ?? 1;
      if (!blocks || !uv) continue;
      for (let v = 0; v < blocks.count; v += 4) {
        const index = blocks.getX(v);
        let match = same.get(index);
        if (match === undefined) same.set(index, (match = nameOf(states(index)) === name));
        if (!match) continue;
        if (id !== null) {
          out.add(id);
          break;
        }
        // 面的中心：一定在自己那一格里
        const slot = slotAt(slots, ((uv.getX(v) + uv.getX(v + 2)) / 2) * size, (1 - (uv.getY(v) + uv.getY(v + 2)) / 2) * size);
        if (slot) out.add(slot[0]);
      }
    }
    return out;
  }

  /** 这个图层现在用的贴图（整张，已整理成引擎用的样子）。at 给了、点中的是结构时，只给那种方块的 */
  source(scenes: readonly THREE.Scene[], layer: string, at?: { root: THREE.Scene; camera: THREE.Camera; surfaces: readonly PaintSurface[]; point: readonly [number, number] }): PaintSource {
    const only = at ? this.kindAt(this.meshes(scenes, layer), this.cast(at.root, at.camera, at.surfaces, layer)(at.point)[0]) : null;
    const out = new Map<string, PaintImage>();
    for (const mesh of this.meshes(scenes, layer))
      for (const material of listOf(mesh)) {
        const id = paintId(material);
        const map = this.before.get(material) ?? mapOf(material);
        const atlas = map?.image as { data?: unknown; width: number; height: number } | undefined;
        for (const [name, s] of slotsOf(material)) {
          if (!(atlas?.data instanceof Uint8Array) || out.has(name) || out.size === 64 || only?.has(name) === false) continue;
          const pixels = new Uint8Array(s.w * s.h * 4);
          for (let y = 0; y < s.h; y++) {
            const from = ((atlas.height - 1 - (s.y + y)) * atlas.width + s.x) * 4;
            pixels.set(atlas.data.subarray(from, from + s.w * 4), y * s.w * 4);
          }
          out.set(name, { id: name, width: s.w, height: s.h, pixels });
        }
        if (id === null || only?.has(id) === false || !map || out.has(id) || out.size === 64) continue;
        const whole = wholeTexture(map);
        const image = whole.image as { data?: unknown; width: number; height: number } | undefined;
        if (!(image?.data instanceof Uint8Array)) continue;
        const pixels = new Uint8Array(image.data.length);
        flipRowsInto(pixels, image.data, image.width, image.height);
        out.set(id, { id, width: image.width, height: image.height, pixels });
      }
    return [...out.values()];
  }

  set(scenes: readonly THREE.Scene[], live: LivePaint | null): void {
    this.restore();
    this.live = live;
    this.shape = live?.model === undefined ? null : restFaces(ModelDataSchema.parse(live.model));
    const keep = new Set(live?.images.map((i) => i.id));
    for (const [id, tex] of this.textures)
      if (!keep.has(id)) {
        tex.dispose();
        this.textures.delete(id);
      }
    // 换了要画的贴图：从原来的图集重新开始
    if (!live || keep.size !== this.painted.size || [...keep].some((id) => !this.painted.has(id))) {
      for (const tex of this.atlases.values()) tex.dispose();
      this.atlases.clear();
    }
    this.painted = keep;
    if (!live) return;
    this.fresh.clear();
    for (const { id, width, height, pixels } of live.images) {
      const old = this.textures.get(id);
      const image = old?.image;
      if (old && image?.width === width && image.height === height) {
        flipRowsInto(image.data as Uint8Array, pixels, width, height);
        old.needsUpdate = true;
      } else {
        old?.dispose();
        this.textures.set(id, makeDataTexture(width, height, pixels));
      }
    }
    this.apply(scenes);
  }

  /** 换上编辑中的贴图；模板重新 setup 之后要再调一次 */
  apply(scenes: readonly THREE.Scene[]): void {
    const live = this.live;
    if (!live) return;
    for (const layer of live.layers) {
      let shaped = false;
      for (const mesh of this.meshes(scenes, layer))
        for (const material of listOf(mesh)) {
          const id = paintId(material);
          const changed = slotsOf(material).filter(([name]) => this.textures.has(name));
          const packed = changed.length > 0 ? (this.before.get(material) ?? mapOf(material)) : null;
          if (packed) {
            if (!this.before.has(material)) this.before.set(material, packed);
            setMap(material, this.atlas(packed, changed));
            continue;
          }
          const texture = id === null ? undefined : this.textures.get(id);
          if (!texture) continue;
          if (!this.before.has(material)) this.before.set(material, mapOf(material));
          const original = this.before.get(material);
          if (original) {
            // 动画贴图：和原来那张共用取哪一帧，照样播放
            const whole = wholeTexture(original);
            texture.offset = whole.offset;
            texture.repeat = whole.repeat;
          }
          setMap(material, texture);
          if (this.shape && id === modelTextureId(0)) {
            // 整个形状画在一个网格里，放到最外面，不跟着动作和骨骼图层动
            if (shaped) {
              mesh.visible = false;
              this.hidden.add(mesh);
            } else {
              this.swap(mesh, facesGeometry(this.shape));
              const top = outsideBones(mesh);
              if (top !== mesh.parent) {
                this.lifted.set(mesh, mesh.parent!);
                top.add(mesh);
              }
            }
            shaped = true;
          }
          const build = shapes.get(mesh);
          const image = live.images.find((i) => i.id === id);
          const info = original ? textureInfo(wholeTexture(original)) : null;
          if (build && image && info?.width === image.width && info.height === image.height) this.swap(mesh, build(image.pixels));
        }
    }
    const yaw = THREE.MathUtils.degToRad(live.yaw);
    const pitch = THREE.MathUtils.degToRad(live.pitch);
    for (const holder of this.holders(scenes, live.layers[0]!)) {
      const batches: THREE.InstancedMesh[] = [];
      holder.traverse((o) => o instanceof THREE.InstancedMesh && batches.push(o as THREE.InstancedMesh));
      // 复制出来的其余各份不转，转的是第一份（object-copies.ts）
      if (holder.userData.copies === true) continue;
      if (batches.length === 0) {
        holder.rotation.set(pitch, yaw, 0, 'XYZ');
        this.turned.add(holder);
      } else if (yaw !== 0 || pitch !== 0) {
        // 实例化的方块一份一个位置，转网格会绕着场景的原点跑：转几何，每一份都绕自己的中心
        const turn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, 0, 'XYZ'));
        for (const batch of batches) {
          const from = this.geometries.get(batch) ?? batch.geometry;
          const g = new THREE.BufferGeometry();
          for (const [name, attribute] of Object.entries(from.attributes)) g.setAttribute(name, attribute instanceof THREE.InstancedBufferAttribute ? attribute : attribute.clone());
          g.setIndex(from.index?.clone() ?? null);
          for (const { start, count, materialIndex } of from.groups) g.addGroup(start, count, materialIndex);
          g.userData = from.userData;
          g.getAttribute('position').applyMatrix4(turn);
          g.computeBoundingSphere();
          this.swap(batch, g);
        }
      }
    }
  }

  /** 图集的一份副本，换上编辑中的那几格 */
  private atlas(original: THREE.Texture, slots: readonly [string, Slot][]): THREE.DataTexture {
    const { data, width } = original.image as { data: Uint8Array; width: number };
    let tex = this.atlases.get(original);
    if (!tex) this.atlases.set(original, (tex = atlasTexture(data.slice(), width)));
    // 同一张图集给几种材质用（不透明、镂空），各自的格子都要写
    for (const [id, slot] of slots) {
      const image = this.live!.images.find((i) => i.id === id)!;
      if (image.width === slot.w && image.height === slot.h) writeAtlasSlot(tex.image.data as Uint8Array, width, slot, image.pixels, slot.w);
    }
    if (!this.fresh.has(original)) tex.needsUpdate = true;
    this.fresh.add(original);
    return tex;
  }

  private swap(mesh: THREE.Mesh, geometry: THREE.BufferGeometry): void {
    if (this.geometries.has(mesh)) discard(mesh.geometry);
    else this.geometries.set(mesh, mesh.geometry);
    setGeometry(mesh, geometry);
  }

  private restore(): void {
    for (const [material, map] of this.before) setMap(material, map);
    for (const [mesh, geometry] of this.geometries) {
      const temporary = mesh.geometry;
      setGeometry(mesh, geometry);
      discard(temporary);
    }
    for (const [mesh, home] of this.lifted) home.add(mesh);
    for (const mesh of this.hidden) mesh.visible = true;
    for (const holder of this.turned) holder.rotation.set(0, 0, 0);
    this.forget();
  }

  /** 实例要销毁了：不再留着它的材质和物体 */
  forget(): void {
    this.before.clear();
    this.geometries.clear();
    this.lifted.clear();
    this.hidden.clear();
    this.turned.clear();
  }

  /** 画面上的点 → 依次穿过这个图层的哪些面，由近到远 */
  private cast(root: THREE.Scene, camera: THREE.Camera, surfaces: readonly PaintSurface[], layer: string, usable = canPaint): (point: readonly [number, number]) => THREE.Intersection[] {
    const scenes = [root, ...surfaces.map((s) => s.scene)];
    const meshes = this.meshes(scenes, layer, usable).filter(shown);
    if (meshes.length === 0) return () => [];
    for (const s of scenes) s.updateMatrixWorld(true);
    for (const c of [camera, ...surfaces.map((s) => s.camera)]) c.updateMatrixWorld();
    const homes = new Map<THREE.Object3D, THREE.Mesh[]>();
    for (const m of meshes) homes.set(rootOf(m), [...(homes.get(rootOf(m)) ?? []), m]);
    const find = (scene: THREE.Scene, cam: THREE.Camera, ndc: THREE.Vector2, depth: number): THREE.Intersection[] => {
      this.ray.setFromCamera(ndc, cam);
      const direct = this.ray.intersectObjects(homes.get(scene) ?? [], false);
      if (direct.length > 0 || depth === 0) return direct;
      const planes = surfaces.filter((s) => rootOf(s.mesh) === scene && shown(s.mesh));
      const through = planes.flatMap((s) => {
        const uv = this.ray.intersectObject(s.mesh, false)[0]?.uv;
        return uv ? [{ s, uv: uv.clone() }] : [];
      });
      for (const { s, uv } of through) {
        const inner = find(s.scene, s.camera, new THREE.Vector2(uv.x * 2 - 1, uv.y * 2 - 1), depth - 1);
        if (inner.length > 0) return inner;
      }
      return [];
    };
    return ([x, y]) => find(root, camera, new THREE.Vector2(x * 2 - 1, 1 - y * 2), 8);
  }

  /** 模型图层的骨骼（rig.ts）；点中的骨骼不管有没有贴图 */
  rig(root: THREE.Scene, camera: THREE.Camera, surfaces: readonly PaintSurface[], { layer, point, cell, anchors }: RigRequest): Rig {
    const scenes = [root, ...surfaces.map((s) => s.scene)];
    const [holder] = this.holders(scenes, layer);
    const cast = this.cast(root, camera, surfaces, layer, () => true);
    for (const s of scenes) s.updateMatrixWorld(true);
    for (const c of [camera, ...surfaces.map((s) => s.camera)]) c.updateMatrixWorld();
    const hit = point ? cast(point)[0] : undefined;
    const block = hit && blockAt(hit);
    const box = holder && cell ? describeCell(holder, cell, root, camera, surfaces) : undefined;
    return { bones: holder ? describeBones(holder, root, camera, surfaces) : [], hit: boneOf(hit?.object), ...(block && { block }), ...(box && { box }), ...(anchors && { anchors: anchorsOf(holder, anchors) }) };
  }

  pick(root: THREE.Scene, camera: THREE.Camera, surfaces: readonly PaintSurface[], layer: string, points: PaintPick['points']): PaintHits {
    const cast = this.cast(root, camera, surfaces, layer);
    return points.map((point) => {
      const hits: [string, number, number][] = [];
      for (const h of cast(point)) {
        const material = listOf(h.object as THREE.Mesh)[h.face?.materialIndex ?? 0];
        const id = material ? paintId(material) : null;
        const map = material ? mapOf(material) : null;
        const slots = material ? slotsOf(material) : [];
        if (h.uv && map && slots.length > 0 && hits.length < 64) {
          const size = (map.image as { width: number }).width;
          const [ax, ay] = [h.uv.x * size, (1 - h.uv.y) * size];
          const slot = slotAt(slots, ax, ay);
          if (slot && (!this.live || this.textures.has(slot[0]))) hits.push([slot[0], Math.min(slot[1].w - 1, Math.max(0, Math.floor(ax - slot[1].x))), Math.min(slot[1].h - 1, Math.max(0, Math.floor(ay - slot[1].y)))]);
          continue;
        }
        if (!h.uv || id === null || !map || hits.length === 64 || (this.live && !this.textures.has(id))) continue;
        const whole = wholeTexture(map);
        const image = whole.image as { width: number; height: number };
        const clamp = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v * n)));
        const [u, v] = [h.uv.x * whole.repeat.x + whole.offset.x, h.uv.y * whole.repeat.y + whole.offset.y];
        hits.push([id, clamp(u, image.width), clamp(1 - v, image.height)]);
      }
      return hits;
    });
  }
}
