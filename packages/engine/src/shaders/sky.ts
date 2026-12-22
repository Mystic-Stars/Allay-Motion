// 游戏画给光影的天空：头顶的天空圆盘、地平线、星星、太阳和月亮。光影的 gbuffers_skybasic / gbuffers_skytextured 把它们换成自己的天空，
// 在后处理里画天空的包也要靠这里填满没有方块的地方。尺寸和混合方式照游戏（LevelRenderer）和 Iris（HorizonRenderer）。
// 贴图由代码生成，不含游戏素材。
import * as THREE from 'three';
import type { Draw, Layer } from './scene';

export interface SkyPart {
  draw: Draw;
  stage: 'SKY' | 'STARS' | 'SUN' | 'MOON';
  /** 随太阳一起转，还是固定在世界上 */
  celestial: boolean;
  /** 叠加发光（SRC_ALPHA ONE） */
  additive: boolean;
}

/** 游戏里天空圆盘的高度（格） */
const HEIGHT = 16;
const SUN = 30;
const MOON = 20;
const DISTANCE = 100;

function texture(width: number, height: number, pixel: (x: number, y: number) => readonly [number, number, number]): THREE.DataTexture {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...pixel(x, y), 255], (y * width + x) * 4);
  const map = new THREE.DataTexture(data, width, height);
  map.magFilter = THREE.NearestFilter;
  map.minFilter = THREE.NearestFilter;
  map.needsUpdate = true;
  return map;
}
/** 中间一个亮方块，外面一圈光晕。黑底，叠加时看不见 */
const sunMap = () => texture(32, 32, (x, y) => {
  const d = Math.max(Math.abs(x - 15.5), Math.abs(y - 15.5));
  if (d < 4) return [255, 255, 235];
  const glow = Math.max(0, 1 - (d - 4) / 9) ** 2;
  return [Math.round(150 * glow), Math.round(95 * glow), Math.round(40 * glow)];
});
/** 4 × 2 的月相图，排列和游戏一样：满月开始，先亏后盈 */
const moonMap = () => texture(128, 64, (x, y) => {
  const phase = Math.floor(x / 32) + (y < 32 ? 4 : 0);
  const u = x % 32 - 15.5, v = y % 32 - 15.5;
  if (Math.max(Math.abs(u), Math.abs(v)) >= 4) return [0, 0, 0];
  const lit = 1 - Math.min(phase, 8 - phase) / 4;
  const edge = -4 + 8 * lit;
  const bright = phase <= 4 ? u < edge : u > -edge;
  return bright ? [215, 222, 235] : [22, 25, 32];
});

function mesh(positions: number[], uv = new Array<number>(positions.length / 3 * 2).fill(0), map?: THREE.Texture): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(positions.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: map ?? null, side: THREE.DoubleSide }));
}
/** 四个角按顺序给出的四边形，拆成两个三角形 */
const quad = <T>(a: T[], b: T[], c: T[], d: T[]) => [...a, ...b, ...c, ...a, ...c, ...d];

function disc(radius: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, b = (i + 1) * Math.PI / 4;
    out.push(0, HEIGHT, 0, radius * Math.cos(a), HEIGHT, radius * Math.sin(a), radius * Math.cos(b), HEIGHT, radius * Math.sin(b));
  }
  return out;
}
/** 圆盘以下的部分：一圈八边形的墙，加一个底 */
function horizon(radius: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, b = (i + 1) * Math.PI / 4;
    const [x, z, u, w] = [radius * Math.cos(a), radius * Math.sin(a), radius * Math.cos(b), radius * Math.sin(b)];
    out.push(...quad([x, HEIGHT, z], [u, HEIGHT, w], [u, -HEIGHT, w], [x, -HEIGHT, z]));
    out.push(0, -HEIGHT, 0, x, -HEIGHT, z, u, -HEIGHT, w);
  }
  return out;
}
function stars(): number[] {
  const out: number[] = [];
  let seed = 10842;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  for (let i = 0; i < 1500; i++) {
    const at = new THREE.Vector3(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1);
    const size = 0.15 + random() * 0.1, turn = random() * Math.PI * 2;
    const length = at.length();
    if (length <= 0.01 || length >= 1) continue;
    at.divideScalar(length);
    const side = new THREE.Vector3(at.y, at.z, -at.x).cross(at).normalize(), up = at.clone().cross(side);
    const corner = (k: number) => at.clone().multiplyScalar(DISTANCE)
      .addScaledVector(side, Math.cos(turn + k * Math.PI / 2) * size * Math.SQRT2)
      .addScaledVector(up, Math.sin(turn + k * Math.PI / 2) * size * Math.SQRT2).toArray();
    out.push(...quad(corner(0), corner(1), corner(2), corner(3)));
  }
  return out;
}

export class Sky {
  private readonly sky: SkyPart;
  private readonly rim: SkyPart;
  private readonly star: SkyPart;
  private readonly sun: SkyPart;
  private readonly moon: SkyPart;
  private phase = -1;
  /** radius：地平线离镜头多远（格） */
  constructor(radius: number) {
    const part = (m: THREE.Mesh, layer: Layer['layer'], stage: SkyPart['stage'], celestial: boolean, additive: boolean): SkyPart => ({ draw: { mesh: m, info: { layer } }, stage, celestial, additive });
    this.sky = part(mesh(disc(radius * 2)), 'skybasic', 'SKY', false, false);
    this.rim = part(mesh(horizon(radius)), 'skybasic', 'SKY', false, false);
    this.star = part(mesh(stars()), 'skybasic', 'STARS', true, true);
    const face = (size: number, y: number) => quad([-size, y, -size], [size, y, -size], [size, y, size], [-size, y, size]);
    this.sun = part(mesh(face(SUN, DISTANCE), quad([0, 0], [1, 0], [1, 1], [0, 1]), sunMap()), 'skytextured', 'SUN', true, true);
    this.moon = part(mesh(face(MOON, -DISTANCE), undefined, moonMap()), 'skytextured', 'MOON', true, true);
  }
  /** 这一刻要画的部分，从后往前。properties 里 sun=false 这类开关由包自己关掉对应的天体。 */
  parts(skyColor: readonly number[], fogColor: readonly number[], angle: number, moonPhase: number, properties: Record<string, string>): SkyPart[] {
    const paint = (part: SkyPart, rgb: readonly number[]) => {
      // 顶点流会把材质色从线性换回 sRGB，这里先反过来
      (part.draw.mesh.material as THREE.MeshBasicMaterial).color.setRGB(rgb[0]!, rgb[1]!, rgb[2]!, THREE.SRGBColorSpace);
    };
    paint(this.sky, skyColor);
    paint(this.rim, fogColor);
    const out = [this.rim, this.sky];
    const night = THREE.MathUtils.clamp(1 - (Math.cos(angle * Math.PI * 2) * 2 + 0.25), 0, 1) ** 2 * 0.5;
    if (night > 0 && properties.stars !== 'false') {
      paint(this.star, [night, night, night]);
      (this.star.draw.mesh.material as THREE.MeshBasicMaterial).opacity = night;
      out.push(this.star);
    }
    if (properties.sun !== 'false') out.push(this.sun);
    if (properties.moon !== 'false') {
      if (this.phase !== moonPhase) {
        this.phase = moonPhase;
        const u = (moonPhase % 4) / 4, v = moonPhase < 4 ? 0.5 : 0;
        const uv = this.moon.draw.mesh.geometry.getAttribute('uv') as THREE.BufferAttribute;
        uv.array.set(quad([u, v], [u + 0.25, v], [u + 0.25, v + 0.5], [u, v + 0.5]));
        uv.needsUpdate = true;
      }
      out.push(this.moon);
    }
    return out;
  }
}
