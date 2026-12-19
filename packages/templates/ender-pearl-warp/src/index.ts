// 019 末影珍珠传送 allay.builtin.ender-pearl-warp（docs/templates/ender-pearl-warp.md）。转场。
// 进入：末影珍珠沿抛物线飞进来，落点炸开紫色的传送门粒子，紫色的像素格从落点一格格冒出来、越聚越密，剪辑点铺满整个画面。
// 退出：像素格从离出现点最远的地方开始消失，幕布向出现点收拢；传送门粒子照游戏的式子向出现点收回去。
// 粒子在顶点着色器里按 t 的闭式算（_lib/particle-sprites）；幕布是一块着色器四边形，每格的阈值是到落点、出现点的距离加随机。
// 只用公开的模板接口：THREE 从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { cuePosition, FALLBACK_SQUARE, numberedIds, spriteFrames, spriteParticles } from '../../_lib/src/particle-sprites';
import { fitLife } from '../../_lib/src/shader-particles';
import { frameStep, framesPerStep, GLSL_COMMON, shaderQuad, shaderSeed } from '../../_lib/src/shader-kit';
import { eased, transitionWindows } from '../../_lib/src/timing';
import { BAND, farthestCorner, LAND_AT, pearlAt, portalShade } from './layout';

const CURTAIN = /* glsl */ `
${GLSL_COMMON}
uniform vec2 uLand;
uniform vec2 uAppear;
uniform float uMaxIn;
uniform float uMaxOut;
uniform float uCell;
uniform float uCovIn;
uniform float uCovOut;
uniform float uBand;
uniform vec3 uColor;
uniform float uSeed;
uniform float uStep;
varying vec2 vPos;
void main() {
  ivec2 cell = ivec2(floor(vPos / uCell));
  vec2 center = (vec2(cell) + 0.5) * uCell;
  uint seed = uint(uSeed);
  // layout.ts 的 thresholdIn / thresholdOut / cellScale
  float thrIn = min(1.0, distance(center, uLand) / uMaxIn) * 0.8 + rand2(cell, seed) * 0.2;
  float thrOut = (1.0 - min(1.0, distance(center, uAppear) / uMaxOut)) * 0.8 + rand2(cell, seed + 7u) * 0.2;
  float grow = uCovIn >= 1.0 + uBand ? 1.0 : clamp((uCovIn - thrIn) / uBand, 0.0, 1.0);
  float keep = 1.0 - clamp((uCovOut - thrOut) / uBand, 0.0, 1.0);
  float s = grow * keep;
  if (s <= 0.0) discard;
  // 一格从中心往外长成整格（像素“啪”地冒出来）；整格时没有缝
  vec2 f = abs(fract(vPos / uCell) - 0.5);
  if (s < 1.0 && max(f.x, f.y) > s * 0.5) discard;
  // 每格的深浅照传送门粒子的颜色（亮度 0.4–1.0），四分之一随时间闪
  float b = 0.4 + 0.6 * mix(rand2(cell, seed + 13u), rand2(cell, seed + 29u + uint(uStep)), 0.25);
  gl_FragColor = vec4(uColor * b, 1.0);
}
`;

const MOTION = /* glsl */ `
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
uniform float uDrop;
bool particle(out Particle p) {
  float s = uTime - aA.z;
  if (s < 0.0 || s > aA.w) return false;
  float f = s / aA.w;
  vec2 off;
  if (aC.w < 0.5) {
    // 向外散开（反向的传送门粒子）：很快冲出去、慢慢停下，越飞越小
    float g = 1.0 - f;
    off = aB.xy * (1.0 - g * g);
    p.size = aB.z * (1.0 - 0.5 * f);
  } else {
    // 游戏的传送门粒子：先略往外，再收回中心，同时落下（layout.ts 的 portalOffset、portalSize）
    float k = 1.0 - (2.0 * f * f - f);
    off = vec2(aB.x * k, aB.y * k + uDrop * (1.0 - f));
    float g = 1.0 - f;
    p.size = aB.z * (1.0 - g * g);
  }
  p.pos = aA.xy + off;
  p.frame = aB.w;
  p.tint = aC.rgb;
  return true;
}
`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const short = Math.min(W, H);
    const win = transitionWindows(stage.fps, num(params.inDuration, 1), num(params.hold, 0.2), num(params.outDuration, 0.8));
    const ease = ctx.ease.from(params.easing);
    const showPearl = bool(params.pearl, true);
    const inLen = win.in.end - win.in.start;
    // 不投掷时，幕布、粒子和第一次传送声都从首帧余量结束时开始。
    const land = showPearl ? win.in.start + LAND_AT * inLen : win.in.start;
    const spread = { start: land, end: win.in.end };
    const at = (x: number, y: number): [number, number] => [(x - 0.5) * W, (y - 0.5) * H];
    const landP = at(num(params.landX, 0.6), num(params.landY, 0.4));
    const appearP = at(num(params.appearX, 0.5), num(params.appearY, 0.5));
    const cell = Math.max(4, num(params.cellSize, 0.03) * short);
    const maxIn = farthestCorner(landP[0], landP[1], W / 2, H / 2);
    const maxOut = farthestCorner(appearP[0], appearP[1], W / 2, H / 2);
    const hex = rgbOf(params.particleColor, '#E64DFF');
    const base = new THREE.Color(hex);
    // 参数颜色的 sRGB 分量（游戏在 sRGB 上乘亮度）
    const baseSrgb = { r: Number.parseInt(hex.slice(1, 3), 16) / 255, g: Number.parseInt(hex.slice(3, 5), 16) / 255, b: Number.parseInt(hex.slice(5, 7), 16) / 255 };

    // 幕布
    const cu = {
      uLand: { value: new THREE.Vector2(landP[0], landP[1]) },
      uAppear: { value: new THREE.Vector2(appearP[0], appearP[1]) },
      uMaxIn: { value: maxIn },
      uMaxOut: { value: maxOut },
      uCell: { value: cell },
      uCovIn: { value: 0 },
      uCovOut: { value: 0 },
      uBand: { value: BAND },
      uColor: { value: base },
      uSeed: { value: shaderSeed(params.seed) },
      uStep: { value: 0 },
    };
    const curtain = shaderQuad(ctx, { fragment: CURTAIN, uniforms: cu, renderOrder: 0 });
    const stepFrames = framesPerStep(0.1, stage.fps);

    // 粒子：generic_0…7，每颗出生时随机挑一张（游戏的传送门粒子是 pickSprite）
    const frames = await spriteFrames(ctx, numberedIds('generic_', 8));
    const density = Math.max(0, Math.round(num(params.density, 240)));
    const nOut = density;
    const nLand = 32;
    const nBack = Math.round(density / 2);
    const count = nOut + nLand + nBack;
    const aA = new Float32Array(count * 4);
    const aB = new Float32Array(count * 4);
    const aC = new Float32Array(count * 4);
    const rng = ctx.random('portal');
    const psize = cell * 1.1;
    const shade = (i: number, mode: number) => {
      // 颜色照游戏在 sRGB 上乘亮度，再换成线性
      const b = portalShade(rng.next());
      const c = new THREE.Color().setRGB(baseSrgb.r * b, baseSrgb.g * b, baseSrgb.b * b, THREE.SRGBColorSpace);
      aC.set([c.r, c.g, c.b, mode], i * 4);
    };
    // 幕布的前沿在时刻 T 离落点多远（覆盖率走到阈值的地方）
    const frontAt = (T: number) => (Math.max(0, eased(T, spread, ease) * (1 + BAND) - 0.1) / 0.8) * maxIn;
    let i = 0;
    for (let k = 0; k < nOut; k++, i++) {
      // 越来越密：出生时刻按 √r 排，后面多
      const birth = land + Math.sqrt(rng.next()) * (win.in.end - land) * 0.9;
      const f = fitLife(birth, 0.35 + 0.3 * rng.next(), land, win.out.end);
      const a = rng.next() * Math.PI * 2;
      const d = Math.max(cell * 2, frontAt(f.birth + f.life) * (0.6 + 0.5 * rng.next()));
      aA.set([landP[0], landP[1], f.birth, f.life], i * 4);
      aB.set([Math.cos(a) * d, Math.sin(a) * d, psize * (0.7 + 0.6 * rng.next()), Math.floor(rng.next() * 8)], i * 4);
      shade(i, 0);
    }
    for (let k = 0; k < nLand; k++, i++) {
      // 落地时游戏里的 32 颗传送门粒子：在落点周围散开再收回来
      const f = fitLife(land + rng.next() * 0.05, 0.8 + 0.3 * rng.next(), land, win.out.end);
      const gx = (rng.next() + rng.next() + rng.next() - 1.5) * cell * 3;
      const gy = (rng.next() + rng.next() + rng.next() - 1.5) * cell * 3 + rng.next() * cell * 2;
      aA.set([landP[0], landP[1], f.birth, f.life], i * 4);
      aB.set([gx, gy, psize, Math.floor(rng.next() * 8)], i * 4);
      shade(i, 1);
    }
    for (let k = 0; k < nBack; k++, i++) {
      // 退出：从还剩着的幕布里冒出来，收回到出现点
      const u = rng.next();
      const birth = win.out.start + u * (win.out.end - win.out.start) * 0.7;
      const f = fitLife(birth, 0.4 + 0.4 * rng.next(), win.out.start, win.out.end);
      const remain = Math.max(0.05, 1 - eased(birth, win.out, ease) * (1 + BAND)) * maxOut;
      const a = rng.next() * Math.PI * 2;
      const d = Math.sqrt(rng.next()) * remain;
      aA.set([appearP[0], appearP[1], f.birth, f.life], i * 4);
      aB.set([Math.cos(a) * d, Math.sin(a) * d, psize * (0.8 + 0.5 * rng.next()), Math.floor(rng.next() * 8)], i * 4);
      shade(i, 1);
    }
    const particles =
      count > 0
        ? spriteParticles(ctx, {
            count,
            attributes: { aA: { size: 4, data: aA }, aB: { size: 4, data: aB }, aC: { size: 4, data: aC } },
            motion: MOTION,
            frames,
            fallback: FALLBACK_SQUARE,
            uniforms: { uDrop: { value: cell * 1.5 } },
            renderOrder: 1,
          })
        : null;

    // 珍珠：物品句柄的界面画法（正对镜头的平面物品）；没有素材时是一颗深青色的圆
    const pearlSize = num(params.pearlSize, 0.08) * short;
    const from: [number, number] = (() => {
      const side = str(params.throwFrom, 'left');
      if (side === 'right') return [W * 0.5 + pearlSize, -H * 0.3];
      if (side === 'below') return [landP[0] * 0.3, -H * 0.5 - pearlSize];
      return [-W * 0.5 - pearlSize, -H * 0.3];
    })();
    const arc = Math.max(0, Math.max(from[1], landP[1]) - Math.min(from[1], landP[1])) * 0.5 + H * 0.25;
    let pearl: InstanceType<typeof THREE.Object3D> | null = null;
    let pearlGeo: InstanceType<typeof THREE.CircleGeometry> | null = null;
    let pearlMat: InstanceType<typeof THREE.MeshBasicMaterial> | null = null;
    if (showPearl) {
      const item = await ctx.resources.item('minecraft:ender_pearl', { optional: true });
      if (item) {
        pearl = item.single({ view: 'gui' });
      } else {
        pearlGeo = new THREE.CircleGeometry(0.4, 24);
        pearlMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#15594D'), transparent: true, depthTest: false, depthWrite: false });
        pearl = new THREE.Mesh(pearlGeo, pearlMat);
      }
      pearl.scale.setScalar(pearlSize);
      pearl.renderOrder = 2;
      pearl.visible = false;
      ctx.scene.add(pearl);
    }

    const volume = num(params.volume, 0.8);
    if (showPearl) ctx.audio.cue(typeof params.throwSound === 'string' ? params.throwSound : null, win.in.start, { gain: volume, position: cuePosition(stage, from[0], from[1]) });
    const teleport = typeof params.teleportSound === 'string' ? params.teleportSound : null;
    ctx.audio.cue(teleport, land, { gain: volume, position: cuePosition(stage, landP[0], landP[1]) });
    ctx.audio.cue(teleport, win.out.start, { gain: volume, position: cuePosition(stage, appearP[0], appearP[1]) });

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        cu.uCovIn.value = eased(t, spread, ease) * (1 + BAND);
        cu.uCovOut.value = eased(t, win.out, ease) * (1 + BAND);
        cu.uStep.value = frameStep(t, stage.fps, stepFrames);
        curtain.mesh.visible = t > land && cu.uCovOut.value < 1 + BAND;
        particles?.setTime(t);
        if (pearl) {
          const flying = t > win.in.start && t < land;
          pearl.visible = flying;
          if (flying) {
            const p = pearlAt((t - win.in.start) / (land - win.in.start), from, landP, arc);
            pearl.position.set(p[0], p[1], 0);
          }
        }
      },
      dispose() {
        curtain.dispose();
        particles?.dispose();
        pearlGeo?.dispose();
        pearlMat?.dispose();
      },
    };
  },
};

export default template;
