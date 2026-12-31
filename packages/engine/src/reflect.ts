// 三维场景的反光地面和水面（docs/02-engine.md 2.12.5）：从镜面里看过去再画一遍场景，合到地面或水面上。
// 波纹是一组周期相同的正弦波，只由位置和时间决定；高质量渲染把同一组波烤成法线贴图（path-trace/scene.ts），两边形状一样。
import { Matrix4, OrthographicCamera, PerspectiveCamera, Vector3, Vector4, type Camera } from 'three';
import type { LightState } from './lighting';
import type { LookState } from './look';

/** 没给时按哪一种取：地面不起波纹、略糊；水面是清楚的 */
export const REFLECT_DEFAULTS = Object.freeze({
  ground: Object.freeze({ roughness: 0.15, ripple: 0 }),
  water: Object.freeze({ roughness: 0, ripple: 0.3 }),
});
/** 反光地面：强度 1 时倒影占多少 */
export const GROUND_MIRROR = 0.5;
/** 和 height 差这么多以内的顶面算地面 */
export const GROUND_BAND = 1;
/** 水深到清澈程度的几倍就看不见底 */
export const WATER_FLOOR = 3;
/** 正对着看时水面反射多少 */
export const WATER_F0 = 0.03;
/** 波纹多长重复一次：rippleSize 的倍数 */
const TILE = 6;
/** 每一列波：一个周期里 x、z 方向各几个整波、斜率占多少、相位 */
const WAVES: readonly (readonly [number, number, number, number])[] = [
  [2, 1, 0.24, 0.3], [-1, 3, 0.22, 1.9], [4, -2, 0.18, 4.1], [3, 4, 0.16, 2.6], [-5, 2, 0.14, 5.4], [1, 7, 0.11, 0.9], [7, 5, 0.09, 3.3], [-8, 6, 0.07, 1.2],
];
/** 大小 1 的波纹时，最长那列波一秒走多少弧度（rippleSize 200、速度 1） */
const PACE = 0.9;

export const rippleTile = (s: LookState): number => s.reflectRippleSize * TILE;
/** 短的波走得慢：频率按波数的平方根 */
const spin = (kx: number, kz: number, s: LookState): number => PACE * s.reflectSpeed * Math.sqrt(Math.hypot(kx, kz) * (200 / s.reflectRippleSize)) * s.time;

/** 水面在 (x, z) 的斜率 dh/dx、dh/dz；着色器里是同一条式子 */
export function rippleSlope(s: LookState, x: number, z: number): [number, number] {
  const k = (2 * Math.PI) / rippleTile(s);
  let sx = 0;
  let sz = 0;
  for (const [kx, kz, weight, phase] of WAVES) {
    const c = (Math.cos(k * (kx * x + kz * z) - spin(kx, kz, s) + phase) * weight * s.reflectRipple) / Math.hypot(kx, kz);
    sx += c * kx;
    sz += c * kz;
  }
  return [sx, sz];
}
/** 着色器用的相位：转整圈去掉，时间长了精度不掉 */
export function ripplePhases(s: LookState): Float32Array {
  return Float32Array.from(WAVES, ([kx, kz, , phase]) => (phase - spin(kx, kz, s)) % (2 * Math.PI));
}

/** 镜面另一侧的镜头。镜像会把画面左右反过来，横着再翻一次，三角形的正反面就不变 */
export class MirrorView {
  readonly camera: Camera[] = [new PerspectiveCamera(), new OrthographicCamera()];
  /** 世界坐标 → 倒影贴图的裁剪空间，和反过来 */
  readonly toMap = new Matrix4();
  readonly fromMap = new Matrix4();
  private readonly flip = new Matrix4().makeScale(-1, 1, 1);
  private readonly mirror = new Matrix4();
  private readonly plane = new Vector4();
  private readonly q = new Vector4();
  private readonly eye = new Vector3();

  /** 镜头在镜面底下时没有倒影，返回 null */
  aim(from: Camera, height: number): Camera | null {
    from.updateMatrixWorld();
    this.eye.setFromMatrixPosition(from.matrixWorld);
    if (this.eye.y <= height + 0.01) return null;
    const cam = this.camera[from instanceof OrthographicCamera ? 1 : 0]!;
    cam.matrixAutoUpdate = false;
    cam.matrixWorldAutoUpdate = false;
    cam.layers.mask = from.layers.mask;
    // 影子那几遍也换镜头；onBeforeRender 里靠它认出这一遍画的是倒影
    cam.userData.mirrorOf = from;
    this.mirror.set(1, 0, 0, 0, 0, -1, 0, 2 * height, 0, 0, 1, 0, 0, 0, 0, 1);
    cam.matrixWorld.copy(this.mirror).multiply(from.matrixWorld).multiply(this.flip);
    cam.matrix.copy(cam.matrixWorld);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    const p = cam.projectionMatrix.copy(this.flip).multiply(from.projectionMatrix).multiply(this.flip);
    // 近平面换成镜面，底下的东西不进倒影（Lengyel 的斜裁剪面）
    const c = this.plane.set(0, 1, 0, -(height + GROUND_BAND / 2)).applyMatrix4(cam.projectionMatrixInverse.copy(cam.matrixWorld).transpose());
    const q = this.q.set(Math.sign(c.x), Math.sign(c.y), 1, 1).applyMatrix4(cam.projectionMatrixInverse.copy(p).invert());
    c.multiplyScalar(2 / c.dot(q));
    const e = p.elements;
    e[2] = c.x - e[3]!;
    e[6] = c.y - e[7]!;
    e[10] = c.z - e[11]!;
    e[14] = c.w - e[15]!;
    cam.projectionMatrixInverse.copy(p).invert();
    this.toMap.multiplyMatrices(p, cam.matrixWorldInverse);
    this.fromMap.copy(this.toMap).invert();
    return cam;
  }
}

/** 水的颜色照亮成多亮：朝上的面受的光（不看影子） */
export function waterLight(light: LightState | null, out: Vector3): Vector3 {
  if (!light?.on) return out.set(1, 1, 1);
  out.copy(light.ambient);
  for (let i = 0; i < light.dirCount; i++) out.addScaledVector(light.dirColor[i]!, Math.max(0, light.dir[i]!.y));
  return out;
}

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));

/**
 * 接在天空那一段（look.ts 的 SKY）后面。added：画面是路径追踪的，里面已经有世界的倒影，只补上没有追踪的东西（特效、文字、图片）：
 * 倒影取两遍，tMirror 里什么都有，tBare 里只有世界，把两者的差加上去
 */
export const REFLECT_MAIN = (added: boolean, layered = false) => /* glsl */ `
uniform sampler2D tMirror;
uniform sampler2D tMirrorDepth;
${added ? 'uniform sampler2D tBare;\nuniform sampler2D tBareDepth;\n' : ''}uniform mat4 uToMap;
uniform mat4 uFromMap;
uniform mat4 uViewProj;
uniform vec4 uMirror; // 高度、多少、粗糙、是不是水
uniform vec4 uRipple; // 强度、周期、清澈的深度、一个像素在单位距离上多宽
uniform float uPhase[${WAVES.length}];
uniform vec3 uWater;
uniform vec3 uAround; // 没有天空时四周的光
uniform float uHasSky;
uniform vec3 uSunLight;
vec2 slope(vec2 p) {
  float k = 6.28318530718 / uRipple.y;
  vec2 s = vec2(0.0);
${WAVES.map(([x, z, w], i) => `  s += vec2(${f(x)}, ${f(z)}) * ${f(w / Math.hypot(x, z))} * cos(k * dot(vec2(${f(x)}, ${f(z)}), p) + uPhase[${i}]);`).join('\n')}
  return s * uRipple.x;
}
// 从 p 朝 r 看出去的场景（预乘），d 是那边的东西大约多远
vec4 mirrored(sampler2D map, vec3 p, vec3 r, float d) {
  vec4 q = uToMap * vec4(p + r * d, 1.0);
  if (q.w <= 0.0) return vec4(0.0);
  return textureLod(map, clamp(q.xy / q.w * 0.5 + 0.5, 0.001, 0.999), 0.0);
}
float reach(sampler2D deep, vec3 p, vec3 r) {
  vec4 q = uToMap * vec4(p, 1.0);
  vec2 uv = clamp(q.xy / q.w * 0.5 + 0.5, 0.001, 0.999);
  float depth = textureLod(deep, uv, 0.0).r;
  if (depth >= 1.0) return 1e5;
  vec4 w = uFromMap * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
  return max(1.0, distance(w.xyz / w.w, p));
}
// 站在 p 朝 dir 看，镜子里是什么颜色
vec3 glance(sampler2D map, sampler2D deep, ivec2 at, vec3 eye, vec3 p, vec3 dir, vec3 n, float dist) {
  float d = reach(deep, p, reflect(dir, vec3(0.0, 1.0, 0.0)));
  vec3 r = reflect(dir, n);
  r = normalize(vec3(r.x, max(r.y, 0.004), r.z));
  vec4 m = vec4(0.0);
  float rough = uMirror.z * uMirror.z;
  if (rough > 1e-4) {
    float spin0 = rnd(at, 5);
    for (int i = 0; i < 20; i++) {
      float u = (float(i) + rnd(at, 6)) / 20.0;
      float a = (float(i) * 0.61803399 + spin0) * 6.28318530718;
      vec3 h = normalize(n + vec3(cos(a), 0.0, sin(a)) * rough * sqrt(u / max(1.0 - u, 0.05)));
      vec3 q = reflect(dir, h);
      m += mirrored(map, p, normalize(vec3(q.x, max(q.y, 0.004), q.z)), d);
    }
    m /= 20.0;
  } else m = mirrored(map, p, r, d);
  float mu = dot(r, uSunDir);
  vec3 sky = uAround;
  if (uHasSky > 0.5) {
    vec4 cl = clouds(r, mu);
    sky = gradient(r, mu) + halo(mu);
    sky = mix(sky, cl.rgb + halo(mu) * 0.7, cl.a);
    if (uFog > 0.0) sky = mix(sky, fogTone(r, mu${layered ? ', 1e9' : ''}), uFog * ${layered ? 'uFogStops[2].a * ' : ''}exp(-r.y * 9.0));
  }
  if (uFog > 0.0) {
    // 倒影里的东西比水面远：多走的那一段也有雾
    float first = fogAt(dist, eye.y, p.y);
    float more = 1.0 - (1.0 - fogAt(dist + d, eye.y, p.y + r.y * d)) / max(1.0 - first, 0.01);
    m.rgb = mix(m.rgb, fogTone(r, mu${layered ? ', dist + d' : ''}) * m.a, clamp(more, 0.0, 1.0));
  }
  vec3 mirror = m.rgb + sky * (1.0 - m.a);
  // 太阳在水面上的闪光
  if (uMirror.w > 0.5 && uSun.w > 0.5) mirror += uSunLight * 60.0 * smoothstep(0.99955, 0.9999, mu) * (1.0 - m.a);
  return mirror;
}
${added ? `// c 里已经有 bare 那份倒影，换成 full 的。追踪的倒影比实时的暗时会减过头，至少留下 full 那一份，免得偏色
vec4 add(vec4 c, vec3 full, vec3 bare, float k) {
  return vec4(max(c.rgb + (full - bare) * k, min(c.rgb, full * k)), c.a);
}
` : ''}void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec2 uv = gl_FragCoord.xy / uSize;
  vec4 c = texelFetch(tColor, at, 0);
  float depth = texelFetch(tDepth, at, 0).r;
  bool hit = depth < 1.0;
  vec3 near = (uCamWorld * vec4(viewAt(uv, 0.0), 1.0)).xyz;
  vec3 world = (uCamWorld * vec4(viewAt(uv, depth), 1.0)).xyz;
  vec3 eye = uOrtho > 0.5 ? near : uCamWorld[3].xyz;
  vec3 dir = normalize(world - near);
  vec3 up = normalize(cross(dFdx(world), dFdy(world)));
  bool water = uMirror.w > 0.5;
  vec3 p = world;
  if (water) {
    if (dir.y > -1e-5) discard;
    float t = (uMirror.x - eye.y) / dir.y;
    if (t <= 0.0 || (hit && dot(world - eye, dir) <= t)) discard;
    p = eye + dir * t;
  } else if (!hit || abs(world.y - uMirror.x) > max(${f(GROUND_BAND)}, distance(world, eye) * 0.0006) || abs(up.y) < 0.8) discard;
  float dist = distance(p, eye);
  // 远处一个像素盖住好几列波：斜率平均掉
  float wide = dist * uRipple.w / max(0.02, -dir.y) / (uRipple.y * 0.12);
  vec2 s = uRipple.x > 0.0 ? slope(p.xz) / (1.0 + wide * wide) : vec2(0.0);
  vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
  vec3 mirror = glance(tMirror, tMirrorDepth, at, eye, p, dir, n, dist);
  if (!water) {
    float k = min(1.0, uMirror.y * ${f(GROUND_MIRROR)});
${added ? '    outColor = add(c, mirror, glance(tBare, tBareDepth, at, eye, p, dir, n, dist), c.a * k);' : '    outColor = vec4(mix(c.rgb, mirror * c.a, k), c.a);'}
    gl_FragDepth = depth;
    return;
  }
  float F = ${f(WATER_F0)} + ${f(1 - WATER_F0)} * pow(1.0 - clamp(dot(-dir, n), 0.0, 1.0), 5.0);
  vec4 clip = uViewProj * vec4(p, 1.0);
  gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 0.9999999);
${added ? `  outColor = add(c, mirror, glance(tBare, tBareDepth, at, eye, p, dir, n, dist), F * min(1.0, uMirror.y));
}` : `  // 水底按波纹错开一点取；错到水面上头的东西时还用原来的
  float deep = hit ? uMirror.x - world.y : 1e6;
  vec2 shift = uv + n.xz * min(deep, uRipple.z) / dist * vec2(0.4, 0.4);
  float d2 = textureLod(tDepth, shift, 0.0).r;
  vec3 w2 = (uCamWorld * vec4(viewAt(shift, d2), 1.0)).xyz;
  if (d2 >= 1.0 || w2.y < uMirror.x) {
    c = textureLod(tColor, shift, 0.0);
    deep = d2 < 1.0 ? uMirror.x - w2.y : 1e6;
  }
  float clear = deep >= uRipple.z * ${f(WATER_FLOOR)} ? 0.0 : exp(-deep / uRipple.z) * c.a;
  vec3 body = uWater * (1.0 - clear) + (c.a > 0.0 ? c.rgb / c.a : vec3(0.0)) * clear;
  outColor = vec4(mix(body, mirror, F * min(1.0, uMirror.y)), 1.0);
}`}`;
