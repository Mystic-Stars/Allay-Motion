// 描边线稿（docs/02-engine.md 2.12.6）：轮廓、折边、材质交界处画线，像 Blender 的 Line Art / Freestyle。
//
// 先把世界里的东西多画一遍，每个像素记下面法线和材质编号（lighting.ts 的 uLitMode 5），再按它和深度在画面上找边。
// 实时画面和高质量渲染用的是同一步：路径追踪的颜色盖上去以后，深度和编号仍是实时画的，线正好落在同样的位置。
//
// 取样的位置一律偏移偶数个像素，原因同 look-surface.ts：半透明的东西按 2 × 2 个像素分段取舍。
import { AdditiveBlending, type Material, type Texture } from 'three';

/** 线最多分几圈找边；更粗时每圈隔得更开 */
const RINGS = 6;

/**
 * 材质编号放在半浮点里。结构图集里的贴图按名字算，1–2039（2048 以内的整数是准的）；别的材质每次画之前按场景里的顺序现编，
 * 从 2048 起的偶数（4096 以内偶数是准的），人物和生物的从 FIGURES 起。几段不重叠，也不看以前画过什么，预览和导出才一样
 */
const HASHES = 2039;
const COUNTED = 512;
/** 编号从这里起的是人物、生物这种按皮肤像素拼的模型（createEntityMaterial），倒角画得比方块细 */
export const FIGURES = 2048 + 2 * COUNTED;
export function lineIdOf(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (Math.imul(h, 31) + name.charCodeAt(i)) >>> 0;
  return (h % HASHES) + 1;
}

const groups = new WeakMap<Material, object>();
/** 叠在一起的几层（生物的花纹、物品的各层）算同一种材质，层与层之间不画线 */
export function groupLines(key: object, material: Material): void {
  groups.set(material, key);
}

let numbers = new Map<object, number>();
/** 描边按它分材质 */
export const lineKeyOf = (m: Material): object => groups.get(m) ?? (m as Material & { map?: Texture | null }).map ?? m;
/** 按给的顺序编号；同一组、同一张贴图的是同一个 */
export function numberLines(materials: Iterable<Material>): void {
  numbers = new Map();
  let [others, figures] = [0, 0];
  for (const m of materials) {
    const key = lineKeyOf(m);
    if (numbers.has(key)) continue;
    numbers.set(key, m.userData.figure === true ? FIGURES + 2 * (figures++ % COUNTED) : 2048 + 2 * (others++ % COUNTED));
  }
}

/** 光晕、草方块侧面的叠加层不参与描边（0）；镂空的方块贴图是负的 */
export const drawsLines = (m: Material): boolean => m.blending !== AdditiveBlending && m.userData.overlay !== true;
export function lineIdFor(m: Material): number {
  return drawsLines(m) ? (numbers.get(lineKeyOf(m)) ?? 0) * (m.userData.render === 'cutout' ? -1 : 1) : 0;
}

/** 描边和倒角共用：读那一遍记下的面法线（相机空间） */
export const LINE_NORMAL = /* glsl */ `
uniform sampler2D tLine; // 法线（八面体）、编号（负的是镂空贴图）、有没有东西
vec3 normalOf(vec2 e) {
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return normalize(n * mat3(uCamWorld));
}
`;

/**
 * 线。轮廓只画在前面那个东西的里侧，雾和景深才按它自己的深度算；折边和材质交界两侧各画一半。
 * 需要 HEAD、VIEW、COC
 */
export const LINES_FRAGMENT = (head: string, view: string, coc: string): string => /* glsl */ `${head}
${view}${coc}${LINE_NORMAL}
uniform vec4 uLine; // 宽度（像素）、浓淡、折边角度的余弦、从多远开始变细（0 不变细）
uniform vec3 uLineOn; // 轮廓、折边、材质交界
uniform vec3 uLineColor;
uniform float uScale; // 离镜头 1 远处一个设计单位几个像素
uniform vec3 uLineWater; // 高质量渲染的水面：高度、看得见多深、有没有
uniform float uBlurred; // 颜色已经虚化过：失焦的地方不画
layout(location = 0) out vec4 outColor;
vec3 at3(ivec2 p) { return viewAt((vec2(p) + 0.5) / uSize, texelFetch(tDepth, p, 0).r); }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 mine = texelFetch(tLine, at, 0);
  if (mine.a < 0.5) discard;
  vec3 p = at3(at);
  vec3 n = normalOf(mine.xy);
  float dist = uOrtho > 0.5 ? 1.0 : max(-p.z, 1.0);
  float foot = dist / uScale;
  // 镂空贴图的洞边线很密，早一些开始变细；正交相机里东西不随远近变小，线也不变
  float fade = uLine.w * (mine.z < 0.0 ? 0.25 : 1.0);
  float width = uLine.x * (fade > 0.0 && uOrtho < 0.5 ? min(1.0, fade / dist) : 1.0);
  float ring = max(2.0, width / ${RINGS}.0);
  float k = 0.0;
  int joined = 0; // 紧挨着的 8 个里有几个和这里连着
  for (int i = 1; i <= ${RINGS}; i++) {
    float r = ring * float(i);
    // 最外一圈按还差多少淡出，宽度连续变时不会一格一格跳
    float whole = clamp((width - r) / ring + 1.0, 0.0, 1.0);
    float side = clamp((width * 0.5 - r) / ring + 1.0, 0.0, 1.0);
    if (whole <= k) break;
    int taps = i == 1 ? 8 : 16;
    for (int j = 0; j < taps; j++) {
      float a = float(j) * 6.28318530718 / float(taps);
      ivec2 q = at + 2 * ivec2(round(vec2(cos(a), sin(a)) * r * 0.5));
      if (q.x < 0 || q.y < 0 || q.x >= int(uSize.x) || q.y >= int(uSize.y)) continue;
      vec4 other = texelFetch(tLine, q, 0);
      if (other.a < 0.5) {
        k = max(k, whole * uLineOn.x);
        continue;
      }
      vec3 d = at3(q) - p;
      vec3 m = normalOf(other.xy);
      // 两个面互相都够不着才是一前一后；接着的两个面、斜着看的平面不算
      if (min(abs(dot(n, d)), abs(dot(m, d))) > foot * r * 1.5) {
        // 树叶后面还是树叶：镂空的洞里不画，不然一团黑
        if (d.z < 0.0 && !(mine.z < 0.0 && other.z == mine.z)) k = max(k, whole * uLineOn.x);
        continue;
      }
      if (i == 1) joined++;
      if (dot(n, m) < uLine.z) k = max(k, side * uLineOn.y);
      if (other.z != mine.z) k = max(k, side * uLineOn.z);
    }
    // 只有一丝宽的碎屑（贴图边上漏出来的一列点）不画，方块的尖角至少连着 3 个
    if (i == 1 && joined < 3) discard;
  }
  if (uBlurred > 0.5) k *= 1.0 - smoothstep(0.35, 1.3, abs(cocAt(-p.z)));
  if (uLineWater.z > 0.5) k *= exp(-max(0.0, uLineWater.x - (uCamWorld * vec4(p, 1.0)).y) / uLineWater.y);
  if (k <= 0.0) discard;
  outColor = vec4(uLineColor, k * uLine.y);
}`;
