// 光柱（docs/02-engine.md 2.12.8）：空气里的灰尘接住光，太阳和聚光灯的单次散射。
//
// 半分辨率。每条视线从镜头走到它碰到的东西，中间取一些点，看阴影贴图里那一点照不照得到，照得到的加起来：
// 被方块挡住的地方不亮，光就有了形状。取样的先后按 4 × 4 个像素错开，后面正好平均 4 × 4 格，不留颗粒，同一帧画几次都一样。
// 实时画面和高质量渲染用同一步：高质量渲染不在光线里算体积，所以不增加噪点。
import { LIGHT_LIMITS, LIGHT_UNIFORMS, POINT_SHADOW_TILE } from './lighting';

/** 每条视线取几个点：太阳、每盏聚光灯 */
const SUN_STEPS = 20;
const SPOT_STEPS = 12;
/** 强度 1 时有多亮 */
const DENSITY = 0.3;
/** 一条视线最多攒多少太阳光（整条都照得到、无限远是 1）：穿过一道光柱的几乎不变，一路都亮的空旷处压到这么多，不会糊成一片。乘上这条视线有多长，近处的东西不发灰；天空按一半算 */
const OPEN_AIR = 0.1;
/** 压过以后补回来一点，窄的光柱和压之前差不多亮 */
const SUN_GAIN = 2.2;
/** 过了上限还照这么多往上加：前面有一段敞亮的空气时，后面的光柱仍分得出来 */
const REST = 0.08;

/** 需要 HEAD、VIEW。灯光的统一变量由 LightRig.values() 给 */
export const SHAFTS_FRAGMENT = (head: string, view: string): string => /* glsl */ `${head}
${view}${LIGHT_UNIFORMS}
uniform vec3 uShafts; // 强度、走多远散掉大半、有多偏向朝着光看的方向
layout(location = 0) out vec4 outColor;
// 各个方向散射多少，四面八方平均是 1
float phase(float mu) {
  float g = uShafts.z;
  return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
}
// 第 i 盏投影子的灯照不照得到。v 是从灯到那一点；六个面的朝向同 lighting.ts 的 litPointShadow
float lampSees(int i, highp vec3 v) {
  const float T = ${POINT_SHADOW_TILE}.0;
  float range = uLitPoint[i].w;
  highp vec3 a = abs(v);
  float m = max(a.x, max(a.y, a.z));
  float face;
  highp vec2 uv;
  if (a.x >= a.y && a.x >= a.z) { face = v.x > 0.0 ? 0.0 : 1.0; uv = vec2(v.x > 0.0 ? v.z : -v.z, v.y); }
  else if (a.y >= a.z) { face = v.y > 0.0 ? 2.0 : 3.0; uv = vec2(v.y > 0.0 ? v.x : -v.x, v.z); }
  else { face = v.z > 0.0 ? 4.0 : 5.0; uv = vec2(v.z > 0.0 ? -v.x : v.x, v.y); }
  float near = max(range * 0.002, 0.5);
  m = max(m, near);
  uv = uv / m * ((T - 8.0) / T) * 0.5 + 0.5;
  highp float z = (range + near) / (range - near) - 2.0 * range * near / ((range - near) * m * 0.998);
  return textureGrad(uLitPtShadow, vec3((vec2(face, float(i)) + uv) / vec2(6.0, uLitPtRows), min(z * 0.5 + 0.5, 1.0)), vec2(0.0), vec2(0.0));
}
void main() {
  outColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (uLitMode < 2) return;
  ivec2 at = min(ivec2(gl_FragCoord.xy) * 2, ivec2(uSize) - 1);
  vec2 uv = (vec2(at) + 0.5) / uSize;
  highp vec3 from = uOrtho > 0.5 ? (uCamWorld * vec4(viewAt(uv, 0.0), 1.0)).xyz : uCamWorld[3].xyz;
  highp vec3 way = (uCamWorld * vec4(viewAt(uv, texelFetch(tDepth, at, 0).r), 1.0)).xyz - from;
  float far = max(length(way), 1e-3);
  way /= far;
  float fade = uShafts.y;
  far = min(far, fade * 6.0);
  ivec2 cell = ivec2(gl_FragCoord.xy) & 3;
  int b = ((cell.x ^ cell.y) & 1) * 8 + (cell.y & 1) * 4 + ((cell.x ^ cell.y) >> 1) * 2 + (cell.y >> 1);
  float turn = (float(b) + 0.5) / 16.0;
  vec3 sum = vec3(0.0);
  if (uLitShadowIndex >= 0) {
    // 阴影贴图盖得到的那一段；平行光的投影是线性的，沿视线每一步只是加一次
    highp vec3 a = (uLitShadowMatrix * vec4(from, 1.0)).xyz;
    highp vec3 d = mat3(uLitShadowMatrix) * way;
    vec2 inv = 1.0 / mix(vec2(1e-9), d.xy, step(vec2(1e-9), abs(d.xy)));
    vec2 p = -a.xy * inv;
    vec2 q = (1.0 - a.xy) * inv;
    vec2 lo = min(p, q);
    vec2 hi = max(p, q);
    float s0 = max(0.0, max(lo.x, lo.y));
    float s1 = min(far, min(hi.x, hi.y));
    if (s1 > s0) {
      // 近处散射得多，取点也密
      float u0 = exp(-s0 / fade);
      float u1 = exp(-s1 / fade);
      float most = ${OPEN_AIR} * max(min(0.5, 1.0 - exp(-far / fade)), 1e-4);
      float lit = 0.0;
      for (int i = 0; i < ${SUN_STEPS}; i++) {
        float s = -fade * log(mix(u0, u1, (float(i) + turn) / ${SUN_STEPS}.0));
        highp vec3 c = a + d * s;
        vec2 e = min(c.xy, 1.0 - c.xy);
        lit += clamp(min(e.x, e.y) / 0.05, 0.0, 1.0) * textureLod(uLitShadow, vec3(c.xy, min(c.z, 1.0)), 0.0);
      }
      lit *= (u0 - u1) / ${SUN_STEPS}.0;
      sum += uLitDirColor[uLitShadowIndex] * phase(dot(uLitDir[uLitShadowIndex], way)) * (${SUN_GAIN} * most * (1.0 - exp(-lit / most)) + ${REST} * lit);
    }
  }
  for (int i = 0; i < ${LIGHT_LIMITS.point}; i++) {
    if (i >= uLitPointCount) break;
    highp vec4 cone = uLitPointCone[i];
    if (cone.w < -1.5) continue;
    // 视线在光锥和照射范围里的那一段
    highp vec3 c = from - uLitPoint[i].xyz;
    float range = uLitPoint[i].w;
    highp float cd = dot(c, way);
    highp float cc = dot(c, c);
    highp float root = cd * cd - cc + range * range;
    if (root <= 0.0) continue;
    root = sqrt(root);
    highp float s0 = max(0.0, -cd - root);
    highp float s1 = min(far, -cd + root);
    float k = cone.w * cone.w;
    highp float ca = dot(c, cone.xyz);
    highp float da = dot(way, cone.xyz);
    highp float a2 = da * da - k;
    highp float a1 = ca * da - k * cd;
    highp float a0 = ca * ca - k * cc;
    if (abs(a2) < 1e-6) a2 = a2 < 0.0 ? -1e-6 : 1e-6;
    root = a1 * a1 - a2 * a0;
    if (root <= 0.0) continue;
    root = sqrt(root);
    highp float r0 = min((-a1 - root) / a2, (-a1 + root) / a2);
    highp float r1 = max((-a1 - root) / a2, (-a1 + root) / a2);
    if (a2 < 0.0) {
      if (ca + da * (r0 + r1) * 0.5 <= 0.0) continue;
      s0 = max(s0, r0);
      s1 = min(s1, r1);
    } else if (da > 0.0) s0 = max(s0, r1);
    else s1 = min(s1, r0);
    if (s1 <= s0) continue;
    float lit = 0.0;
    for (int j = 0; j < ${SPOT_STEPS}; j++) {
      float s = mix(s0, s1, (float(j) + turn) / ${SPOT_STEPS}.0);
      highp vec3 v = c + way * s;
      highp float dist = max(length(v), 1e-3);
      float x = dist / range;
      float fall = max(1.0 - x * x, 0.0);
      float l = fall * fall * smoothstep(cone.w, uLitPointInner[i], dot(cone.xyz, v / dist)) * phase(-dot(v / dist, way)) * exp(-s / fade);
      if (i < uLitPtShadows && l > 0.0) l *= mix(1.0, lampSees(i, v), uLitPtStrength[i]);
      lit += l;
    }
    sum += uLitPointColor[i] * lit * (s1 - s0) / (${SPOT_STEPS}.0 * fade);
  }
  outColor = vec4(sum * uShafts.x * ${DENSITY}, 1.0);
}`;

/** 4 × 4 平均，正好把错开的取样都算进去；只算深度差不多的 */
export const SHAFTS_BLUR_FRAGMENT = (head: string, view: string): string => /* glsl */ `${head}
${view}
uniform sampler2D tShafts;
layout(location = 0) out vec4 outColor;
float distAt(ivec2 q) {
  ivec2 p = min(q * 2, ivec2(uSize) - 1);
  return -viewAt((vec2(p) + 0.5) / uSize, texelFetch(tDepth, p, 0).r).z;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 top = textureSize(tShafts, 0) - 1;
  float mine = distAt(at);
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int y = -2; y < 2; y++)
    for (int x = -2; x < 2; x++) {
      ivec2 q = clamp(at + ivec2(x, y), ivec2(0), top);
      float w = max(0.0, 1.0 - abs(distAt(q) - mine) / (mine * 0.15 + 4.0));
      sum += texelFetch(tShafts, q, 0).rgb * w;
      total += w;
    }
  outColor = vec4(total > 0.0 ? sum / total : texelFetch(tShafts, at, 0).rgb, 1.0);
}`;

/** 在天空和雾那一步里用：按深度放大到原来的大小。返回预乘的颜色和盖住后面多少，再强也看得见后面的东西。需要 VIEW */
export const SHAFTS_AT = /* glsl */ `
uniform sampler2D tShafts;
vec4 shaftsAt(ivec2 at, float dist) {
  ivec2 top = textureSize(tShafts, 0) - 1;
  ivec2 base = (at - 1) >> 1;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 q = clamp(base + ivec2(i & 1, i >> 1), ivec2(0), top);
    vec2 d = 1.0 - min(vec2(1.0), abs(vec2(at) - vec2(q * 2)) / 2.0);
    ivec2 p = min(q * 2, ivec2(uSize) - 1);
    float there = -viewAt((vec2(p) + 0.5) / uSize, texelFetch(tDepth, p, 0).r).z;
    float w = (d.x * d.y + 0.02) * (max(0.0, 1.0 - abs(there - dist) / (dist * 0.05 + 4.0)) + 1e-3);
    sum += texelFetch(tShafts, q, 0).rgb * w;
    total += w;
  }
  sum /= total;
  float peak = max(sum.r, max(sum.g, sum.b));
  float a = 1.0 - exp(-peak);
  return vec4(sum * (a / max(peak, 1e-6)), a);
}
`;
