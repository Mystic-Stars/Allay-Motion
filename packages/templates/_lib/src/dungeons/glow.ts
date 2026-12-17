// 柔光的近似（docs/template-catalog-dungeons.md P-D4）：径向光晕、带透明度渐变的光柱。
// 导出是直通 alpha，做不了加法混合（docs/template-catalog.md 3.3、docs/05-export.md 5.4），所以都是“半透明的亮色”盖上去：
// 盖在暗的素材上像发光，盖在亮的素材上会显得发灰。这是已知的限制，不是 bug。
// 形状函数是纯函数（测试直接测）；建对象的函数只在 setup 里用，update(t) 里只改它们给的句柄。
import type { SetupContext } from '@allay/template-sdk';

type Three = SetupContext['THREE'];
type Mesh = InstanceType<Three['Mesh']>;
type Texture = InstanceType<Three['Texture']>;

/**
 * 光晕的径向衰减：r 是到中心的距离（0 中心、1 边），core 是中心实心部分的半径（0–1），
 * 之外按高斯落到边上几乎为 0（边上恰好为 0，贴图四边不露线）
 */
export function glowFalloff(r: number, core = 0.15): number {
  if (!(r < 1)) return 0;
  const c = Math.min(0.95, Math.max(0, core));
  if (r <= c) return 1;
  const u = (r - c) / (1 - c);
  // 高斯乘一个在 1 处归零的窗
  return Math.exp(-4.5 * u * u) * (1 - u * u);
}

/** 白色光晕贴图（size × size，alpha 按 glowFalloff，线性过滤），在 setup 里建一次，乘颜色用 */
export function glowTexture(ctx: SetupContext, size = 64, core = 0.15): Texture {
  const { THREE } = ctx;
  const n = Math.max(8, Math.min(256, Math.round(size)));
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = ((x + 0.5) / n) * 2 - 1;
      const dy = ((y + 0.5) / n) * 2 - 1;
      const i = (y * n + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(glowFalloff(Math.hypot(dx, dy), core) * 255);
    }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export interface GlowHandle {
  mesh: Mesh;
  /** 直径，设计单位 */
  setSize(d: number): void;
  setColor(hex: string): void;
  setOpacity(a: number): void;
}

/** 一个光晕（圆形四边形，贴 glowTexture），中心在原点 */
export function glowSprite(ctx: SetupContext, tex: Texture, color: string, diameter: number): GlowHandle {
  const { THREE } = ctx;
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(color), transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.scale.set(diameter, diameter, 1);
  return {
    mesh,
    setSize: (d) => mesh.scale.set(Math.max(1e-3, d), Math.max(1e-3, d), 1),
    setColor: (hex) => mat.color.set(hex),
    setOpacity: (a) => {
      mat.opacity = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
    },
  };
}

export interface BeamShape {
  /** 底部的不透明度（0–1） */
  base: number;
  /** 往上衰减的指数：越大越快变淡 */
  falloff: number;
  /** 两侧软边占半宽的比例（0–1） */
  soft: number;
}

/**
 * 光柱的 alpha：u 横向 0–1（0.5 是中线），v 竖向 0–1（0 底部），按 shape 衰减。和着色器里的写法一一对应
 */
export function beamAlpha(u: number, v: number, shape: BeamShape): number {
  if (v < 0 || v > 1 || u < 0 || u > 1) return 0;
  const side = 1 - Math.abs(u * 2 - 1);
  const soft = Math.max(1e-3, Math.min(1, shape.soft));
  const edge = Math.min(1, side / soft);
  const k = edge * edge * (3 - 2 * edge);
  return Math.max(0, Math.min(1, shape.base)) * Math.pow(1 - v, Math.max(0.01, shape.falloff)) * k;
}

export interface BeamHandle {
  mesh: Mesh;
  setColor(hex: string): void;
  /** 整体的不透明度（乘在 beamAlpha 上） */
  setOpacity(a: number): void;
  /** 顶端的高度（0–1，光柱从下往上升起用）：v 超过它的部分不画 */
  setReach(r: number): void;
}

/** 一根光柱：宽 width、高 height 的四边形，底边在原点，alpha 按 beamAlpha。一次绘制 */
export function lightBeam(ctx: SetupContext, opts: { width: number; height: number; color: string; shape?: Partial<BeamShape> }): BeamHandle {
  const { THREE } = ctx;
  const shape: BeamShape = { base: 0.85, falloff: 1.6, soft: 0.7, ...opts.shape };
  const uniforms = {
    uColor: { value: new THREE.Color(opts.color) },
    uOpacity: { value: 1 },
    uReach: { value: 1 },
    uBase: { value: shape.base },
    uFalloff: { value: shape.falloff },
    uSoft: { value: Math.max(1e-3, shape.soft) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor; uniform float uOpacity; uniform float uReach; uniform float uBase; uniform float uFalloff; uniform float uSoft;
varying vec2 vUv;
void main() {
  float side = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float e = min(1.0, side / uSoft);
  float k = e * e * (3.0 - 2.0 * e);
  float a = clamp(uBase, 0.0, 1.0) * pow(1.0 - vUv.y, max(0.01, uFalloff)) * k;
  // 顶端按 uReach 截断，留一点软边（约 2% 高）
  a *= 1.0 - smoothstep(uReach - 0.02, uReach, vUv.y);
  gl_FragColor = vec4(uColor, a * uOpacity);
}`,
  });
  const geo = new THREE.PlaneGeometry(opts.width, opts.height);
  geo.translate(0, opts.height / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  return {
    mesh,
    setColor: (hex) => uniforms.uColor.value.set(hex),
    setOpacity: (a) => {
      uniforms.uOpacity.value = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
    },
    setReach: (r) => {
      uniforms.uReach.value = Math.min(1.02, Math.max(0, Number.isFinite(r) ? r : 0));
    },
  };
}
