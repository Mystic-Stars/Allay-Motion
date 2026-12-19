// D025。地图是相机反投影后的连续图面，地形与纸纹随图面移动。用户图的透明部分和外缘露出纸背。
import type { SetupContext } from '@allay/template-sdk';
import { animatedFrame, GLSL_COMMON, linearColor, shaderQuad, shaderSeed } from '../../_lib/src/shader-kit';
import type { MapLayout, MapView, TravelFrame } from './layout';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

const PAPER = GLSL_COMMON + /* glsl */ `
varying vec2 vUv;
uniform vec2 uCenter, uWorld;
uniform float uZoom, uOpen, uSeed;
uniform vec3 uPaper, uWater;
uniform sampler2D uImage;
uniform bool uCustom;
uniform vec2 uOff, uNext, uRep;
uniform float uMix;

float stripe(float d, float w, float aa) {
  return 1.0 - smoothstep(w, w + aa, abs(d));
}
float hill(vec2 delta, vec2 radii) {
  return 1.0 - length(delta / radii);
}
// 林带和雪岭用错行的刻印图案。山峰有背光斜面和独立的雪线。
vec3 landmarks(vec3 ink, vec2 p, float forest, float snow, float aa, uint seed) {
  vec2 row = p / vec2(32.0, 26.0);
  row.x += 0.5 * mod(floor(row.y), 2.0);
  float n = rand2(ivec2(floor(row)), seed + 31u);
  vec2 q = (fract(row) - 0.5) * vec2(32.0, 26.0) + (n - 0.5) * vec2(9.0, 4.0);
  float pine = min(max(abs(q.x) - (q.y + 10.0) * 0.45, q.y - 2.0),
                   max(abs(q.x) - (q.y + 6.0) * 0.50, q.y - 7.0));
  pine = min(pine, max(abs(q.x) - 1.1, abs(q.y - 7.0) - 3.0));
  float cover = (1.0 - smoothstep(0.0, aa, pine)) * forest * step(0.25, n);
  vec3 tree = mix(vec3(0.031, 0.094, 0.068), vec3(0.131, 0.218, 0.093), step(q.x, -0.7));
  ink = mix(ink, tree, 0.83 * cover);

  vec2 ridge = p / vec2(71.0, 50.0);
  ridge.x += 0.5 * mod(floor(ridge.y), 2.0);
  float j = rand2(ivec2(floor(ridge)), seed + 71u);
  vec2 peak = (fract(ridge) - 0.5) * vec2(71.0, 50.0) + (j - 0.5) * vec2(8.0, 6.0);
  float slope = abs(peak.x) * 1.42 - (peak.y + 21.0);
  float tri = max(slope, peak.y - 17.0);
  float face = 1.0 - smoothstep(-0.5, 0.5 + aa, tri);
  float ice = 1.0 - smoothstep(-8.0, -5.0, peak.y + 2.8 * sin(peak.x * 0.67));
  float shadow = smoothstep(-1.0, 1.3, peak.x + 0.24 * peak.y);
  vec3 stone = mix(vec3(0.52, 0.48, 0.37), vec3(0.105, 0.15, 0.18), shadow);
  stone = mix(stone, vec3(0.95, 0.92, 0.77) - 0.26 * shadow, ice);
  stone *= 1.0 - 0.38 * stripe(slope, 0.8, aa);
  return mix(ink, stone, snow * face * (0.55 + 0.42 * j));
}

vec3 terrain(vec2 p, vec3 paper, float aa, uint seed) {
  vec2 uv = p / vec2(1920.0, 1080.0);
  float relief = fbm(p * 0.004, seed) - 0.5;
  float detail = vnoise(p * 0.031, seed + 101u) - 0.5;
  float rough = 0.33 * relief + 0.037 * detail;
  // 西部河谷、中部双河汇流、东部矿区和北坡冰脊，岸外另有群岛。
  float land = hill(uv - vec2(0.50, 0.45), vec2(0.57, 0.53));
  land = max(land, hill(uv - vec2(0.17, 0.71), vec2(0.21, 0.24)));
  land = max(land, hill(uv - vec2(1.07, 0.63), vec2(0.095, 0.16)));
  land = max(land, hill(uv - vec2(0.90, 0.80), vec2(0.14, 0.08)));
  land += rough;
  float river = abs(uv.x - 0.49 - 0.040 * sin(uv.y * 12.0 + 0.55) - 0.059 * relief);
  float branch = abs(uv.y - 0.53 - 0.11 * sin(uv.x * 7.5) - 0.072 * relief);
  float riverbank = min(river - (0.006 + 0.009 * uv.y), max(branch - 0.009, uv.x - 0.49));
  float lake = -hill(uv - vec2(0.44, 0.73), vec2(0.116, 0.069)) + 0.66 * relief;
  float coast = min(land * 540.0, min(1250.0 * riverbank, 87.0 * lake));
  float inland = smoothstep(-aa, aa, coast);
  float high = hill(uv - vec2(0.82, 0.22), vec2(0.29, 0.35)) + 0.94 * relief;
  float mesa = hill(uv - vec2(0.71, 0.53), vec2(0.25, 0.23)) + 0.63 * relief;
  float grove = hill(uv - vec2(0.26, 0.48), vec2(0.26, 0.41)) + 1.16 * relief;
  float snow = smoothstep(0.04, 0.51, high);
  float forest = smoothstep(0.12, 0.52, grove);
  vec3 ground = mix(paper * vec3(0.85,0.94,0.72), vec3(0.20,0.30,0.13), forest);
  ground = mix(ground, vec3(0.59,0.24,0.11), smoothstep(-0.04, 0.53, mesa));
  ground = mix(ground, vec3(0.51,0.62,0.62), snow);
  float level = land * 3.5 + 4.8 * relief + 4.0 * max(max(mesa, high), 0.0);
  float contour = stripe(fract(level) - 0.5, 0.009, max(0.012, fwidth(level) * 0.55));
  ground *= 0.97 + 0.31 * relief + 0.051 * detail - 0.14 * contour;
  ground = landmarks(ground, p, forest, snow, aa, seed);
  ground = mix(paper * 1.1, ground, smoothstep(1.0, 19.0, coast));

  // 水深带、等深线、间断波纹与一圈深色的岸线墨迹。
  vec3 water = mix(uWater * 0.66, uWater * 1.6, exp(min(0.0, coast * 0.018)));
  float breaker = stripe(coast + 6.0, 0.65, aa) + 0.54 * stripe(coast + 12.0, 0.65, aa);
  vec2 wave = p / vec2(66.0, 18.0);
  float waveSeed = rand2(ivec2(floor(wave)), seed + 23u);
  vec2 local = (fract(wave) - 0.5) * vec2(66.0, 18.0);
  float foam = stripe(local.y + 2.0 * sin(local.x * 0.31) + waveSeed * 4.0, 0.6, aa);
  foam *= step(0.64, waveSeed) * (1.0 - smoothstep(6.0, 20.0, abs(local.x)));
  water = mix(water, paper, min(0.65, 0.39 * breaker + 0.26 * foam));
  vec3 color = mix(water, ground, inland) * (1.0 - 0.52 * stripe(coast, 0.84, aa));
  vec2 grid = abs(mod(p + 90.0, 180.0) - 90.0);
  return color * (1.0 - 0.072 * stripe(min(grid.x, grid.y), 0.54, aa));
}

void main() {
  vec2 screen = (vUv - 0.5) * uStage;
  vec2 p = uCenter + vec2(screen.x, -screen.y) / uZoom;
  uint seed = uint(uSeed);
  float aa = max(0.25, fwidth(p.y));
  float grain = rand2(ivec2(floor(p * 0.65)), seed + 17u) - 0.5;
  float fiber = vnoise(p * vec2(0.034, 0.28), seed + 87u) - 0.5;
  float tooth = 1.0 + 0.088 * grain + 0.061 * fiber;
  vec3 paper = uPaper * tooth;
  vec3 ink;
  if (uCustom) {
    vec2 uv = p / uWorld;
    uv.y = 1.0 - uv.y;
    vec2 st = frameInset(uImage, uRep, uv);
    vec2 dx = dFdx(uv) * uRep;
    vec2 dy = dFdy(uv) * uRep;
    vec4 sampleA = textureGrad(uImage, uOff + st * uRep, dx, dy);
    vec4 sampleB = textureGrad(uImage, uNext + st * uRep, dx, dy);
    vec4 source = mix(sampleA, sampleB, uMix);
    vec2 border = min(uv, 1.0 - uv) * uWorld;
    float alpha = smoothstep(-aa, aa, min(border.x, border.y)) * source.a;
    ink = mix(paper, source.rgb, alpha);
  } else {
    ink = terrain(p, paper, aa, seed) * tooth;
  }
  // 折痕固定在纸面上，卷边固定在屏幕上。满开阶段显式写满 alpha，包括用户图的透明区。
  float crease = mod(p.x + 192.0, 384.0) - 192.0;
  float fold = 1.0 - 0.092 * exp(-abs(crease) * 0.071) + 0.064 * exp(-abs(crease - 4.0) * 0.24);
  float rim = smoothstep(0.39, 0.73, length(vUv - 0.5));
  ink *= fold * (1.0 - rim * 0.29);
  float edge = (uStage.x * 0.5 + 64.0) * uOpen - abs(screen.x);
  float roll = 1.0 - smoothstep(0.0, 39.0, edge);
  ink = mix(ink, paper * (0.48 + 0.76 * sin(clamp(edge / 39.0, 0.0, 1.0) * 3.141593)), roll);
  ink *= 1.0 - 0.42 * stripe(edge - 4.0, 1.5, 0.94);
  float alpha = uOpen >= 1.0 ? 1.0 : smoothstep(0.0, 3.0, edge);
  gl_FragColor = vec4(ink, alpha);
}
`;

export function atlas(ctx: SetupContext, layout: MapLayout, image: Texture | null) {
  const { stage, params, THREE } = ctx;
  const animation = animatedFrame(ctx, image);
  const w = stage.width + 8;
  const h = stage.height + 8;
  const uniforms = {
    uStage: { value: new THREE.Vector2(w, h) },
    uWorld: { value: new THREE.Vector2(layout.trip.size.width, layout.trip.size.height) },
    uCenter: { value: new THREE.Vector2() }, uZoom: { value: 1 }, uOpen: { value: 0 },
    uPaper: { value: linearColor(ctx, params.paperColor, '#D9B77A') },
    uWater: { value: linearColor(ctx, params.waterColor, '#39777C') },
    uImage: { value: image }, uCustom: { value: image !== null },
    uSeed: { value: shaderSeed(params.seed) },
    uOff: animation.off, uNext: animation.next, uRep: animation.rep, uMix: animation.mix,
  };
  const sheet = shaderQuad(ctx, { width: w, height: h, fragment: PAPER, uniforms, renderOrder: -100 });
  sheet.mesh.position.z = -800;
  sheet.material.depthTest = true;
  return {
    object: sheet.mesh,
    update(t: number, view: MapView, frame: TravelFrame) {
      animation.update(t);
      uniforms.uCenter.value.set(view.x, view.y);
      uniforms.uZoom.value = view.zoom;
      uniforms.uOpen.value = frame.open;
    },
    dispose: sheet.dispose,
  };
}
