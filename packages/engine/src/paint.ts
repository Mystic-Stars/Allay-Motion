// 在画面上画贴图（docs/model-editor.md 1）：编辑器在预览引擎里临时换掉某几个图层的贴图，并把画面上的点换算成贴图的像素。
// 只在预览里用，不进模板接口，也不改模板的状态：清掉以后画面和原来一样。
// 图层靠模板写在物体上的 userData.layer 认，能画的材质靠引擎写在材质上的 userData.paint 认。
import type { LivePaint, PaintHits, PaintPick, PaintSource } from '@allay/template-sdk';
import * as THREE from 'three';
import { flipRowsInto, makeDataTexture } from './resources';

/** 离屏合成在画面里的一块：命中它的点换到它自己的场景里接着找 */
export interface PaintSurface {
  mesh: THREE.Object3D;
  scene: THREE.Scene;
  camera: THREE.Camera;
}

/** 引擎在能画的材质上做的记号 */
export function markPaintable(material: THREE.Material): void {
  material.userData.paint = true;
}

type Painted = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
const isPainted = (o: THREE.Object3D): o is Painted => o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial && o.material.userData.paint === true;
const mapOf = (m: THREE.ShaderMaterial) => (m.uniforms.map?.value as THREE.DataTexture | null | undefined) ?? null;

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
  private texture: THREE.DataTexture | null = null;
  /** 换下来的贴图；实例重建后旧材质随之回收 */
  private readonly before = new Map<THREE.ShaderMaterial, THREE.Texture | null>();
  private readonly turned = new Set<THREE.Object3D>();
  private readonly ray = new THREE.Raycaster();

  private holders(scenes: readonly THREE.Scene[], layer: string): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const scene of scenes) scene.traverse((o) => o.userData.layer === layer && out.push(o));
    return out;
  }

  private meshes(scenes: readonly THREE.Scene[], layer: string): Painted[] {
    const out: Painted[] = [];
    for (const holder of this.holders(scenes, layer)) holder.traverse((o) => isPainted(o) && out.push(o));
    return out;
  }

  /** 这个图层现在用的贴图（已整理成引擎用的样子）；没有能画的贴图时为 null */
  source(scenes: readonly THREE.Scene[], layer: string): PaintSource {
    for (const mesh of this.meshes(scenes, layer)) {
      const image = (this.before.get(mesh.material) ?? mapOf(mesh.material))?.image as { data?: unknown; width: number; height: number } | undefined;
      if (!(image?.data instanceof Uint8Array)) continue;
      const pixels = new Uint8Array(image.data.length);
      flipRowsInto(pixels, image.data, image.width, image.height);
      return { width: image.width, height: image.height, pixels };
    }
    return null;
  }

  set(scenes: readonly THREE.Scene[], live: LivePaint | null): void {
    this.restore();
    this.live = live;
    if (!live) {
      this.texture?.dispose();
      this.texture = null;
      return;
    }
    const image = this.texture?.image;
    if (this.texture && image?.width === live.width && image.height === live.height) {
      flipRowsInto(image.data as Uint8Array, live.pixels, live.width, live.height);
      this.texture.needsUpdate = true;
    } else {
      this.texture?.dispose();
      this.texture = makeDataTexture(live.width, live.height, live.pixels);
    }
    this.apply(scenes);
  }

  /** 换上编辑中的贴图；模板重新 setup 之后要再调一次 */
  apply(scenes: readonly THREE.Scene[]): void {
    if (!this.live || !this.texture) return;
    for (const layer of this.live.layers)
      for (const { material } of this.meshes(scenes, layer)) {
        if (!this.before.has(material)) this.before.set(material, mapOf(material));
        material.uniforms.map!.value = this.texture;
      }
    for (const holder of this.holders(scenes, this.live.layers[0]!)) {
      holder.rotation.y = THREE.MathUtils.degToRad(this.live.yaw);
      this.turned.add(holder);
    }
  }

  private restore(): void {
    for (const [material, map] of this.before) material.uniforms.map!.value = map;
    this.before.clear();
    for (const holder of this.turned) holder.rotation.y = 0;
    this.turned.clear();
  }

  /** 实例要销毁了：不再留着它的材质和物体 */
  forget(): void {
    this.before.clear();
    this.turned.clear();
  }

  pick(root: THREE.Scene, camera: THREE.Camera, surfaces: readonly PaintSurface[], layer: string, points: PaintPick['points']): PaintHits {
    const scenes = [root, ...surfaces.map((s) => s.scene)];
    const meshes = this.meshes(scenes, layer).filter(shown);
    if (meshes.length === 0) return points.map(() => []);
    for (const s of scenes) s.updateMatrixWorld(true);
    for (const c of [camera, ...surfaces.map((s) => s.camera)]) c.updateMatrixWorld();
    const homes = new Map<THREE.Object3D, Painted[]>();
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
    return points.map(([x, y]) => {
      const hits: [number, number][] = [];
      for (const h of find(root, camera, new THREE.Vector2(x * 2 - 1, 1 - y * 2), 8)) {
        const image = mapOf((h.object as Painted).material)?.image as { width: number; height: number } | undefined;
        if (!h.uv || !image || hits.length === 64) continue;
        const clamp = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v * n)));
        hits.push([clamp(h.uv.x, image.width), clamp(1 - h.uv.y, image.height)]);
      }
      return hits;
    });
  }
}
