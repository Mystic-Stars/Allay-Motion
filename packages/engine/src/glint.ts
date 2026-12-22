// 附魔光效（主控 2026-12-09：引擎的公共能力，物品、盔甲和模板里画的附魔物品共用）。
// 规则按游戏 26.1.2 本机核对（数值和规则，不抄代码）：
// - 贴图：物品和实体用 misc/enchanted_glint_item，盔甲用 misc/enchanted_glint_armor（模糊过滤，重复铺开）；
// - 贴图坐标 = 平移(−o0, o1) · 绕 z 转 π/18 · 缩放 s 乘上面原来的贴图坐标；毫秒数 = 真实毫秒 × 光效速度（默认 0.5）× 8，
//   o0 = (毫秒 mod 110000) / 110000，o1 = (毫秒 mod 30000) / 30000。s：物品 8（对图集坐标），实体 0.5，盔甲 0.16；
// - 混合：结果 = 光效² + 原来的颜色（源因子取源颜色、目标因子 1，在 sRGB 里），光效先乘强度（默认 0.75）；不写深度、不剔除背面。
// 画面是时间的纯函数：毫秒数取模板时间 t，不读真实时间。
import { registerLit } from './lighting';
import * as THREE from 'three';

export const GLINT_TEXTURES = { item: 'minecraft:misc/enchanted_glint_item', armor: 'minecraft:misc/enchanted_glint_armor' } as const;
/** 光效速度、强度：游戏选项的默认值 */
export const GLINT_SPEED = 0.5;
export const GLINT_STRENGTH = 0.75;
/**
 * 每种画法的缩放。游戏里物品的贴图坐标是物品图集里的坐标，缩放 8；我们的物品贴图坐标是单张贴图的 0–1，
 * 按 1024 像素宽的图集折算（16 像素的物品占图集的 1/64）：8 × 16 / 1024
 */
export const GLINT_SCALE = { item: (8 * 16) / 1024, entity: 0.5, armor: 0.16 } as const;
export type GlintKind = keyof typeof GLINT_SCALE;

/** 默认就带光效的物品（游戏里这些物品自带“附魔光效覆盖”为真） */
export const DEFAULT_GLINT_ITEMS: ReadonlySet<string> = new Set([
  'minecraft:enchanted_golden_apple',
  'minecraft:experience_bottle',
  'minecraft:written_book',
  'minecraft:nether_star',
  'minecraft:enchanted_book',
  'minecraft:end_crystal',
  'minecraft:debug_stick',
]);

/** t 秒时两层滚动的偏移（o0, o1） */
export function glintOffsetAt(t: number, speed = GLINT_SPEED, out = new THREE.Vector2()): THREE.Vector2 {
  const ms = Math.floor(Math.max(0, t) * 1000 * speed * 8);
  return out.set((ms % 110000) / 110000, (ms % 30000) / 30000);
}

/** 贴图坐标的变换（给测试和 CPU 端核对）：uv' = T(−o0, o1) · R(π/18) · S(s) · uv */
export function glintUv(uv: readonly [number, number], offset: THREE.Vector2, scale: number): [number, number] {
  const c = Math.cos(Math.PI / 18);
  const s = Math.sin(Math.PI / 18);
  const x = uv[0] * scale;
  const y = uv[1] * scale;
  return [c * x - s * y - offset.x, s * x + c * y + offset.y];
}

/** 光效的时间：引擎每个子帧更新一次（EngineResources.applyAnimations），所有光效材质共用 */
export interface GlintClock {
  readonly glintOffset: { value: THREE.Vector2 };
}
/** 没有时钟的地方（缩略图、结构编辑器）停在 t = 0 */
const STILL: GlintClock = { glintOffset: { value: new THREE.Vector2() } };

/**
 * 物品栏图标这种只画一次的地方用的时钟：游戏里光带一直在物品上扫过，静止的一张停在 t = 0 时常常正好落在暗处，
 * 看起来像没有光效。这里在光效贴图上找一个整件物品（贴图坐标 0–1）平均最亮的偏移，停在那里。按贴图缓存
 */
const brightest = new WeakMap<THREE.Texture, GlintClock>();
export function iconGlintClock(glint: THREE.Texture, kind: GlintKind = 'item'): GlintClock {
  const cached = brightest.get(glint);
  if (cached) return cached;
  const info = (glint.userData as { allay?: { pixels: Uint8Array; width: number; height: number } }).allay;
  const offset = new THREE.Vector2();
  if (info && info.width > 0 && info.height > 0) {
    const { pixels, width, height } = info;
    const lum = (u: number, v: number) => {
      const x = Math.floor((((u % 1) + 1) % 1) * width);
      const y = height - 1 - Math.floor((((v % 1) + 1) % 1) * height);
      const i = (y * width + x) * 4;
      // 加上去的是 (强度 × 光效)²：按这个比亮
      const k = (GLINT_STRENGTH * (pixels[i]! + pixels[i + 1]! + pixels[i + 2]!)) / (3 * 255);
      return k * k;
    };
    let best = -1;
    const scale = GLINT_SCALE[kind];
    const probe = new THREE.Vector2();
    for (let a = 0; a < 64; a++)
      for (let b = 0; b < 64; b++) {
        probe.set(a / 64, b / 64);
        let sum = 0;
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 8; x++) {
            const [u, v] = glintUv([(x + 0.5) / 8, (y + 0.5) / 8], probe, scale);
            sum += lum(u, v);
          }
        if (sum > best) {
          best = sum;
          offset.copy(probe);
        }
      }
  }
  const clock: GlintClock = { glintOffset: { value: offset } };
  brightest.set(glint, clock);
  return clock;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D glint;
uniform sampler2D mask;
uniform float maskCut;
uniform float hasMask;
uniform vec2 offset;
uniform float scale;
uniform float strength;
varying vec2 vUv;
vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
void main() {
  // 底下那一层透明（镂空）的地方不画：游戏靠深度“相等”做到，这里直接看底层贴图的透明度
  vec4 base = texture2D(mask, vUv);
  if (base.a < maskCut) discard;
  const float A = 0.17364817766693033; // sin(π/18)
  const float B = 0.984807753012208;   // cos(π/18)
  vec2 p = vUv * scale;
  vec2 g = vec2(B * p.x - A * p.y, A * p.x + B * p.y) + vec2(-offset.x, offset.y);
  vec4 c = texture2D(glint, g);
  if (c.a < 0.1) discard;
  // 游戏在 sRGB 里算：光效² 加到原来的颜色上（帧缓冲到 1 截断）。引擎在线性里混合，这里拿底层贴图的颜色当作“原来的颜色”，
  // 算出 sRGB 里加完以后和加之前的差（换回线性）再加上去；明暗、染色不算在内，所以只是近似
  vec3 s = toSrgb(c.rgb) * strength;
  vec3 b = hasMask > 0.5 ? toSrgb(base.rgb) : vec3(0.5);
  gl_FragColor = vec4(max(toLinear(min(b + s * s, vec3(1.0))) - toLinear(b), vec3(0.0)), 1.0);
}`;

/** 光效材质：glint 是光效贴图（需要重复铺开），mask 是底下那层的贴图（看透明度），maskCut 是底层的透明阈值 */
export function createGlintMaterial(glint: THREE.Texture, mask: THREE.Texture | null, kind: GlintKind, clock: GlintClock = STILL, maskCut = 0.1): THREE.ShaderMaterial {
  return registerLit(new THREE.ShaderMaterial({
    uniforms: {
      glint: { value: glint },
      mask: { value: mask ?? WHITE },
      maskCut: { value: mask ? maskCut : 0 },
      hasMask: { value: mask ? 1 : 0 },
      offset: clock.glintOffset,
      scale: { value: GLINT_SCALE[kind] },
      strength: { value: GLINT_STRENGTH },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  }), { kind: 'unlit' });
}

const WHITE = (() => {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
})();

type GlintTextureSource = { texture(id: string, warn: (m: string) => void, optional: boolean, filter?: 'nearest' | 'linear'): Promise<THREE.Texture | null> };

/** 取光效贴图（模糊过滤、重复铺开）；没有原版素材时返回 null，不记警告（光效是锦上添花） */
export async function loadGlintTexture(resources: GlintTextureSource, which: keyof typeof GLINT_TEXTURES, warn: (m: string) => void): Promise<THREE.Texture | null> {
  const tex = await resources.texture(GLINT_TEXTURES[which], warn, true, 'linear');
  if (!tex) return null;
  if (tex.wrapS !== THREE.RepeatWrapping || tex.wrapT !== THREE.RepeatWrapping) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
  }
  return tex;
}

/** 一个材质底下的贴图和透明阈值（MeshBasicMaterial 的 map / alphaTest，实体着色器的 map 统一变量） */
function maskOf(m: THREE.Material): { map: THREE.Texture | null; cut: number } {
  if (m instanceof THREE.ShaderMaterial) return { map: (m.uniforms.map?.value as THREE.Texture | undefined) ?? null, cut: 0.1 };
  const map = (m as THREE.MeshBasicMaterial).map ?? null;
  return { map, cut: m.alphaTest > 0 ? m.alphaTest : 0.1 };
}

/**
 * 给 object 里的每个网格叠一层光效（同一份几何，挂成它的子节点，跟着动），返回释放用的函数。
 * only 给了时只给它挑中的网格叠（盔甲：只叠盔甲层）
 */
export function addGlint(object: THREE.Object3D, glint: THREE.Texture, kind: GlintKind, clock: GlintClock = STILL, only?: (mesh: THREE.Mesh) => boolean): () => void {
  const meshes: THREE.Mesh[] = [];
  object.traverse((o) => {
    if (o instanceof THREE.Mesh && o.name !== 'glint' && (!only || only(o))) meshes.push(o);
  });
  const owned: THREE.Material[] = [];
  const cache = new Map<THREE.Material, THREE.ShaderMaterial>();
  const glintFor = (m: THREE.Material) => {
    let g = cache.get(m);
    if (!g) {
      const { map, cut } = maskOf(m);
      g = createGlintMaterial(glint, map, kind, clock, cut);
      cache.set(m, g);
      owned.push(g);
    }
    return g;
  };
  const added: THREE.Mesh[] = [];
  for (const mesh of meshes) {
    const material = Array.isArray(mesh.material) ? mesh.material.map(glintFor) : glintFor(mesh.material);
    const overlay = new THREE.Mesh(mesh.geometry, material);
    overlay.name = 'glint';
    // 在它底下那层之后画（底层自己的顺序再加一点）
    overlay.renderOrder = mesh.renderOrder + 0.5;
    mesh.add(overlay);
    added.push(overlay);
  }
  return () => {
    for (const o of added) o.removeFromParent();
    for (const m of owned) m.dispose();
  };
}
