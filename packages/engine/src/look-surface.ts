// 三维场景画面处理里跟表面有关的两步（docs/02-engine.md 2.12.4）：环境光遮蔽、边缘亮边。都只看深度贴图，
// 在天空和雾之前乘进、加进画面。方块和角色全是平面拼的，没有法线缓冲，这里用深度的差求面法线。
//
// 取样的位置一律偏移偶数个像素：半透明的东西按 2 × 2 个像素分段取舍（lighting.ts 的 fadePasses），
// 偶数偏移看到的总是同一段，两层不会混在一起。

/** 遮蔽每个像素取的点数：大半径（墙角、脚下）、五分之一半径（盔甲边缘、贴身的缝） */
const AO_WIDE = 12;
const AO_TIGHT = 8;

/** 相机空间的面法线：左右、上下各挑离得近的那一侧求差，跨过边缘时不会歪。需要 tDepth、uSize、viewAt() */
export const NORMAL_AT = /* glsl */ `
vec3 viewTexel(ivec2 p) {
  p = clamp(p, ivec2(0), ivec2(uSize) - 1);
  return viewAt((vec2(p) + 0.5) / uSize, texelFetch(tDepth, p, 0).r);
}
vec3 normalAt(ivec2 p, vec3 c) {
  vec3 l = c - viewTexel(p - ivec2(2, 0));
  vec3 r = viewTexel(p + ivec2(2, 0)) - c;
  vec3 d = c - viewTexel(p - ivec2(0, 2));
  vec3 u = viewTexel(p + ivec2(0, 2)) - c;
  vec3 n = cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u);
  float len = length(n);
  return len > 0.0 ? n / len : vec3(0.0, 0.0, 1.0);
}
`;

/** 环境光遮蔽（半分辨率）。uReach：半径（设计单位）、离镜头 1 远处一个设计单位几个像素、是不是正交相机 */
export const AO_FRAGMENT = (head: string, view: string): string => /* glsl */ `${head}
${view}${NORMAL_AT}
uniform vec3 uReach;
layout(location = 0) out vec4 outColor;
void main() {
  ivec2 at = min(ivec2(gl_FragCoord.xy) * 2, ivec2(uSize) - 1);
  float depth = texelFetch(tDepth, at, 0).r;
  outColor = vec4(1.0);
  if (depth >= 1.0) return;
  vec3 p = viewAt((vec2(at) + 0.5) / uSize, depth);
  float dist = max(-p.z, 1.0);
  float px = uReach.x * uReach.y / (uReach.z > 0.5 ? 1.0 : dist);
  // 很近的东西半径太大时缩短，取点仍然密
  float limit = uSize.y * 0.22;
  float reach = uReach.x * min(1.0, limit / px);
  px = min(px, limit);
  if (px < 3.0) return;
  vec3 n = normalAt(at, p);
  // 4 × 4 个像素各转一个角度，后面正好平均 4 × 4 格
  ivec2 cell = ivec2(gl_FragCoord.xy) & 3;
  float turn = float((cell.x * 5 + cell.y * 7 + (cell.x ^ cell.y) * 3) & 15) / 16.0;
  vec2 sum = vec2(0.0);
  for (int i = 0; i < ${AO_WIDE + AO_TIGHT}; i++) {
    bool tight = i >= ${AO_WIDE};
    float r = tight ? 0.2 : 1.0;
    float k = tight ? (float(i - ${AO_WIDE}) + 0.25 + 0.5 * turn) / ${AO_TIGHT}.0 : (float(i) + 0.25 + 0.5 * turn) / ${AO_WIDE}.0;
    float a = (float(i) * 2.39996323) + turn * 6.2831853;
    vec2 o = vec2(cos(a), sin(a)) * k * r * px;
    ivec2 q = at + 2 * ivec2(round(o * 0.5));
    if (q == at || q.x < 0 || q.y < 0 || q.x >= int(uSize.x) || q.y >= int(uSize.y)) continue;
    vec3 v = viewTexel(q) - p;
    float vv = dot(v, v);
    float fall = max(0.0, 1.0 - vv / (reach * reach * r * r));
    float hide = max(0.0, dot(v, n) / sqrt(max(vv, 1e-8)) - 0.06) * fall;
    sum += tight ? vec2(0.0, hide) : vec2(hide, 0.0);
  }
  sum = min(sum * vec2(4.2 / ${AO_WIDE}.0, 3.6 / ${AO_TIGHT}.0), vec2(0.9));
  float open = (1.0 - sum.x) * (1.0 - sum.y);
  outColor = vec4(mix(1.0, open, smoothstep(3.0, 8.0, px)));
}`;

/** 4 × 4 平均，只算深度差不多的 */
export const AO_BLUR_FRAGMENT = (head: string, view: string): string => /* glsl */ `${head}
${view}
uniform sampler2D tAo;
uniform vec3 uReach;
layout(location = 0) out vec4 outColor;
float distAt(ivec2 q) {
  ivec2 p = min(q * 2, ivec2(uSize) - 1);
  return -viewAt((vec2(p) + 0.5) / uSize, texelFetch(tDepth, p, 0).r).z;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 top = textureSize(tAo, 0) - 1;
  float mine = distAt(at);
  float soft = uReach.x * 0.25 + mine * 0.01;
  float sum = 0.0;
  float total = 0.0;
  for (int y = -2; y < 2; y++)
    for (int x = -2; x < 2; x++) {
      ivec2 q = clamp(at + ivec2(x, y), ivec2(0), top);
      float w = max(0.0, 1.0 - abs(distAt(q) - mine) / soft);
      sum += texelFetch(tAo, q, 0).r * w;
      total += w;
    }
  outColor = vec4(total > 0.0 ? sum / total : texelFetch(tAo, at, 0).r);
}`;

/** 在天空和雾那一步里用：按深度把半分辨率的遮蔽放大，乘进画面；再加上边缘亮边。需要 normalAt() */
export const SURFACE = (ao: boolean, edge: boolean): string => /* glsl */ `
${ao || edge ? NORMAL_AT : ''}
${ao ? `
uniform sampler2D tAo;
uniform float uAo;
float openAt(ivec2 at, float dist) {
  ivec2 top = textureSize(tAo, 0) - 1;
  ivec2 base = (at - 1) >> 1;
  float sum = 0.0;
  float total = 1e-4;
  for (int i = 0; i < 4; i++) {
    ivec2 q = clamp(base + ivec2(i & 1, i >> 1), ivec2(0), top);
    vec2 d = 1.0 - min(vec2(1.0), abs(vec2(at) - vec2(q * 2)) / 2.0);
    float w = (d.x * d.y + 0.02) * max(0.0, 1.0 - abs(-viewTexel(q * 2).z - dist) / (dist * 0.02 + 4.0));
    sum += texelFetch(tAo, q, 0).r * w;
    total += w;
  }
  // 周围没有同样远的（半透明的另一层）：当作没有遮蔽
  return mix(1.0, sum / total, min(1.0, total * 50.0));
}
vec3 occlude(vec3 c, ivec2 at, vec3 p) {
  float open = pow(openAt(at, -p.z), uAo);
  // 遮住的是环境光：已经被太阳照亮的、自己发光的地方压得轻一些
  float lit = smoothstep(0.35, 1.4, max(c.r, max(c.g, c.b)));
  return c * mix(open, 1.0, lit * 0.6);
}` : ''}
${edge ? `
uniform vec4 uEdge; // 强度、宽度（设计单位）、离镜头 1 远处一个设计单位几个像素、是不是正交相机
uniform vec3 uEdgeLight; // 太阳光的颜色 × 强度
uniform vec3 uEdgeSun; // 太阳的方向（相机空间）
uniform highp sampler2DShadow tShadow;
uniform mat4 uShadowMatrix;
uniform float uShadowed;
uniform float uShadowTexel;
// 把棱角当作磨圆了一点：四周往后退的那几边让法线朝外倒，倒过去以后照得到太阳就亮
vec3 edgeLight(vec3 c, ivec2 at, vec3 p) {
  float dist = max(-p.z, 1.0);
  float px = uEdge.y * uEdge.z / (uEdge.w > 0.5 ? 1.0 : dist);
  float near = smoothstep(0.7, 2.0, px);
  if (near <= 0.0) return vec3(0.0);
  px = clamp(px, 3.0, 14.0);
  float width = px / uEdge.z * (uEdge.w > 0.5 ? 1.0 : dist);
  vec3 n = normalAt(at, p);
  vec3 tilt = vec3(0.0);
  // 内外两圈：离棱越近，往后退的点越多，亮边由外往里淡下去
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 0.78539816;
    float r = i < 8 ? 1.0 : 0.45;
    vec2 d = vec2(cos(a), sin(a));
    ivec2 q = at + 2 * ivec2(round(d * px * r * 0.5));
    if (q.x < 0 || q.y < 0 || q.x >= int(uSize.x) || q.y >= int(uSize.y)) continue;
    float fall = clamp(-dot(n, viewTexel(q) - p) / (width * r) - 0.15, 0.0, 1.0);
    if (fall <= 0.0) continue;
    vec3 e = vec3(d, 0.0) - n * dot(n, vec3(d, 0.0));
    tilt += normalize(e + vec3(0.0, 0.0, 1e-5)) * fall * 0.5;
  }
  float amount = smoothstep(0.1, 1.9, length(tilt));
  if (amount <= 0.02) return vec3(0.0);
  vec3 out3 = normalize(tilt);
  vec3 round3 = normalize(n + tilt * 0.6);
  vec3 v = uEdge.w > 0.5 ? vec3(0.0, 0.0, 1.0) : normalize(-p);
  vec3 h = uEdgeSun + v;
  float hl = length(h);
  // 太阳正对着镜头时四周一样亮，偏一点就朝太阳那边亮
  float facing = mix(1.0, pow(max(dot(round3, h / max(hl, 1e-4)), 0.0), 3.0), smoothstep(0.05, 0.6, hl));
  float graze = 0.12 + 0.88 * pow(1.0 - max(dot(v, uEdgeSun), 0.0), 2.0) * step(0.0, 1.0 - dot(v, uEdgeSun));
  float diffuse = max(0.0, max(dot(round3, uEdgeSun), 0.0) - max(dot(n, uEdgeSun), 0.0));
  float k = (diffuse * 0.8 + facing * graze * amount) * amount;
  if (k <= 0.003) return vec3(0.0);
  if (uShadowed > 0.5) {
    // 往外挪出这条棱再看有没有被别的东西挡住太阳，不然背光面总在自己的影子里
    vec3 w = (uCamWorld * vec4(p + out3 * (width * 1.5 + uShadowTexel * 2.5) + uEdgeSun * uShadowTexel * 2.0, 1.0)).xyz;
    vec3 s = (uShadowMatrix * vec4(w, 1.0)).xyz;
    if (min(min(s.x, s.y), min(1.0 - s.x, 1.0 - s.y)) > 0.0 && s.z < 1.0) k *= texture(tShadow, s);
  }
  float peak = max(c.r, max(c.g, c.b));
  vec3 tint = c / max(peak, 0.02);
  return uEdgeLight * (tint * 0.32 + 0.2) * k * near * uEdge.x;
}` : ''}
`;
