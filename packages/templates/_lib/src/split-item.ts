// 一件平面物品沿一条锯齿裂缝断成左右两半（ccleaf-234 P03 的卡：两半断件……，docs/ccleaf-234-plan.md）。
// 物品贴图换成自己的着色器：按裂缝丢掉另一边的像素，裂缝两侧描一道边（参考片里断口是白的）。
// 整件（还没断）也走同一个着色器，断开的那一帧前后画面一致。只对单层、无染色的二维图标做裂纹裁切。
// 取不到贴图的物品（方块这类）整件照常画、不断开。在 setup 里建；update 里只按 t 改位置（硬性规则 2）。
import type { ItemHandle, SetupContext } from '@allay/template-sdk';

type Three = SetupContext['THREE'];
type Object3D = InstanceType<Three['Object3D']>;
type Material = InstanceType<Three['Material']>;
type Texture = InstanceType<Three['Texture']>;

/** 裂缝最多几个折点 */
export const MAX_CRACK_POINTS = 8;

export interface SplitItemOptions {
  /** 裂缝折线（贴图坐标：u 从左到右、v 从上到下，都是 0–1），按 v 从小到大排，首点 v = 0、末点 v = 1 */
  crack: readonly (readonly [number, number])[];
  /** 断口描边的宽度（贴图坐标，按水平距离量；0 不描） */
  edge: number;
  /** 断口描边的颜色（默认白色） */
  edgeColor?: string;
}

/** 裂缝在贴图第 v 行（从上往下）的 u；和着色器里同一个算法（测试用） */
export function crackU(crack: readonly (readonly [number, number])[], v: number): number {
  let u = crack[0]?.[0] ?? 0.5;
  for (let i = 1; i < crack.length; i++) {
    const a = crack[i - 1]!;
    const b = crack[i]!;
    if (v >= a[1] && v <= b[1]) u = a[0] + ((b[0] - a[0]) * (v - a[1])) / Math.max(1e-5, b[1] - a[1]);
  }
  return u;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float uSide;
uniform vec2 uCrack[${MAX_CRACK_POINTS}];
uniform int uCount;
uniform float uEdge;
uniform vec3 uEdgeColor;
uniform float uOpacity;
varying vec2 vUv;
float crackU(float v) {
  float u = uCrack[0].x;
  for (int i = 1; i < ${MAX_CRACK_POINTS}; i++) {
    if (i >= uCount) break;
    vec2 a = uCrack[i - 1];
    vec2 b = uCrack[i];
    if (v >= a.y && v <= b.y) u = mix(a.x, b.x, (v - a.y) / max(1e-5, b.y - a.y));
  }
  return u;
}
void main() {
  vec4 c = texture2D(map, vUv);
  if (c.a < 0.5) discard;
  float d = vUv.x - crackU(1.0 - vUv.y);
  if (uSide < 0.0 && d > 0.0) discard;
  if (uSide > 0.0 && d <= 0.0) discard;
  vec3 rgb = c.rgb;
  if (uSide != 0.0 && abs(d) < uEdge) rgb = uEdgeColor;
  gl_FragColor = vec4(rgb, uOpacity);
  #include <colorspace_fragment>
}
`;

export interface SplitItem {
  /** 整件、左半、右半：各是一个边长 1 的方片（中心在图标中心），模板自己摆位置、缩放、转角 */
  whole: Object3D;
  left: Object3D;
  right: Object3D;
  /** 能不能断开（取到了物品贴图） */
  splittable: boolean;
  setOpacity(a: number): void;
  dispose(): void;
}

/** 仅供二维图标的裂纹、碎片或光效使用。返回引擎借出的贴图，调用方不能改写或释放。
 * 方块、组合模型、染色层都不能用第一张贴图代替。返回 null 时用 single() 显示完整对象。
 */
export function itemMap(ctx: SetupContext, handle: ItemHandle): Texture | null {
  if (handle.kind !== 'item') return null;
  const { THREE } = ctx;
  let map: Texture | null = null;
  let layers = 0;
  handle.single({ view: 'gui', glint: false }).traverse((o: Object3D) => {
    if (!(o instanceof THREE.Mesh)) return;
    layers++;
    const m = o.material;
    if (m instanceof THREE.MeshBasicMaterial && m.color.r === 1 && m.color.g === 1 && m.color.b === 1) map = m.map;
  });
  return layers === 1 ? map : null;
}

/** 建整件和两半（都加进 scene，先都藏着） */
export function splitItem(ctx: SetupContext, handle: ItemHandle, opts: SplitItemOptions): SplitItem {
  const { THREE, scene } = ctx;
  const own: Material[] = [];
  const geometries: InstanceType<Three['PlaneGeometry']>[] = [];
  const map = itemMap(ctx, handle);
  const pts = opts.crack.slice(0, MAX_CRACK_POINTS);
  const crack = Array.from({ length: MAX_CRACK_POINTS }, (_, i) => new THREE.Vector2(...(pts[Math.min(i, pts.length - 1)] ?? [0.5, 0])));
  const opacity = { value: 1 };
  const piece = (side: number): Object3D => {
    const g = new THREE.Group();
    if (map) {
      const geometry = new THREE.PlaneGeometry(1, 1);
      geometries.push(geometry);
      const m = new THREE.ShaderMaterial({
        uniforms: {
          map: { value: map },
          uSide: { value: side },
          uCrack: { value: crack },
          uCount: { value: pts.length },
          uEdge: { value: opts.edge },
          uEdgeColor: { value: new THREE.Color(opts.edgeColor ?? '#FFFFFF') },
          uOpacity: opacity,
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
      });
      own.push(m);
      g.add(new THREE.Mesh(geometry, m));
    } else if (side <= 0) {
      // 取不到贴图：整件和“左半”都是原样的物品，右半是空的
      g.add(handle.single({ view: 'gui' }));
    }
    g.visible = false;
    scene.add(g);
    return g;
  };
  return {
    whole: piece(0),
    left: piece(-1),
    right: piece(1),
    splittable: map !== null,
    setOpacity(a) {
      opacity.value = a;
    },
    dispose() {
      for (const m of own) m.dispose();
      for (const g of geometries) g.dispose();
    },
  };
}
