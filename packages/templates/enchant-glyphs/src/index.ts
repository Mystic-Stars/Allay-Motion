// 056 附魔 allay.builtin.enchant-glyphs（docs/templates/enchant-glyphs.md）。叠加层。
// 附魔台的银河字母（particle/sga_a…z）从四周飞向中央的物品，物品蒙上两层滚动的附魔光效，下方出现附魔名。
// 字母照游戏的附魔台粒子的闭式飞（_lib/particle-sprites，每颗出生时挑一个字母）；物品和光效画在一块着色器四边形里：
// 物品的像素是不透明的，游戏里加法叠上去的光效在不透明的像素上可以照实画（颜色相加、钳到 1）。
// 只用公开的模板接口：THREE 从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fadeInOut } from '../../_lib/src/fade';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { cuePosition, FALLBACK_SQUARE, spriteFrames, spriteParticles } from '../../_lib/src/particle-sprites';
import { GLSL_COMMON, optionalTexture, shaderQuad } from '../../_lib/src/shader-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { enchantLabel, glintLevel, glyphSource } from './layout';

const ITEM = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D uItem;
uniform float uHasItem;
uniform sampler2D uGlint;
uniform float uHasGlint;
uniform float uGlintLevel;
uniform float uTime;
uniform float uSpeed;
uniform float uOpacity;
varying vec2 vUv;
vec3 glintLayer(vec2 p) {
  if (uHasGlint > 0.5) return bilerpRepeat(uGlint, p).rgb;
  // 没有光效贴图：紫色的细斜纹
  float s = pow(0.5 + 0.5 * sin(p.x * 40.0 + vnoise(p * 4.0, 5u) * 3.0), 8.0);
  return vec3(0.5, 0.25, 0.8) * s * 0.35;
}
void main() {
  vec4 c;
  if (uHasItem > 0.5) {
    c = texture2D(uItem, vUv);
  } else {
    // 没有物品贴图：一块灰色的方块，光效照样盖在上面
    vec2 d = abs(vUv - 0.5);
    c = vec4(vec3(0.42), step(max(d.x, d.y), 0.38));
  }
  if (c.a < 0.01) discard;
  // 两层光效：角度不同、滚动的方向和快慢不同（游戏里的两层，凭记忆）
  vec2 a = rot2(radians(-50.0)) * vUv * 0.5 + vec2(uTime * uSpeed / 3.0, 0.0);
  vec2 b = rot2(radians(10.0)) * vUv * 0.5 + vec2(-uTime * uSpeed / 4.875, 0.0);
  vec3 g = (glintLayer(a) + glintLayer(b)) * uGlintLevel;
  gl_FragColor = vec4(min(c.rgb + g, vec3(1.0)), c.a * uOpacity);
}
`;

const MOTION = /* glsl */ `
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
uniform float uDip;
uniform float uFade;
bool particle(out Particle p) {
  float s = uTime - aA.z;
  if (s < 0.0 || s > aA.w) return false;
  float f = s / aA.w;
  // 游戏的附魔台字母：从出生点匀速飞回物品，快到时往下沉（layout.ts 的 glyphOffset）
  float k = 1.0 - f;
  float f4 = f * f * f * f;
  p.pos = aA.xy + vec2(aB.x * k, aB.y * k - uDip * f4);
  p.size = aB.z;
  p.frame = aB.w;
  p.tint = aC.rgb;
  p.alpha = min(1.0, f / 0.1) * uFade;
  return true;
}
`;

const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const short = Math.min(stage.width, stage.height);
    const inDuration = num(params.inDuration, 1.6);
    const win = overlayWindows(stage.fps, inDuration, num(params.hold, 1.6), num(params.outDuration, 0.4));
    const inLen = win.in.end - win.in.start;
    const itemSize = num(params.itemSize, 0.26) * short;
    const itemY = short * 0.05;

    // 物品：先试物品贴图（自己画，光效盖在它的像素上）；没有时用物品句柄（方块等，不带光效）；都没有时是灰色方块
    const itemId = str(params.item, 'minecraft:diamond_sword');
    const path = itemId.includes(':') ? itemId.slice(itemId.indexOf(':') + 1) : itemId;
    const itemTex = await optionalTexture(ctx, [`minecraft:item/${path}`]);
    const handle = itemTex ? null : await ctx.resources.item(itemId, { optional: true });
    const glintTex = await optionalTexture(ctx, ['minecraft:misc/enchanted_glint_item']);
    const iu = {
      uItem: { value: itemTex },
      uHasItem: { value: itemTex ? 1 : 0 },
      uGlint: { value: glintTex },
      uHasGlint: { value: glintTex ? 1 : 0 },
      uGlintLevel: { value: 0 },
      uTime: { value: 0 },
      uSpeed: { value: num(params.glintSpeed, 1) },
      uOpacity: { value: 0 },
    };
    const itemQuad = handle ? null : shaderQuad(ctx, { fragment: ITEM, uniforms: iu, width: itemSize, height: itemSize, renderOrder: 1 });
    itemQuad?.mesh.position.set(0, itemY, 0);
    const itemObj = handle ? handle.single({ view: 'gui' }) : null;
    if (itemObj) {
      itemObj.scale.setScalar(itemSize);
      itemObj.position.set(0, itemY, 0);
      itemObj.renderOrder = 1;
      ctx.scene.add(itemObj);
    }
    const glintStrength = num(params.glint, 1);

    // 字母
    const frames = await spriteFrames(ctx, LETTERS.map((l) => `minecraft:particle/sga_${l}`));
    const count = Math.max(0, Math.round(num(params.glyphs, 90)));
    const aA = new Float32Array(count * 4);
    const aB = new Float32Array(count * 4);
    const aC = new Float32Array(count * 4);
    const rng = ctx.random('glyphs');
    const glyphSize = num(params.glyphSize, 0.03) * short;
    const inner = itemSize * 1.2;
    const outer = Math.min(short * 0.48, itemSize * 2);
    for (let i = 0; i < count; i++) {
      // 到达的时刻：七成在进入阶段的后半段，三成在停留阶段里；寿命照游戏 1.5–2 秒，出生不早于进入的开始
      const late = rng.next() < 0.7;
      const arrive = late ? win.in.start + inLen * (0.45 + 0.55 * rng.next()) : win.in.end + (win.out.start - win.in.end) * 0.85 * rng.next();
      const life = Math.max(0.2, Math.min(1.5 + 0.5 * rng.next(), arrive - win.in.start));
      const [dx, dy] = glyphSource(rng.next(), rng.next(), rng.next(), inner, outer);
      // 字母落进物品的中间一带，不是一个点
      const tx = (rng.next() - 0.5) * itemSize * 0.4;
      const ty = itemY + (rng.next() - 0.3) * itemSize * 0.4;
      aA.set([tx, ty, arrive - life, life], i * 4);
      aB.set([dx, dy, glyphSize * (0.7 + 0.6 * rng.next()), Math.floor(rng.next() * 26)], i * 4);
      // 颜色：亮度 0.4–1.0，(0.9b, 0.9b, b)，略偏蓝（凭记忆）；没有贴图时也是这个颜色
      const b = 0.6 + 0.4 * rng.next();
      const c = new THREE.Color().setRGB(0.9 * b, 0.9 * b, b, THREE.SRGBColorSpace);
      aC.set([c.r, c.g, c.b, 0], i * 4);
    }
    const fade = { value: 1 };
    const glyphs =
      count > 0
        ? spriteParticles(ctx, {
            count,
            attributes: { aA: { size: 4, data: aA }, aB: { size: 4, data: aB }, aC: { size: 4, data: aC } },
            motion: MOTION,
            frames,
            fallback: FALLBACK_SQUARE,
            uniforms: { uDip: { value: itemSize * 0.35 }, uFade: fade },
            renderOrder: 2,
          })
        : null;

    // 附魔名
    const label = enchantLabel(str(params.enchantment, ''), num(params.level, 5));
    const textSize = num(params.textScale, 0.005) * short;
    const text =
      label === ''
        ? null
        : ctx.text.create({ text: label, size: textSize, color: rgbOf(params.textColor, '#AAAAAA'), align: 'center', font: fontOf(params.font), maxWidth: stage.width * 0.9 });
    if (text) {
      text.object.position.set(0, itemY - itemSize / 2 - textSize * 9, 0);
      text.object.renderOrder = 3;
      ctx.scene.add(text.object);
    }

    const volume = num(params.volume, 0.7);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start + inLen * 0.5, { gain: volume, position: cuePosition(stage, 0, itemY) });

    const textWin = { start: win.in.end - Math.min(0.3, inLen * 0.3), end: win.in.end };
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const env = fadeInOut(t, win);
        const p = progress(t, win.in);
        const level = glintLevel(p, Math.max(0, t - win.in.end)) * glintStrength * (1 - progress(t, win.out));
        iu.uGlintLevel.value = level;
        iu.uTime.value = t;
        // 物品在进入的前 25% 淡入
        const itemA = Math.min(1, p / 0.25) * (1 - progress(t, win.out));
        iu.uOpacity.value = itemA;
        if (itemQuad) itemQuad.mesh.visible = itemA > 0;
        if (itemObj) {
          itemObj.visible = itemA > 0;
          // 物品句柄的不透明度不能逐帧改（公开接口没有），只能显隐：淡入淡出时用缩放代替
          itemObj.scale.setScalar(itemSize * (0.6 + 0.4 * itemA));
        }
        fade.value = 1 - progress(t, win.out);
        glyphs?.setTime(t);
        if (text) {
          const a = progress(t, textWin) * env;
          text.setOpacity(a);
          text.object.visible = a > 0;
        }
      },
      dispose() {
        itemQuad?.dispose();
        glyphs?.dispose();
      },
    };
  },
};

export default template;
