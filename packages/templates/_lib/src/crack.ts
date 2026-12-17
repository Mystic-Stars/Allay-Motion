// 裂纹叠在一张贴图上（ccleaf-234 P03 的卡：凿块出物、格框崩落……，docs/ccleaf-234-plan.md）：
// 原版挖方块的裂纹（block/destroy_stage_0…9，运行时从资源栈取）照游戏的画法乘上去（颜色 × 裂纹 × 2：裂纹贴图的中灰不变色、深色压暗），
// 只画在底图不透明的像素上。底图和裂纹按同一套贴图坐标铺（一张 16 × 16 的物品贴图正好对一张裂纹）。
// 在 setup 里建；update 里只改第几级（硬性规则 2）。
import type { SetupContext } from '@allay/template-sdk';

type Three = SetupContext['THREE'];
type Texture = InstanceType<Three['Texture']>;
type Mesh = InstanceType<Three['Mesh']>;

/** 裂纹一共几级 */
export const CRACK_STAGES = 10;

/** 第 i 级裂纹的贴图 ID */
export const destroyStageId = (i: number): string => `minecraft:block/destroy_stage_${i}`;

/** 取全部十级裂纹；资源栈里缺的级是 null（那一级不画裂纹，不记警告） */
export async function loadCrackStages(ctx: SetupContext): Promise<(Texture | null)[]> {
  return Promise.all(Array.from({ length: CRACK_STAGES }, (_, i) => ctx.resources.texture(destroyStageId(i), { optional: true, filter: 'nearest' })));
}

/** 按递增的切换时刻查裂纹级数；第一道之前、时间无效时为 −1（不画）。 */
export function crackStageAt(f: number, times: readonly number[]): number {
  for (let i = Math.min(times.length, CRACK_STAGES) - 1; i >= 0; i--) {
    if (f >= times[i]!) return i;
  }
  return -1;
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
uniform sampler2D crack;
uniform float uCrack;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(map, vUv);
  if (c.a < 0.5) discard;
  vec3 rgb = c.rgb;
  if (uCrack > 0.5) {
    vec4 k = texture2D(crack, vUv);
    rgb *= mix(vec3(1.0), k.rgb * 2.0, k.a);
  }
  gl_FragColor = vec4(rgb, uOpacity);
  #include <colorspace_fragment>
}
`;

export interface CrackedSprite {
  /** 边长 1 的方片，中心在原点 */
  mesh: Mesh;
  /** 第几级裂纹（−1 或缺这一级时不画） */
  setStage(i: number): void;
  setOpacity(a: number): void;
  dispose(): void;
}

/** 底图 map 上叠裂纹的方片（不加进 scene） */
export function crackedSprite(ctx: SetupContext, map: Texture, stages: readonly (Texture | null)[]): CrackedSprite {
  const { THREE } = ctx;
  const geometry = new THREE.PlaneGeometry(1, 1);
  const uniforms = { map: { value: map }, crack: { value: map }, uCrack: { value: 0 }, uOpacity: { value: 1 } };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true });
  const mesh = new THREE.Mesh(geometry, material);
  return {
    mesh,
    setStage(i) {
      const tex = i >= 0 ? (stages[Math.min(i, stages.length - 1)] ?? null) : null;
      uniforms.uCrack.value = tex ? 1 : 0;
      if (tex) uniforms.crack.value = tex;
    },
    setOpacity(a) {
      uniforms.uOpacity.value = a;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

const srgbToLinear = (c: number): number => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const linearToSrgb = (v: number): number => {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(255 * Math.min(1, Math.max(0, c)));
};

/**
 * 把一级裂纹照着色器同样的算法（颜色 × mix(1, 裂纹 × 2, 裂纹 alpha)）烤进底图，得到一张新的贴图（碎块带着裂纹飞出去时用）。
 * 底图和裂纹都得是读得到像素的 DataTexture（按同一套贴图坐标铺，最近邻取裂纹）；读不到时返回 null，调用方照用底图。
 * 标成 sRGB 的贴图按着色器的读法先换到线性再乘。
 */
export function bakeCrack(ctx: SetupContext, map: Texture, crack: Texture | null): InstanceType<Three['DataTexture']> | null {
  const { THREE } = ctx;
  const img = map.image as { data?: unknown; width?: number; height?: number } | null;
  const kimg = crack?.image as { data?: unknown; width?: number; height?: number } | null | undefined;
  if (!crack || !img || !(img.data instanceof Uint8Array) || !img.width || !img.height) return null;
  if (!kimg || !(kimg.data instanceof Uint8Array) || !kimg.width || !kimg.height) return null;
  const mapSrgb = map.colorSpace === THREE.SRGBColorSpace;
  const crackSrgb = crack.colorSpace === THREE.SRGBColorSpace;
  const decode = (c: number, srgb: boolean) => (srgb ? srgbToLinear(c) : c / 255);
  const encode = (v: number) => (mapSrgb ? linearToSrgb(v) : Math.round(255 * Math.min(1, Math.max(0, v))));
  const { width: w, height: h } = img;
  const kw = kimg.width;
  const kh = kimg.height;
  const src = img.data;
  const ks = kimg.data;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const ky = Math.min(kh - 1, Math.floor(((y + 0.5) / h) * kh));
    for (let x = 0; x < w; x++) {
      const kx = Math.min(kw - 1, Math.floor(((x + 0.5) / w) * kw));
      const o = (y * w + x) * 4;
      const ko = (ky * kw + kx) * 4;
      const ka = (ks[ko + 3] ?? 0) / 255;
      for (let c = 0; c < 3; c++) {
        const f = 1 + (decode(ks[ko + c] ?? 0, crackSrgb) * 2 - 1) * ka;
        data[o + c] = encode(decode(src[o + c] ?? 0, mapSrgb) * f);
      }
      data[o + 3] = src[o + 3] ?? 0;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = map.colorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.flipY = map.flipY;
  tex.needsUpdate = true;
  return tex;
}
