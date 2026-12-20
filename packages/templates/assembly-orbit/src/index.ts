// C115 环台装配 allay.builtin.assembly-orbit（docs/templates/assembly-orbit.md）。
// 参考片 207 的结构：昏暗的方砖地上立着一张被暖光打亮的立体工作台，镜头一路推近；原料一件件平放到台面九格上，
// 合成时收向中心熄灭，成品平躺着从中心长出来，台面上一圈亮黄的冲击环；标题逐字弹出（青到紫的渐变、下面一层深色厚边）。
// 进退场按纹理亮度显隐，台脚光池和近角最后消失。
// 地面、背景、光都是着色器原创画的；台子、原料和成品用资源栈里的方块和物品（可替换）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { ParamValue, SetupContext, TemplateModule } from '@allay/template-sdk';
import { clipGlyph, type ClipGlyph } from '../../_lib/src/clip-glyph';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { GLSL_NOISE } from '../../_lib/src/shader-kit';
import {
  assembleAt, cameraAt, cellCenter, CUES, floorFadeAt, FOV, glintAt, letterAt, lightAt, MERGE, mergeAt, mistAt, overlayAt, PICK, PLACE_ORDER, PLACE_START, placePopAt, RESULT_FROM, metalAt, SHEET_SIZE, resultAt,
  ringAt, SEG, shatterAt, titleAt,
} from './layout';

const HASH = /* glsl */ `
${GLSL_NOISE}
float hash(float n) { return rand1(int(round(n * 100.0)), 207u); }
float hash2(vec2 p) { return rand2(ivec2(p), 207u); }
`;

// 进退场的碎块保持在纹理格原位。亮度决定显隐顺序，格子扰动让相邻暗块错开。
const DISSOLVE = /* glsl */ `
uniform float uCut;
float coverage(vec3 c, vec2 cell, float cut) {
  float value = sqrt(dot(c, vec3(0.32, 0.56, 0.12)));
  float noise = (hash2(cell) - 0.5) * 0.045;
  return smoothstep(-0.08, 0.08, min(0.99, value + noise) - mix(-0.13, 1.11, cut));
}
`;
const SURFACE_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPos = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const TABLE_FRAGMENT = /* glsl */ `
${HASH}
${DISSOLVE}
varying vec3 orbitPosition;
varying vec2 orbitUv;
uniform float uEntering;
uniform vec2 uGlint;
uniform float uSpill;
uniform float uFlash;
uniform float uRadius;
uniform vec3 uWarm;
// 取宿主已经完成贴图、染色和透明裁切的颜色，顶面与侧面用不同的灯光。
vec4 lightTable(vec4 t) {
  vec2 vUv = orbitUv;
  vec3 vPos = orbitPosition;
  vec3 axis = abs(cross(dFdx(vPos), dFdy(vPos)));
  float uFace = axis.y > max(axis.x, axis.z) ? 0.0 : (axis.z > axis.x ? 1.0 : 2.0);
  vec3 c;
  // 木框的细边反光随着暗面退去，避免留下悬空的整圈细线。
  float rim = (1.0 - smoothstep(0.0, 0.005, min(min(vUv.x, 1.0-vUv.x), min(vUv.y, 1.0-vUv.y))))
    * (1.0 - (1.0 - uEntering) * smoothstep(.055, .29, uCut));
  if (uFace < 0.5) {
    float r = length(vPos.xz);
    float e = max(abs(vPos.x), abs(vPos.z));
    float nearCorner = smoothstep(-0.55, 0.75, dot(vPos.xz, vec2(0.85, 0.68)));
    // 深木框留暗，框内红光照亮格线。近角受地面反光最强。
    c = t.rgb * uWarm * vec3(1.18, 0.42, 0.42) * (0.92 + 0.47 * nearCorner);
    c += vec3(0.095 + .18 * uSpill, 0.002, 0.005) * (1.0 - smoothstep(0.31, 0.46, e));
    c += t.rgb * vec3(3.6, 3.8, 1.35) * smoothstep(0.345, 0.49, e) * (0.4 + 1.45 * nearCorner) * smoothstep(0.04, 0.24, t.r);
    c += vec3(0.18, 0.025, 0.005) * nearCorner * smoothstep(0.055, 0.22, t.r);
    // 高光沿前角两条边各延伸约两格。用到外沿和内侧缺口的距离柔化边缘，保留深木框。
    vec2 corner = uGlint - vPos.xz * 16.;
    float inner = min(corner.x, corner.y);
    float edge = min(min(inner, 2.1 - max(corner.x, corner.y)), 1.08 - inner);
    float gold = smoothstep(-.05, .04, edge);
    float rail = smoothstep(.34, .415, vPos.z) * (1. - smoothstep(.44, .485, vPos.z));
    // 台脚反光沿右边框向前角扩散。暗木也能接到光，分解时按受光后的亮度退去。
    float rightRail = smoothstep(.41, .45, vPos.x) * smoothstep(.22, .35, vPos.z);
    float frontRail = smoothstep(.44, .49, vPos.z) * smoothstep(.24, .4, vPos.x);
    float wood = max(rightRail, .65 * frontRail) * (1. - gold) * (1. - smoothstep(.035, .14, t.r));
    c += uSpill * (vec3(.144, .022, .003) * wood + vec3(.16, .21, 0.) * rail * nearCorner * smoothstep(.04, .23, t.r));
    // 亮芯覆盖深浅木纹，避免中心被原材质分成两条不同颜色的光带。
    c = mix(c, vec3(3.25, 3.6, .298), uSpill * gold);
    // 冲击波直接落在台面上，亮芯两侧有扩散光，保留木纹和透视。
    float dr = abs(r - uRadius + 0.012 * (hash2(floor(vUv * 40.0)) - 0.5));
    float wave = 1.3 * exp(-dr * dr / 0.00035) + 0.57 * exp(-dr * dr / 0.005);
    c += vec3(1.85, 1.47, 0.105) * (0.22 + t.r) * uFlash * (wave + 0.32 * exp(-r * r / 0.15));
    c += vec3(0.52, 0.24, 0.19) * rim * (1.0 - nearCorner);
  } else {
    // 左侧向外渐暗，转角和右侧受暖光；上沿红光、台脚黄光各自衰减。
    float y = vPos.y;
    float side = uFace < 1.5 ? smoothstep(-0.5, 0.44, vPos.x) : 1.0;
    float factor = mix(0.085, 0.84, side) * (0.65 + 0.35 * y);
    // 正面中央的木条处在台檐阴影里，临近右棱才转亮，保留台脚的黄色反射。
    float shadow = smoothstep(0.18, 0.57, y) * (1.0 - smoothstep(0.19, 0.47, vPos.x));
    if (uFace < 1.5) factor *= 1.0 - 0.45 * shadow;
    c = t.rgb * uWarm * vec3(1.0, 0.57, 0.46) * factor;
    c += (t.rgb + 0.019) * vec3(0.45, 0.19, 0.02) * exp(-y * 15.0);
    c += vec3(0.19, 0.004, 0.006) * exp(-8.0 * (1.0-y) - 32.0 * vPos.x * vPos.x);
    c += vec3(.044,.009,.004) * (1. - side) * (.44 + .56 * y);
    c += vec3(0.023, 0.003, 0.0018) * side + vec3(0.065, 0.027, 0.02) * rim;
  }
  c = 1.0 - exp(-1.4 * c);
  float a = coverage(c, floor(vUv * 16.0) + uFace * 27.0, uCut);
  if (uFace > 0.5) {
    // 入场时朝右的亮木条先出现。退出时左侧的暗面先退。
    float right = step(1.5, uFace);
    float cut = uCut + mix(0.046 * (1.0 - right), -0.095 * right, uEntering);
    a *= 1.0 - smoothstep(0.29, 0.64, cut);
    if (right * uEntering > 0.0) a = max(a, smoothstep(0.06, 0.21, c.g) * (1.0 - smoothstep(0.53, 0.78, uCut)));
  }
  if (a <= 0.002) discard;
  return vec4(c, a * t.a);
}
`;

const MIRROR_FRAGMENT = /* glsl */ `
${HASH}
${DISSOLVE}
varying vec3 orbitPosition;
varying vec2 orbitUv;
vec4 lightTable(vec4 t) {
  vec3 p = orbitPosition;
  vec3 axis = abs(cross(dFdx(p), dFdy(p)));
  if (axis.y > max(axis.x, axis.z)) discard;
  float height = -p.y;
  float across = axis.x > axis.z ? -p.z : p.x;
  float ripple = sin(87.0 * height + 8.0 * across + sin(height * 17.0));
  float grain = hash2(vec2(floor(height * 68.0), floor(across * 6.0))) - 0.5;
  float strip = 1.0 - smoothstep(0.31, 0.44, abs(across + 0.063 * grain + 0.03 * ripple));
  vec3 glow = vec3(12.4, 1.37, 0.075) * (1.0 + 0.09 * ripple + 0.12 * grain);
  vec3 c = 1.0 - exp(-(t.rgb + 0.008) * glow);
  float opacity = strip * (0.99 - 0.13 * height) * coverage(c, floor(orbitUv * 16.0), uCut);
  return vec4(c, opacity * t.a);
}
`;

// 侧面投影来自第二个完整的方块实例，在地面以下镜像。两者沿用资源栈的分面、UV 和覆盖层。
type Material = InstanceType<SetupContext['THREE']['Material']>;
function lightBlock(ctx: SetupContext, object: InstanceType<SetupContext['THREE']['Object3D']>, mirror: boolean,
  uniforms: Record<string, { value: unknown }>) {
  object.position.y = mirror ? -0.5 : 0.5;
  if (mirror) object.scale.y = -1;
  object.traverse(node => {
    if (!(node instanceof ctx.THREE.Mesh)) return;
    node.renderOrder = mirror ? -4 : 0;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      const key = material.customProgramCacheKey();
      const before = material.onBeforeCompile.bind(material);
      material.transparent = true;
      material.depthWrite = material.depthTest = !mirror;
      material.customProgramCacheKey = () => key + (mirror ? '|orbit-mirror' : '|orbit-table');
      material.onBeforeCompile = (...[shader, renderer]: Parameters<Material['onBeforeCompile']>) => {
        before(shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = 'varying vec3 orbitPosition; varying vec2 orbitUv;\n' +
          shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
            #include <begin_vertex>
            orbitPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
            orbitUv = uv;
          `);
        shader.fragmentShader = (mirror ? MIRROR_FRAGMENT : TABLE_FRAGMENT) +
          shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
            #include <opaque_fragment>
            gl_FragColor = lightTable(gl_FragColor);
          `);
      };
    }
  });
  ctx.scene.add(object);
}

// 地砖长轴沿 z，整片地面按世界坐标错缝；边缘衰减到背景，避免远处出现多边形黑边。
const FLOOR_FRAGMENT = /* glsl */ `
${HASH}
${DISSOLVE}
uniform vec3 uLight;
uniform float uPool, uSpill, uViolet;
uniform float uReflection;
varying vec3 vPos;
void main() {
  vec2 p = vPos.xz;
  float d = length(p);
  float fog = 1.0 - smoothstep(3.55, 8.1, d);
  if (fog <= 0.001) discard;
  vec2 grid = (p.yx + vec2(0.55, 0.07)) / 1.18;
  grid.y *= 2.0;
  grid.x += 0.5 * mod(floor(grid.y), 2.0);
  vec2 uv = fract(grid) * vec2(1.0, 0.5);
  vec2 px = floor(p * 16.0);
  float grain = 0.64 * hash2(px) + 0.36 * hash2(floor(px * 0.5));
  float stone = (0.083 + 0.29 * grain) * (0.72 + 0.54 * hash2(floor(grid)));
  float high = min(uv.x, uv.y), low = min(1.0 - uv.x, 0.5 - uv.y);
  float edge = min(high, low);
  float bevel = 1.0 - smoothstep(0.037, 0.066, edge);
  stone *= 1.0 + bevel * (high < low ? 1.48 : -0.63);
  stone *= mix(0.2, 1.0, smoothstep(0.013, 0.03, edge));
  vec2 pool = p - vec2(0.57, 0.45);
  float dist2 = dot(pool, pool);
  float key = 15.2 * exp(-dist2 / 0.66) + 1.38 * exp(-dist2 / 2.18);
  // 金光沿台脚向两侧散开。推近后右侧砖面接到偏红的漫反射，远处砖缝隐入暗红雾气。
  float flank = smoothstep(-0.45, 0.65, p.x);
  float bounce = 1.0 - smoothstep(1.95, 2.62, d);
  vec3 spill = mix(vec3(1.28, 1.14, 0.84), vec3(0.81, -0.08, -0.23), flank);
  vec3 lamp = vec3(1.0, 0.62, 0.79) * (1.0 + uSpill * bounce * spill + uPool * vec3(0.46, 0.54, 0.46));
  vec3 c = stone * (uLight * lamp * key + vec3(0.026, 0.014, 0.013));
  c += vec3(7.2, 4.8, 0.074) * exp(-dist2 / (0.255 + 0.14 * uPool)) * (0.27 + 3.0 * stone);
  // 推近后右下角能看到台脚暖光映到后排砖面。保留砖缝，在分解前按受光亮度算覆盖。
  vec2 patchDist = (p - vec2(.49, -.56)) / vec2(.18, .35);
  // 右后排砖缝也接到漫反射，窄缝仍比两侧暗。保留石面原来的凹凸和颗粒。
  float reflectedLight = uReflection * uSpill * exp(-dot(patchDist, patchDist));
  c += reflectedLight * mix(vec3(1.62, .52, .023), vec3(2.48, 1.08, .012), smoothstep(.02, .15, stone));
  // 右后排不在金色光池内，压回过量的绿色反射。
  c.g *= 1. - .44 * uSpill * smoothstep(.18,.52,p.x) * (1. - smoothstep(-.3,.03,p.y));
  float mist = smoothstep(1.7, 4.65, d);
  c *= 1.0 - 0.82 * mist;
  // 沿镜头至台心的轴线照亮远砖，保留两侧暗角。
  vec2 axis = normalize(cameraPosition.xz);
  float transverse = dot(p, vec2(axis.y, -axis.x));
  float haze = exp(-transverse * transverse / 2.45) * mist;
  c += mix(vec3(0.009, 0.001, 0.001), vec3(0.032, 0.014, 0.035), uViolet) * haze;
  // 先分别压缩灯光与倒影，避免高亮地面把暗木纹冲成浅黄。
  c = 1.0 - exp(-c);
  vec2 ray = cameraPosition.xz - p;
  // 从砖面向镜头回溯到台面高度。斜视时，台身后方还有一段落在底座之外的地面。
  // 台身分解后这部分透出底片，不能从暗木条之间看见完整的砖面。
  if (uReflection > 0.0 && uPool == 0.0 && uCut > 0.0) {
    vec2 inv = (2. * step(vec2(0.), ray) - 1.) / max(abs(ray), vec2(.00001));
    vec2 t0 = (-.5 - p) * inv, t1 = (.5 - p) * inv;
    vec2 enter = min(t0,t1), leave = max(t0,t1);
    if (max(0.,max(enter.x,enter.y)) < min(1./cameraPosition.y,min(leave.x,leave.y))) discard;
  } else if (max(abs(p.x), abs(p.y)) < 0.5 && uReflection > 0.0) discard;
  // 台脚先亮，远处仍能透出底片。退出时远砖先消，近处的暖砖比台身暗面多留片刻。
  float farTile = smoothstep(1.85, 4.1, d);
  float entering = smoothstep(0.0, 0.04, uPool);
  float reveal = 1.0 + (1.0 - uCut) * mix(mix(-0.26, 0.94, farTile), 0.97 * farTile, entering);
  // 左侧地砖在 f286 仍有暗面，f288 只留下零星亮砖。右侧暖砖沿砖缝稍后退去。
  float flankFade = smoothstep(.33, .45, uCut);
  reveal += (1. - entering) * (1. - farTile) * (1. - uCut)
    * mix(mix(.09 - .36 * smoothstep(.21, .31, uCut), .32, flankFade), .21 * flankFade - .18 * smoothstep(.12, .31, uCut) * (1. - flankFade), flank);
  float a = fog * (1.0 - farTile * uPool * smoothstep(0.0, 0.1, uCut) * 0.48)
    * coverage(c, floor(grid), min(1.0, uCut * reveal));
  if (a <= 0.002) discard;
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}
`;

// 背景：贴在镜头前面的一整张，近黑，台子背后一团红光（参考片台面后上方），合成后偏紫
const BG_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const BG_FRAGMENT = /* glsl */ `
uniform vec2 uGlowAt;
uniform float uAspect;
uniform float uAlpha;
uniform float uMist;
uniform float uPurple;
varying vec2 vUv;
void main() {
  vec2 d = (vUv - uGlowAt) * vec2(uAspect, 1.0);
  float g = exp(-dot(d, d) / 0.12);
  vec3 c = vec3(0.00045, 0.00022, 0.00018) + mix(vec3(0.018, 0.002, 0.003), vec3(0.047, 0.013, 0.072), uPurple) * g;
  vec2 mist = (vUv - vec2(.51, .95)) * vec2(uAspect, .85);
  float haze = exp(-dot(mist, mist) / .25);
  gl_FragColor = vec4(c, uAlpha + (1. - uAlpha) * uMist * haze);
  #include <colorspace_fragment>
}
`;

// 火星：台子周围往上飘的小亮点（成品出现后）
const SPARK_VERTEX = /* glsl */ `
${HASH}
attribute float aSeed;
attribute vec2 aCorner;
uniform float uF;
uniform float uStart;
uniform float uSize;
uniform float uOn;
varying float vA;
void main() {
  float life = 70.0 + 50.0 * hash(aSeed);
  float age = mod(uF - uStart + hash(aSeed + 4.0) * life, life);
  float k = age / life;
  float ang = hash(aSeed + 1.0) * 6.2832;
  float rad = 0.45 + 0.5 * hash(aSeed + 2.0);
  vec3 p = vec3(cos(ang) * rad, 0.15 + hash(aSeed + 3.0) * 0.7 + k * 0.7, sin(ang) * rad);
  vA = uOn * sin(k * 3.1416) * step(uStart, uF) * step(age, uF - uStart);
  // 朝镜头的小方片：在镜头坐标里按固定大小展开（和按深度缩小的点一样大）
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.xy += aCorner * uSize;
  gl_Position = projectionMatrix * mv;
}
`;
const SPARK_FRAGMENT = /* glsl */ `
uniform vec3 uTint;
varying float vA;
void main() {
  if (vA <= 0.01) discard;
  gl_FragColor = vec4(uTint * vA, vA);
  #include <colorspace_fragment>
}
`;

const hexOf = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);
const mixHex = (a: string, b: string, k: number) => {
  const p = (h: string, i: number) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return '#' + [0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * k).toString(16).padStart(2, '0')).join('');
};

// 参考片 207 中紫色薄片和银紫色镐的亮度来自物品本身。保留原有挤出、侧壁、透明度和光效层。
function illuminate(ctx: SetupContext, object: InstanceType<SetupContext['THREE']['Object3D']>, tint: string, intensity: number, shine?: { value: number }) {
  const light = new ctx.THREE.Color(tint).multiplyScalar(intensity);
  object.traverse(node => {
    if (!(node instanceof ctx.THREE.Mesh)) return;
    for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!(mat instanceof ctx.THREE.MeshBasicMaterial)) continue;
      const before = mat.onBeforeCompile.bind(mat);
      const key = mat.customProgramCacheKey();
      mat.customProgramCacheKey = () => key + (shine ? '|orbit-pick' : '|orbit-metal');
      mat.onBeforeCompile = (...[shader, renderer]: Parameters<Material['onBeforeCompile']>) => {
        before(shader, renderer);
        shader.uniforms.orbitLight = { value: light };
        if (shine) {
          shader.uniforms.orbitShine = shine;
          shader.vertexShader = 'varying float orbitAxis;\n' + shader.vertexShader.replace('#include <begin_vertex>',
            '#include <begin_vertex>\n orbitAxis = (position.x + position.y) * .5;');
          shader.fragmentShader = 'varying float orbitAxis; uniform float orbitShine;\n' + shader.fragmentShader;
        }
        shader.fragmentShader = 'uniform vec3 orbitLight;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
          #include <opaque_fragment>
          float level = dot(gl_FragColor.rgb, vec3(.2126, .7152, .0722));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, orbitLight * level, .86);
          gl_FragColor.rgb += vec3(.32, .21, .4) * smoothstep(.45, .82, level);
          ${shine ? `
            float endLight = 1. - smoothstep(-.38,-.11,orbitAxis);
            float headLight = smoothstep(.08,.29,orbitAxis);
            float metal = .23 + .77 * smoothstep(.008,.12,level);
            gl_FragColor.rgb += metal * orbitShine * (vec3(1.42,.62,1.26)*endLight + vec3(.22,.18,.48)*headLight);
          ` : ''}
        `);
      };
    }
  });
}

const SPARK = { count: 36, size: 0.012, spacing: 7.13, tint: [1, 0.78, 0.3] } as const;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const clock = recipeClock(ctx, SEG);
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);

    // ---- 镜头：16:9 下垂直 35°；更窄的画幅保持水平视野 ----
    const tanH = Math.tan((FOV * Math.PI) / 360) * (16 / 9);
    const fov = stage.aspect >= 16 / 9 ? FOV : (2 * Math.atan(tanH / stage.aspect) * 180) / Math.PI;
    const camera = new THREE.PerspectiveCamera(fov, stage.aspect, 0.02, 60);
    ctx.setCamera(camera);
    scene.add(camera);
    const target = new THREE.Vector3();

    // ---- 背景 ----
    const bgUniforms = { uGlowAt: { value: new THREE.Vector2(0.5, 0.7) }, uAspect: { value: stage.aspect }, uAlpha: { value: 0 }, uMist: { value: 0 }, uPurple: { value: 0 } };
    const BG_Z = 50;
    const bgH = 2 * Math.tan((fov * Math.PI) / 360) * BG_Z;
    const bg = new THREE.Mesh(keep(new THREE.PlaneGeometry(bgH * stage.aspect * 1.02, bgH * 1.02)), keep(new THREE.ShaderMaterial({ uniforms: bgUniforms, vertexShader: BG_VERTEX, fragmentShader: BG_FRAGMENT, transparent: true, depthWrite: false })));
    bg.position.z = -BG_Z;
    bg.renderOrder = -10;
    camera.add(bg);

    const tableId = str(params.table, 'minecraft:crafting_table').trim();
    const block = tableId ? await ctx.resources.block(tableId, { optional: true }) : null;
    const floorUniforms = {
      uPool: { value: 0 }, uSpill: { value: 0 }, uViolet: bgUniforms.uPurple,
      uCut: { value: 1 }, uLight: { value: new THREE.Color(hexOf(params.lightColor, '#FF5A3C')).lerp(new THREE.Color('#FFA640'), 0.6) },
      uReflection: { value: block ? 1 : 0 },
    };
    const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(14, 14)), keep(new THREE.ShaderMaterial({ uniforms: floorUniforms, vertexShader: SURFACE_VERTEX, fragmentShader: FLOOR_FRAGMENT, transparent: true, depthWrite: true })));
    floor.rotation.x = -Math.PI / 2;
    floor.renderOrder = -5;
    scene.add(floor);

    // ---- 台子 ----
    const tableUniforms = { uGlint: { value: new THREE.Vector2() }, uEntering: { value: 0 }, uCut: { value: 1 }, uSpill: floorUniforms.uSpill, uFlash: { value: 0 }, uRadius: { value: 0 } };
    // 台子的强光：灯光颜色往白拉 15% 再乘 4.2（线性），配合片元里的压缩曲线
    const warm = new THREE.Color(hexOf(params.lightColor, '#FF5A3C')).lerp(new THREE.Color('#FFFFFF'), 0.15).multiplyScalar(4.2);
    if (block) {
      lightBlock(ctx, block.single(), false, { ...tableUniforms, uWarm: { value: warm } });
      lightBlock(ctx, block.single(), true, { uCut: floorUniforms.uCut });
    }

    // ---- 发光贴片（径向渐变） ----
    const G = 64, glowData = new Uint8Array(G * G * 4);
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      const d = Math.hypot(x + 0.5 - G / 2, y + 0.5 - G / 2) / (G / 2);
      const a = Math.max(0, 1 - d) ** 2;
      glowData.set([255, 255, 255, Math.round(a * 255)], (y * G + x) * 4);
    }
    const glowTex = keep(new THREE.DataTexture(glowData, G, G, THREE.RGBAFormat));
    glowTex.magFilter = glowTex.minFilter = THREE.LinearFilter;
    glowTex.needsUpdate = true;
    const glowPlane = keep(new THREE.PlaneGeometry(1, 1));
    const billboards: InstanceType<typeof THREE.Mesh>[] = [];
    const glow = (color: string, onSurface = false) => {
      // 朝镜头的方片（每帧转成和镜头同向）
      const m = keep(new THREE.MeshBasicMaterial({ map: glowTex, color: new THREE.Color(color), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      const s = new THREE.Mesh(glowPlane, m);
      scene.add(s);
      if (onSurface) s.rotation.x = -Math.PI / 2;
      else billboards.push(s);
      s.renderOrder = 3;
      return { s, m };
    };
    const rimGlow = glow('#FF3018');
    rimGlow.s.position.set(0, 1.01, 0);
    rimGlow.s.scale.set(1.8, 0.94, 1);
    const resultGlow = glow('#D890FF', true);
    resultGlow.s.position.set(0, 1.013, 0);
    const hiltGlow = glow('#FFFFFF');

    // ---- 原料：平放在台面九格上 ----
    const flat = (obj: InstanceType<typeof THREE.Object3D>) => {
      const holder = new THREE.Group();
      obj.rotation.x = -Math.PI / 2;
      holder.add(obj);
      scene.add(holder);
      return holder;
    };
    const parts = await Promise.all(Array.from({ length: 9 }, async (_, k) => {
      const id = str(params[`slot${k + 1}`], '').trim();
      const h = id ? await ctx.resources.item(id, { optional: true }) : null;
      if (!h) return null;
      const model = h.single({ view: 'model' });
      if (id === 'minecraft:paper') illuminate(ctx, model, '#D69FFF', 1.12);
      if (id === 'minecraft:stick') illuminate(ctx, model, '#DE8EFF', 3.4);
      if (id === 'minecraft:diamond') illuminate(ctx, model, '#C7FFDA', 1.28);
      return flat(model);
    }));
    const ITEM = 0.177;
    const accents = parts.map((part, k) => part ? glow([1, 2, 4, 5].includes(k) ? '#D26BFF' : '#FF9071', true) : null);

    // ---- 成品：镐头朝左后方，柄尾指向画面右下；其他物品保持原有的平放参数 ----
    const resultId = str(params.result, 'minecraft:diamond_pickaxe').trim();
    const pick = resultId === 'minecraft:diamond_pickaxe';
    const rh = resultId ? await ctx.resources.item(resultId, { optional: true }) : null;
    const resultModel = rh?.single({ view: 'model' });
    const shine = { value: 0 };
    if (resultModel && pick) illuminate(ctx, resultModel, '#E7C3FF', 2.42, shine);
    else if (resultModel && resultId === 'minecraft:iron_sword') illuminate(ctx, resultModel, '#EFC8FF', 1.95);
    const product = resultModel ? flat(resultModel) : null;
    // 投影与实体共用选中物品的轮廓，沿台面压扁到薄层，不再产生另一件成品。
    const contact = block && pick && rh ? flat(rh.single({ view: 'model' })) : null;
    const shadowMaterials: Material[] = [];
    contact?.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      node.renderOrder = 1;
      for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!(mat instanceof THREE.MeshBasicMaterial)) continue;
        mat.color.set('#3E1028');
        mat.transparent = true;
        mat.depthWrite = false;
        shadowMaterials.push(mat);
      }
    });
    const headGlow = glow('#C395FF');
    const glintLine = glow('#FFD7FF');
    if (product) product.rotation.y = (pick ? PICK.turn : 118) * Math.PI / 180;
    if (contact && product) contact.rotation.y = product.rotation.y;
    if (resultModel) resultModel.scale.z = pick ? PICK.thickness : .94;

    // 成品保持原大，退场时按各材质原有的透明度和裁切阈值淡出。
    const layers = new Map<Exclude<InstanceType<typeof THREE.Mesh>['material'], unknown[]>, { opacity: number; alphaTest: number }>();
    product?.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      node.renderOrder = 2;
      for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
        layers.set(mat, { opacity: mat.opacity, alphaTest: mat.alphaTest });
        mat.transparent = true;
      }
    });

    // ---- 火星 ----
    const SPARKS = SPARK.count;
    const sparkGeo = keep(new THREE.BufferGeometry());
    // 每颗火星一个四边形（四个角共用种子），在顶点着色器里朝镜头展开
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 4 * 3), 3));
    sparkGeo.setAttribute('aCorner', new THREE.BufferAttribute(new Float32Array(Array.from({ length: SPARKS }, () => corners.flat()).flat()), 2));
    sparkGeo.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(Array.from({ length: SPARKS * 4 }, (_, i) => Math.floor(i / 4) * SPARK.spacing)), 1));
    sparkGeo.setIndex(Array.from({ length: SPARKS }, (_, i) => [4 * i, 4 * i + 1, 4 * i + 2, 4 * i, 4 * i + 2, 4 * i + 3]).flat());
    // 原来是点精灵：画面上 0.012 × 画面高 ÷ 深度 个像素宽；换成镜头坐标里的半宽就是 0.006 × 画面高对应的视角
    const sparkUniforms = { uTint: { value: new THREE.Vector3(...SPARK.tint) }, uStart: { value: RESULT_FROM }, uF: { value: 0 }, uSize: { value: SPARK.size * Math.tan((fov * Math.PI) / 360) }, uOn: { value: 0 } };
    const sparks = new THREE.Mesh(sparkGeo, keep(new THREE.ShaderMaterial({ uniforms: sparkUniforms, vertexShader: SPARK_VERTEX, fragmentShader: SPARK_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    sparks.frustumCulled = false;
    scene.add(sparks);

    // ---- 标题：贴在镜头前，逐字弹出 ----
    const TITLE_Z = 0.3;
    const visH = 2 * Math.tan((fov * Math.PI) / 360) * TITLE_Z;
    const titleRoot = new THREE.Group();
    titleRoot.position.z = -TITLE_Z;
    camera.add(titleRoot);
    const left = hexOf(params.titleLeft, '#A6F2FF'), rightC = hexOf(params.titleRight, '#C8A0FF');
    const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(str(params.title, '').trim()), (part) => part.segment);
    const font = fontOf(params.titleFont as ParamValue | undefined);
    const inked = chars.filter((ch) => ch !== ' ').length;
    let ink = 0;
    const glyphs = chars.map((ch) => {
      if (ch === ' ') return null;
      const col = mixHex(left, rightC, inked > 1 ? ink++ / (inked - 1) : 0);
      // 参考片是粗块字：内嵌字加粗，下面一层深色厚边往下错开约 1 个字体像素
      const s = { text: ch, size: 1, font, cells: 2 as const, shadow: null, bevel: true, edgeLight: 0.76 };
      const face = keep(clipGlyph(ctx, { ...s, top: mixHex(col, '#FFFFFF', 0.25), bottom: mixHex(col, '#694191', 0.13) }));
      const back = keep(clipGlyph(ctx, { ...s, edgeLight: 0, top: mixHex(col, '#141838', 0.55), bottom: mixHex(col, '#0A0C20', 0.7) }));
      const g = new THREE.Group();
      // 字面和厚边都透明，固定绘制顺序以免透视旋转把厚边画在字面前面。
      face.object.traverse((part) => { if (part instanceof THREE.Mesh) part.renderOrder = 1; });
      back.object.position.set(0.12, -0.93, -0.01);
      if (/^[acegmnopqrsuvwxyz]$/.test(ch)) {
        face.object.scale.y = back.object.scale.y = 1.22;
        face.object.position.y = 0.63;
        back.object.position.y += 0.63;
      }
      g.add(back.object, face.object);
      return { g, face, back };
    });
    const GAP = 0.44;
    const advance = glyphs.map((g) => (g ? g.face.width + GAP : 4));
    const lineW = Math.max(1, advance.reduce((a, b) => a + b, 0) - GAP);
    const lineH = Math.max(1, ...glyphs.map((g) => g?.face.height ?? 0));
    const line = new THREE.Group();
    titleRoot.add(line);
    let cursor = -lineW / 2;
    const letters: { g: InstanceType<typeof THREE.Group>; face: ClipGlyph; back: ClipGlyph }[] = [];
    glyphs.forEach((g, i) => {
      if (g) { g.g.position.x = cursor + g.face.width / 2; line.add(g.g); letters.push(g); }
      cursor += advance[i]!;
    });
    // 横纵独立拟合，窄屏仍以水平视野为基准。
    const fit = Math.min(1, stage.aspect / (16 / 9));
    const maxW = 0.66 * visH * stage.aspect;
    line.rotation.z = 0.017;
    line.rotation.y = -0.042;

    // ---- 声音 ----
    clock.cue(CUES.enter, 'moveSound', 'moveVolume');
    PLACE_ORDER.forEach((k, j) => { if (parts[k]) clock.cue(PLACE_START[j]!, 'placeSound', 'placeVolume'); });
    if (product) clock.cue(CUES.result);
    clock.cue(CUES.exit, 'moveSound', 'moveVolume');

    const swirl = (Math.min(90, Math.max(18, num(params.arc, 58))) * Math.PI) / 180;
    const lift = 0.027 * swirl / ((58 * Math.PI) / 180);
    const p = new THREE.Vector3();
    const camQ = new THREE.Quaternion();
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        scene.visible = visible;
        const cam = cameraAt(f);
        const az = (cam.azimuth * Math.PI) / 180, el = (cam.elevation * Math.PI) / 180;
        target.set(cam.tx, 1, cam.tz);
        camera.position.set(target.x + cam.distance * Math.cos(el) * Math.sin(az), target.y + cam.distance * Math.sin(el), target.z + cam.distance * Math.cos(el) * Math.cos(az));
        camera.lookAt(target.x, target.y, target.z);
        camera.rotateZ(cam.roll * Math.PI / 180);
        camera.updateMatrixWorld();
        for (const b of billboards) b.quaternion.copy(camera.quaternion);

        const enter = 1 - assembleAt(f), sh = shatterAt(f), overlay = overlayAt(f);
        tableUniforms.uEntering.value = enter > 0 ? 1 : 0;
        tableUniforms.uCut.value = Math.max(enter, sh);
        floorUniforms.uCut.value = Math.max(enter, floorFadeAt(f));
        bgUniforms.uAlpha.value = overlay.backdrop;
        bgUniforms.uMist.value = mistAt(f);
        // 红光跟着台面中心在画面上的位置
        // 投影到画面：换到镜头坐标（镜头朝 −z）再按视角折算成 0–1
        p.set(0, 1.04, 0).sub(camera.position).applyQuaternion(camQ.set(-camera.quaternion.x, -camera.quaternion.y, -camera.quaternion.z, camera.quaternion.w));
        const tanV = Math.tan((fov * Math.PI) / 360);
        bgUniforms.uGlowAt.value.set(0.5 + (0.5 * p.x) / (-p.z * tanV * stage.aspect), 0.5 + (0.5 * p.y) / (-p.z * tanV));
        const alive = overlay.product;
        rimGlow.m.opacity = block ? (.11 + .12 * lightAt(f).spill) * (1 - enter) * (1 - sh) : 0;

        // 原料
        const m = mergeAt(f);
        PLACE_ORDER.forEach((k, j) => {
          const h = parts[k];
          if (!h) return;
          const pop = placePopAt(f, frame, PLACE_START[j]!);
          const c = cellCenter(k);
          const ang = swirl * m ** 4, ca = Math.cos(ang), sa = Math.sin(ang);
          const x = (c.x * ca - c.z * sa) * (1 - m), z = (c.x * sa + c.z * ca) * (1 - m);
          h.position.set(x, 1.006 + 0.002 * k + lift * Math.sin(Math.PI * m), z);
          const sheet = params[`slot${k + 1}`] === 'minecraft:paper';
          const stickAngle = sheet ? Math.PI / 4 : k === 7 ? -1.63 : k === 8 ? -1.03 : 0;
          h.rotation.y = stickAngle + ang;
          h.scale.setScalar((sheet ? SHEET_SIZE : ITEM) * pop * (1 - 0.92 * m) * alive);
          h.visible = pop > 0 && f < MERGE.end && alive > 0;
          const accent = accents[k];
          if (accent) {
            accent.s.visible = h.visible;
            accent.s.position.set(x, 1.002, z);
            accent.s.scale.setScalar(0.53 * pop * (1 - m));
            accent.m.opacity = (sheet ? .42 : .53) * pop * (1 - m);
          }
        });

        // 成品
        const r = resultAt(f, frame);
        const metal = metalAt(f);
        const after = product ? Math.min(1, Math.max(0, (f - RESULT_FROM) / 8)) : 0;
        const power = pick ? metal.amount * after * alive : 0;
        shine.value = power;
        if (product) {
          product.visible = r > 0 && alive > 0;
          product.position.set(pick ? PICK.x : .012, pick ? metal.base : 1.025 + .021 * r, pick ? PICK.z : .104);
          for (const [mat, base] of layers) {
            mat.opacity = base.opacity * alive;
            mat.alphaTest = base.alphaTest * Math.max(.001, alive);
          }
          if (pick) product.scale.set(PICK.modelX * r, PICK.size * r, PICK.modelY * r);
          else product.scale.setScalar(.61 * r);
          if (contact) {
            contact.visible = product.visible && metal.shadow > 0;
            contact.position.set(PICK.x - .009, metal.reflected, PICK.z + .014);
            contact.scale.set(PICK.modelX * r, .018 * r, PICK.modelY * r);
            for (const mat of shadowMaterials) mat.opacity = metal.shadow * alive;
          }
        }
        // 金属边光沿工具两端发散。台面中央保持暗红，不把空隙整片染粉。
        resultGlow.m.opacity = (pick ? .13 : .52) * after * alive;
        resultGlow.s.scale.set(.94, .55, 1);
        headGlow.s.position.set(-.213, metal.handle, .012);
        headGlow.s.scale.set(.57, .29, 1);
        headGlow.m.opacity = .52 * power;
        glintLine.s.position.set(.343, metal.handle + .006, .258);
        glintLine.s.scale.set(.44, .046, 1);
        glintLine.m.opacity = .76 * power;
        const glint = glintAt(f);
        tableUniforms.uGlint.value.set(glint.x, glint.z);
        const light = lightAt(f);
        floorUniforms.uPool.value = light.pool;
        floorUniforms.uSpill.value = light.spill;
        bgUniforms.uPurple.value = light.violet;
        hiltGlow.s.position.set(pick ? .343 : .3, pick ? metal.handle : 1.085, pick ? .258 : .18);
        hiltGlow.m.opacity = pick ? .6 * power : .46 * after * alive * (.85 + .15 * Math.sin(f / 9));
        hiltGlow.s.scale.set(pick ? .31 : .34, pick ? .16 : .19, 1);

        const ringState = ringAt(f);
        tableUniforms.uRadius.value = ringState.radius;
        tableUniforms.uFlash.value = ringState.glow;
        sparkUniforms.uF.value = f;
        sparkUniforms.uOn.value = alive;

        // 标题
        const tl = titleAt(f);
        // 参考片的标题在台子后面一点（第 200 帧台面后角压住“al”）：整组推到比镜头到台心远 0.88 的深度，按深度放大，画面上的大小不变
        const titleDepth = cam.distance + 0.88;
        titleRoot.position.z = -titleDepth;
        titleRoot.scale.setScalar(titleDepth / TITLE_Z);
        const sy = (tl.height * fit * visH) / lineH;
        line.scale.set(Math.min(sy, maxW / lineW), sy, sy);
        line.position.set((tl.x - 0.5) * visH * stage.aspect, (0.5 - tl.y) * visH * fit, 0);
        letters.forEach((l, i) => {
          const k = letterAt(f, i);
          l.g.visible = k > 0 && overlay.title > 0;
          l.g.scale.setScalar(Math.max(1e-4, k));
          const a = overlay.title;
          l.face.setOpacity(a);
          l.back.setOpacity(a);
        });
      },
      dispose() {
        for (const o of own) o.dispose();
      },
    };
  },
};
export default template;
