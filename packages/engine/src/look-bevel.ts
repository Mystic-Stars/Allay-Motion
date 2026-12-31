// 倒角亮边（docs/02-engine.md 2.12.7）：把方块的棱当成削掉了窄窄一条，算那条斜面接到的光。
//
// 和描边共用一遍面法线（lighting.ts 的 uLitMode 5）。每个像素往四周找第一条棱：
// - 旁边看得见另一个面时，两个平面的交线就是棱，离它多远直接算出来，不靠数像素；
// - 旁边是空的或更远的东西时，这个面在那里断了，断口就是棱。
// 比倒角还窄的缝不算棱（两腿和上身之间、皮肤外层下面），不然缝两侧各亮一道。
//
// 只算凸的棱。相邻的方块同一个面是同一个平面，接缝处没有交线也没有断口，不会亮。
//
// 实时画面和高质量渲染用的是同一步，画在世界上面、描边和文字下面。取样的位置一律偏移偶数个像素，原因同 look-surface.ts。
import { FIGURES, LINE_NORMAL } from './look-lines';
import { LIGHT_AT } from './lighting';

/** 往几个方向找，每个方向最多取几个点；宽度最多按多少像素找 */
const WAYS = 8;
const STEPS = 5;
const REACH = 40;
/** 两个面夹角小于约 25° 的不算棱 */
const FLAT = 0.9;
/** 人物和生物离镜头近时，倒角在画面上最多几个像素宽（按短边 1080 算） */
const FIGURE_PIXELS = 2.2;

/** 需要 HEAD、VIEW、COC。灯光的统一变量由 LightRig.values() 给 */
export const BEVEL_FRAGMENT = (head: string, view: string, coc: string): string => /* glsl */ `${head}
${view}${coc}${LINE_NORMAL}
uniform sampler2D tColor;
uniform vec2 uBevel; // 宽度（设计单位）、强度
uniform float uScale; // 离镜头 1 远处一个设计单位几个像素
uniform vec3 uLineWater; // 高质量渲染的水面：高度、看得见多深、有没有
uniform float uBlurred; // 颜色已经虚化过：失焦的地方不画
layout(location = 0) out vec4 outColor;
${LIGHT_AT}
vec3 at3(ivec2 p) { return viewAt((vec2(p) + 0.5) / uSize, texelFetch(tDepth, p, 0).r); }
// 我这个面所在的平面在屏幕上这一点的深度。深度贴图里平面是线性的，算两点就知道每走一个像素变多少
float planeDepth(vec2 uv, vec3 n, float c) {
  vec3 v = viewAt(uv, 0.5);
  if (uOrtho > 0.5) return ((c - dot(n.xy, v.xy)) / n.z - uInvProj[3][2]) / uInvProj[2][2] * 0.5 + 0.5;
  return (-dot(n, v) / (c * v.z) - uInvProj[3][3]) / uInvProj[2][3] * 0.5 + 0.5;
}
// 沿 way 再走不到一个倒角宽，又回到差不多同一个面上：中间只是一条缝
bool slit(ivec2 at, vec2 way, float r, vec3 p, vec3 n, float foot) {
  for (int i = 1; i <= 3; i++) {
    ivec2 q = at + 2 * ivec2(round(way * (r + max(uBevel.x / foot * float(i) / 3.0, 2.0 * float(i))) * 0.5));
    if (q.x < 0 || q.y < 0 || q.x >= int(uSize.x) || q.y >= int(uSize.y)) return false;
    vec4 other = texelFetch(tLine, q, 0);
    if (other.a > 0.5 && dot(n, normalOf(other.xy)) > ${FLAT} && abs(dot(n, at3(q) - p)) < uBevel.x * 0.5) return true;
  }
  return false;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 mine = texelFetch(tLine, at, 0);
  if (mine.a < 0.5) discard;
  vec3 p = at3(at);
  vec3 n = normalOf(mine.xy);
  bool ortho = uOrtho > 0.5;
  float foot = (ortho ? 1.0 : max(-p.z, 1.0)) / uScale;
  // 远处不到一个像素宽时画一个像素、按比例变淡，镜头动起来不闪
  // 人物的细节只有皮肤的一个像素大，离得近时宽度封顶，跟着变淡
  float want = abs(mine.z) >= ${FIGURES}.0 ? min(uBevel.x, foot * min(uSize.x, uSize.y) * ${(FIGURE_PIXELS / 1080).toFixed(9)}) : uBevel.x;
  float thin = want / uBevel.x;
  float width = max(want, foot);
  float gain = want / width;
  if (gain < 0.03) discard;
  float facing = max(abs(dot(n, ortho ? vec3(0.0, 0.0, 1.0) : normalize(-p))), 0.08);
  float soft = 0.5 * foot / facing;
  float reach = min(width / foot + 2.0, ${REACH}.0);
  float step_ = max(2.0, reach / ${STEPS}.0);
  float bias = foot * 0.2 + abs(p.z) * 1e-5;
  float mineAt = texelFetch(tDepth, at, 0).r;
  vec2 uv = (vec2(at) + 0.5) / uSize;
  float c0 = dot(n, p);
  float here0 = planeDepth(uv, n, c0);
  vec2 slope = vec2(planeDepth(uv + vec2(4.0 / uSize.x, 0.0), n, c0), planeDepth(uv + vec2(0.0, 4.0 / uSize.y), n, c0)) * 0.25 - here0 * 0.25;
  float flat_ = 2.0 * bias / facing * (ortho ? abs(0.5 / uInvProj[2][2]) : abs(0.5 / (uInvProj[2][3] * p.z * p.z))) + 2e-7;
  // 画面上绝大多数像素离棱很远：先看两圈，全在同一个面上就不用细找
  bool near = false;
  for (int j = 0; j < ${WAYS * 2} && !near; j++) {
    float a = float(j) * ${(2 * Math.PI / WAYS).toFixed(9)};
    ivec2 q = clamp(at + 2 * ivec2(round(vec2(cos(a), sin(a)) * (j < ${WAYS} ? reach : reach * 0.5) * 0.5)), ivec2(0), ivec2(uSize) - 1);
    near = abs(texelFetch(tDepth, q, 0).r - mineAt - dot(slope, vec2(q - at))) >= flat_;
  }
  if (!near) discard;
  float cover = 0.0;
  vec3 out3 = vec3(0.0);
  for (int j = 0; j < ${WAYS}; j++) {
    float a = float(j) * ${(2 * Math.PI / WAYS).toFixed(9)};
    vec2 way = vec2(cos(a), sin(a));
    float last = 0.0;
    for (int i = 1; i <= ${STEPS}; i++) {
      float r = step_ * float(i);
      if (last >= reach) break;
      ivec2 q = at + 2 * ivec2(round(way * r * 0.5));
      if (q.x < 0 || q.y < 0 || q.x >= int(uSize.x) || q.y >= int(uSize.y)) break;
      float deep = texelFetch(tDepth, q, 0).r;
      if (abs(deep - mineAt - dot(slope, vec2(q - at))) < flat_) {
        last = r;
        continue;
      }
      vec4 other = texelFetch(tLine, q, 0);
      bool empty = other.a < 0.5;
      vec3 v = empty ? viewAt((vec2(q) + 0.5) / uSize, 0.5) : viewAt((vec2(q) + 0.5) / uSize, deep);
      if (!empty) {
        vec3 d = v - p;
        vec3 m = normalOf(other.xy);
        float nm = dot(n, m);
        float off = dot(n, d);
        if (nm > ${FLAT} && abs(off) < bias) {
          last = r;
          continue;
        }
        if (nm < ${FLAT}) {
          // 到两个平面的交线有多远：我这一侧、它那一侧。都是正的才是凸的，墙脚那种凹的两个都是负的
          float s = sqrt(max(1.0 - nm * nm, 1e-4));
          float here = dot(m, d) / s;
          float there = -off / s;
          if (here > -bias && there > bias && here + there > bias * 2.0 && there < width * 2.0 + foot * 8.0) {
            // 后一半：我就在缝里，两边是同一个面
            if (slit(at, way, r, p, n, foot) || slit(at, -way, 0.0, v, m, foot)) break;
            float k = 1.0 - smoothstep(width - soft, width + soft, max(here, 0.0));
            cover = max(cover, k);
            out3 += m * k;
            break;
          }
        }
      }
      // 这条视线穿过我这个面所在的平面时，碰到的东西在平面后面：面在这之前就断了。在前面的是挡在我前面的东西
      vec3 h;
      if (ortho) {
        if (abs(n.z) < 1e-3) break;
        h = vec3(v.xy, p.z - dot(n.xy, v.xy - p.xy) / n.z);
        if (!empty && h.z < v.z + bias * 2.0) break;
      } else {
        float t = dot(n, p) / min(dot(n, v), -1e-6);
        if (dot(n, v) >= 0.0 || (!empty && (1.0 - t) * length(v) < bias * 2.0)) break;
        h = v * t;
      }
      // 镂空贴图（树叶、草）的洞不是棱
      if (mine.z < 0.0 || slit(at, way, r, p, n, foot)) break;
      vec3 d = h - p;
      float far = length(d);
      float k = 1.0 - smoothstep(width - soft, width + soft, far * 0.5 * (last + r) / r);
      cover = max(cover, k);
      out3 += d / max(far, 1e-5) * k;
      break;
    }
  }
  cover *= gain;
  if (uBlurred > 0.5) cover *= 1.0 - smoothstep(0.35, 1.3, abs(cocAt(-p.z)));
  highp vec3 world = (uCamWorld * vec4(p, 1.0)).xyz;
  if (uLineWater.z > 0.5) cover *= exp(-max(0.0, uLineWater.x - world.y) / uLineWater.y);
  if (cover < 0.004 || dot(out3, out3) < 1e-6) discard;
  mat3 turn = mat3(uCamWorld);
  vec3 face = turn * n;
  vec3 slant = normalize(face + turn * normalize(out3));
  vLitPos = world;
  vec3 flat3 = litAt(face);
  // 往外挪一点再看影子：背光的那一面总在自己的影子里
  vLitPos = world + slant * width * 1.5;
  vec3 light = litAt(slant);
  // 贴图原来的颜色从画好的颜色里除出来；几乎没有光的地方除不出来，用一个中等深浅的
  vec3 c = texelFetch(tColor, at, 0).rgb;
  float peak = max(c.r, max(c.g, c.b));
  float lit = max(flat3.r, max(flat3.g, flat3.b));
  vec3 own = mix(c / max(peak, 0.004) * 0.4, min(c / max(flat3, vec3(0.02)), vec3(1.0)), smoothstep(0.02, 0.1, lit));
  outColor = vec4((max(light - flat3, vec3(0.0)) + light * 0.6 * thin) * (own + 0.12) * cover * uBevel.y, 0.0);
}`;
