import * as THREE from 'three';
import { shaderSceneSchema, type ShaderScene, type ShaderLayer, type SetupContext } from '@allay/template-sdk';

export interface Layer {
  layer: ShaderLayer;
  id?: string;
  blockAt?: (index: number) => string;
  transform?: () => Float32Array | null;
  /** 整个结构的不透明度 */
  opacity?: () => number;
  /** 第几个方块的中心（局部坐标） */
  centerAt?: (index: number) => [number, number, number];
}
const layers = new WeakMap<THREE.Object3D, Layer>();
export function markLayer<T extends THREE.Object3D>(object: T, layer: ShaderLayer, id?: string, structure?: Pick<Layer, 'blockAt' | 'transform' | 'opacity' | 'centerAt'>): T {
  layers.set(object, { layer, id, ...structure });
  return object;
}

/** 离得最近的标记（自己或上级） */
export function layerOf(object: THREE.Object3D): Layer | undefined {
  for (let o: THREE.Object3D | null = object; o; o = o.parent) {
    const layer = layers.get(o);
    if (layer) return layer;
  }
  return undefined;
}

export class SceneControls {
  private value?: ShaderScene | ((t: number) => ShaderScene);
  constructor(private readonly project: () => ShaderScene | undefined) {}
  readonly api: Pick<SetupContext, 'setShaderScene' | 'setShaderLayer' | 'getShaderScene'> = {
    getShaderScene: () => {
      const { light, interval, worldTime, climate } = this.project() ?? {};
      return shaderSceneSchema.parse({ light, interval, worldTime, climate });
    },
    setShaderScene: (value) => { this.value = value; },
    setShaderLayer: (object, layer, id) => { markLayer(object, layer, id); },
  };
  at(t: number): ShaderScene | undefined {
    if (!this.value) return undefined;
    return shaderSceneSchema.parse(typeof this.value === 'function' ? this.value(t) : this.value);
  }
}

export interface Draw { mesh: THREE.Mesh; info: Layer }
/** 贴图本身半透明的方块（玻璃、水、冰）在游戏里走 water 程序，标成 terrain 的整块结构里也一样。 */
function effective(mesh: THREE.Mesh, info: Layer): Layer {
  if (info.layer !== 'terrain') return info;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return materials.length && materials.every((m) => m.userData.render === 'translucent') ? { ...info, layer: 'water' } : info;
}
/** 附魔光效是加亮叠在物品上的一层，没有自己的颜色贴图，交给包会画成一整块白的。光影画完再照原样叠上去 */
const isGlint = ({ material }: THREE.Mesh) => material instanceof THREE.ShaderMaterial && 'glint' in material.uniforms;
/** 仅切换参与当前遍的图层掩码。不可用 visible 隐藏父级，否则一并隐藏了显式分类的子树。 */
export function splitScene(scene: THREE.Scene, camera: THREE.Camera) {
  const world: Draw[] = [];
  const overlay: THREE.Object3D[] = [];
  const originals = new Map<THREE.Object3D, number>();
  const visit = (node: THREE.Object3D, inherited?: Layer) => {
    if (!node.visible) return;
    const info = layers.get(node) ?? inherited ?? (node instanceof THREE.Mesh && node.geometry instanceof THREE.BoxGeometry ? { layer: 'terrain' as const } : undefined);
    if (node.layers.test(camera.layers) && (node instanceof THREE.Mesh || node instanceof THREE.Sprite || node instanceof THREE.Line || node instanceof THREE.Points)) {
      originals.set(node, node.layers.mask);
      if (node instanceof THREE.Mesh && info && info.layer !== 'overlay' && !isGlint(node)) world.push({ mesh: node, info: effective(node, info) });
      else overlay.push(node);
    }
    for (const child of node.children) visit(child, info);
  };
  visit(scene);
  const background = scene.background;
  return {
    world, overlay,
    onlyWorld() { for (const o of overlay) o.layers.mask = 0; },
    onlyOverlay() {
      for (const o of overlay) o.layers.mask = originals.get(o)!;
      for (const { mesh } of world) mesh.layers.mask = 0;
      scene.background = null;
    },
    restore() {
      for (const [o, mask] of originals) o.layers.mask = mask;
      scene.background = background;
    },
  };
}
