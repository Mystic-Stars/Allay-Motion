import * as THREE from 'three';
import { shaderSceneSchema, type ShaderScene, type ShaderLayer, type SetupContext } from '@allay/template-sdk';

export interface Layer {
  layer: ShaderLayer;
  id?: string;
  blockAt?: (index: number) => string;
  transform?: () => Float32Array | null;
}
const layers = new WeakMap<THREE.Object3D, Layer>();
export function markLayer<T extends THREE.Object3D>(object: T, layer: ShaderLayer, id?: string, structure?: Pick<Layer, 'blockAt' | 'transform'>): T {
  layers.set(object, { layer, id, ...structure });
  return object;
}

export class SceneControls {
  private value?: ShaderScene | ((t: number) => ShaderScene);
  constructor(private readonly project: () => ShaderScene | undefined) {}
  readonly api: Pick<SetupContext, 'setShaderScene' | 'setShaderLayer' | 'getShaderScene'> = {
    getShaderScene: () => {
      const { light, interval, worldTime } = this.project() ?? {};
      return shaderSceneSchema.parse({ light, interval, worldTime });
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
      if (node instanceof THREE.Mesh && info && info.layer !== 'overlay') world.push({ mesh: node, info });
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

/** 日出在东方。阴影正交相机对准镜头焦平面，夜间使用月亮的方向。 */
export function skyAt(t: number, camera: THREE.Camera, settings: ShaderScene, rotation: number, distance: number) {
  const { start, speed } = settings.worldTime ?? { start: 6000, speed: 0 };
  const ticks = Math.floor(start + t * speed);
  const worldTime = THREE.MathUtils.euclideanModulo(ticks, 24000);
  const sunAngle = worldTime / 24000;
  const phase = sunAngle * 2 * Math.PI;
  const sun = new THREE.Vector3(Math.cos(phase), Math.sin(phase), 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(rotation));
  const direction = sun.clone().multiplyScalar(sun.y >= 0 ? 1 : -1);
  const shadow = new THREE.OrthographicCamera(-distance, distance, distance, -distance, 0.01, 4 * distance);
  const eye = camera.getWorldPosition(new THREE.Vector3());
  const focus = camera instanceof THREE.OrthographicCamera ? Math.abs(eye.dot(camera.getWorldDirection(new THREE.Vector3()))) : distance / 2;
  const center = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(focus).add(eye);
  shadow.position.copy(direction).multiplyScalar(2 * distance).add(center);
  shadow.up.set(0, 0, 1);
  shadow.lookAt(center);
  shadow.updateMatrixWorld();
  const sunPosition = sun.clone().transformDirection(camera.matrixWorldInverse).multiplyScalar(100);
  const moonPosition = sunPosition.clone().negate();
  const daylight = THREE.MathUtils.clamp(sun.y * 4 + 0.4, 0.06, 1);
  const color = new THREE.Color(settings.light?.color ?? '#ffffff');
  return {
    shadow, values: {
      worldTime, worldDay: Math.floor(ticks / 24000), sunAngle, shadowAngle: sunAngle % 0.5,
      sunPosition, moonPosition, shadowLightPosition: sun.y >= 0 ? sunPosition : moonPosition,
      upPosition: new THREE.Vector3(0, 1, 0).transformDirection(camera.matrixWorldInverse).multiplyScalar(100),
      skyColor: [0.5 * daylight, 0.72 * daylight, daylight], fogColor: [0.76 * daylight, 0.84 * daylight, daylight],
      eyeBrightness: [(settings.light?.level ?? 0) * 16, 240], eyeBrightnessSmooth: [(settings.light?.level ?? 0) * 16, 240],
      amLightPosition: settings.light?.position ?? [0, 0, 0], amLightLevel: settings.light?.level ?? 0, amLightColor: color.toArray(),
      shadowModelView: shadow.matrixWorldInverse, shadowModelViewInverse: shadow.matrixWorld,
      shadowProjection: shadow.projectionMatrix, shadowProjectionInverse: shadow.projectionMatrixInverse,
    }
  };
}
