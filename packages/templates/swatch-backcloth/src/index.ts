// C157 布景换幕。透明图片只改变幕布的颜色，满幕时着色器逐像素写入 alpha = 1。
import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { GLSL_FRAME, animatedFrame, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { transitionClock } from '../../_lib/src/transition-clock';
import { boardPose, boardVisible, CUT, exposureBand, SEG } from './layout';

const fragment = /* glsl */ `
${GLSL_FRAME}
varying vec2 vUv;
uniform vec2 uStage, uOff, uNext, uRep;
uniform float uGrainY, uEdge, uRight, uGrainRight, uSlope, uZoom, uPeriod, uMix, uSeam, uUnit;
uniform bool uPhoto, uLoaded, uFull, uSlide, uSpruce;
uniform vec2 uBand, uTravel;
uniform vec3 uBacking;
uniform sampler2D uMap;
void main() {
  vec2 top = vec2(vUv.x, 1.0 - vUv.y);
  float row = top.y - (top.x - 0.5) * uSlope;
  float coverage = 1., fade = 0.;
  if (!uFull) {
    if (uBand.y > uBand.x) {
      float pos = uSlide ? top.x * 640. : row * 360.;
      coverage = clamp((uBand.y - pos) / (uBand.y - uBand.x), 0., 1.);
      if (coverage <= 0.) discard;
      fade = clamp((pos - uTravel.x) / max(.001, uTravel.y - uTravel.x), 0., 1.);
    } else if (top.x >= uRight || row >= uEdge) discard;
  }
  vec2 p = (top - vec2(uGrainRight - 0.5, uGrainY + 0.5)) * uStage;
  float k = uSlope * uStage.y / uStage.x;
  p = mat2(1.0, -k, k, 1.0) * p * inversesqrt(1.0 + k*k) / uZoom;
  // 两片布共用整图坐标，中央只叠加压缝阴影，不重置采样相位。
  vec2 threads = floor(p / max(1., uUnit * 2.));
  float weave = mod(threads.x + threads.y, 2.);
  float stitch = mod(floor(threads.y / 2.) + floor(threads.x / 3.), 2.);
  vec3 rgb = uBacking * (0.84 + 0.2 * weave + 0.12 * stitch);
  if (uLoaded) {
    vec4 tex;
    if (uPhoto) {
      vec2 size = vec2(textureSize(uMap, 0));
      float fit = max(uStage.x / size.x, uStage.y / size.y);
      tex = texture2D(uMap, 0.5 + vec2(p.x, -p.y) / (fit * size));
    } else {
      // 参考的最右一片木板在平铺交界处向左合拢，校正局限在平铺坐标内。
      vec2 uv = vec2(p.x, -p.y) / uPeriod + vec2(0.374, -0.195);
      if (uSpruce) uv.x += (1.67 / 223.) * step(1., uv.x);
      tex = tileFrameMix(uMap, uOff, uNext, uRep, uMix, uv);
      if (uSpruce) {
        // 只校准原版云杉的中间调，替换的平铺贴图保留自己的配色和连续相位。
        tex.rgb *= vec3(0.916, 0.94, 1.0);
        float mid = smoothstep(.1,.143,tex.r)*(1.-smoothstep(.143,.19,tex.r));
        tex.rgb += mid*vec3(.0057,.0022,.00065);
        tex.g *= mix(.974, 1., smoothstep(.082,.095,tex.g));
        tex.r -= .0032 * smoothstep(.17, .177, tex.r);
        // 原片快速移动的木边饱和度降低，保留绿色亮度。只调整木板，替图不参与。
        tex.r = mix(tex.r, tex.g, .56 * sqrt(fade));
        tex.b = mix(tex.b, tex.g, .55 * smoothstep(0., .36, fade));
      }
    }
    rgb = mix(rgb, tex.rgb, tex.a);
  }
  if (abs(p.x) < uSeam * 0.5) {
    float seam = p.x < 0. ? 0.65 : 1.23;
    rgb *= mix(1., seam, uLoaded && !uPhoto ? 0.32 : 1.);
  }
  gl_FragColor = vec4(rgb, coverage);
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const clock = transitionClock(ctx, SEG, CUT);
    const photo = str(params.image, '').trim();
    const id = photo || str(params.planks, '').trim();
    const texture = id ? await ctx.resources.texture(id, { optional: true }) : null;
    const frame = animatedFrame(ctx, texture);
    const tilt = num(params.offset, 28);
    const u = {
      uBand: { value: new ctx.THREE.Vector2() }, uTravel: { value: new ctx.THREE.Vector2() },
      uSlide: { value: false }, uSpruce: { value: !photo && id === 'minecraft:block/spruce_planks' },
      uGrainY: { value: 0 }, uEdge: { value: 0 }, uRight: { value: 1 }, uGrainRight: { value: 1 }, uSlope: { value: 0 }, uZoom: { value: 1 }, uFull: { value: false },
      uBacking: { value: linearColor(ctx, params.weave, '#6E5231') }, uPhoto: { value: !!photo },
      uMap: { value: texture }, uLoaded: { value: !!texture }, uOff: frame.off, uNext: frame.next, uRep: frame.rep, uMix: frame.mix,
      uUnit: { value: Math.min(stage.width / 640, stage.height / 360) },
      uSeam: { value: num(params.seam, 0) * Math.min(stage.width / 640, stage.height / 360) },
      uPeriod: { value: num(params.tile, 223) * stage.height / 360 },
    };
    const sheet = shaderQuad(ctx, { fragment, uniforms: u });
    clock.cue(32);
    clock.cue(58, 'settleSound', 'settleVolume');
    clock.cue(96, 'settleSound', 'settleVolume');
    clock.cue(335, 'exitSound', 'exitVolume');
    return {
      duration: clock.duration, cutTime: clock.cutTime,
      update(t) {
        const { f, visible, full } = clock.sample(t);
        const center = Math.round(t * stage.fps) / stage.fps;
        const frameAtCenter = clock.sample(center).f;
        sheet.mesh.visible = visible && (full || boardVisible(frameAtCenter));
        const p = boardPose(f, tilt);
        const band = !full && params.motionBlur !== false
          ? exposureBand(f, frameAtCenter, clock.sample(t + .5 / stage.fps).f - clock.sample(t - .5 / stage.fps).f)
          : null;
        u.uSlide.value = band?.slide ?? false;
        u.uBand.value.set(band?.low ?? 0, band?.high ?? 0);
        u.uTravel.value.set(band?.start ?? 0, band?.end ?? 0);
        u.uFull.value = full;
        u.uEdge.value = p.edge / 360;
        u.uGrainY.value = p.grainY / 360;
        u.uRight.value = p.right / 640;
        u.uGrainRight.value = p.grainRight / 640;
        u.uSlope.value = p.slope * 640 / 360;
        u.uZoom.value = p.zoom;
        frame.update(t);
      },
      dispose: sheet.dispose,
    };
  },
};
export default template;
