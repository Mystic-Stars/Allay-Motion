// 029 图腾激活 allay.builtin.totem-pop（docs/templates/totem-pop.md）。叠加层，没有剪辑点。
// 还原游戏的物品激活动画（GameRenderer 的 displayItemActivation，40 刻）：物品在镜头前放大、绕竖轴转、偏到一边再回来、缩回；
// 同时玩家身边喷出黄绿色的图腾粒子（第一人称看过去：从画面下方中间喷出来、飞过镜头、慢慢往下飘）。
// 只用公开的模板接口；曲线、时间窗、粒子的闭式运动在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { firstTexture, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { fitLife, particleBatch } from '../../_lib/src/shader-particles';
import { progress } from '../../_lib/src/timing';
import {
  ACCENT_SHARE,
  activationPose,
  BASE_SIZE,
  clampCenter,
  DRAG,
  EMIT_TICKS,
  EYE_DROP,
  FOV,
  GRAVITY,
  guiUnit,
  LIFE_TICKS,
  OFFSET_SHARE,
  PEAK_GAIN,
  shrinkTime,
  totemWindows,
} from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
/** 没有物品贴图时画的纯色板（正反面和侧面） */
const FALLBACK_FACE = '#8B8B8B';
const FALLBACK_EDGE = '#373737';

/** #RRGGBB → sRGB 的 0–1 三元组 */
const srgbOf = (hex: string): number[] => [1, 3, 5].map((k) => Number.parseInt(hex.slice(k, k + 2), 16) / 255);
const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uRate;
uniform float uDrag;
uniform float uGravity;
uniform float uEye;
uniform float uFocal;
uniform float uSizeMul;
uniform vec2 uOrigin;
uniform float uZ;
attribute vec2 aCorner;
attribute vec3 aSpawn;
attribute vec3 aVel;
attribute vec2 aTime;
attribute vec3 aColor;
attribute float aSize;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vFrame;
void main() {
  vUv = aCorner + 0.5;
  vColor = aColor;
  vAlpha = 0.0;
  vFrame = 7.0;
  float age = uTime - aTime.x;
  float life = aTime.y;
  if (age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // 游戏里的秒（慢放时 uRate < 1）：每刻乘摩擦力换成连续的阻力，重力向下
  float ga = age * uRate;
  float e = (1.0 - exp(-uDrag * ga)) / uDrag;
  vec3 p = aSpawn + aVel * e;
  p.y += (uGravity / uDrag) * e - uGravity * ga / uDrag;
  // 第一人称：眼睛在粒子发射中心上方，朝 −z 看
  p.y -= uEye;
  float depth = -p.z;
  if (depth < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 s = p.xy / depth * uFocal + uOrigin;
  float size = aSize * uFocal / depth * uSizeMul;
  vec2 pos = s + aCorner * size;
  // 贴着镜头的粒子大得盖住半个画面，淡掉
  float nearFade = smoothstep(0.45, 0.9, depth);
  float half_ = life * 0.5;
  float fade = age <= half_ ? 1.0 : 1.0 - (age - half_) / half_;
  vAlpha = nearFade * fade;
  // 帧：列表是 glitter_7 → glitter_0
  vFrame = 7.0 - min(7.0, floor(age * 7.0 / max(life, 1e-4)));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, uZ, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uG0;
uniform sampler2D uG1;
uniform sampler2D uG2;
uniform sampler2D uG3;
uniform sampler2D uG4;
uniform sampler2D uG5;
uniform sampler2D uG6;
uniform sampler2D uG7;
uniform float uHasTex;
varying vec2 vUv;
varying vec3 vColor;
varying float vAlpha;
varying float vFrame;
vec4 frameTex(float f, vec2 uv) {
  if (f < 0.5) return texture2D(uG0, uv);
  if (f < 1.5) return texture2D(uG1, uv);
  if (f < 2.5) return texture2D(uG2, uv);
  if (f < 3.5) return texture2D(uG3, uv);
  if (f < 4.5) return texture2D(uG4, uv);
  if (f < 5.5) return texture2D(uG5, uv);
  if (f < 6.5) return texture2D(uG6, uv);
  return texture2D(uG7, uv);
}
void main() {
  if (vAlpha <= 0.0) discard;
  vec4 c = uHasTex > 0.5 ? frameTex(vFrame, vUv) : vec4(1.0);
  float a = c.a * vAlpha;
  if (a <= 0.002) discard;
  gl_FragColor = vec4(c.rgb * vColor, a);
}
`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const inDuration = num(params.inDuration, 0.08);
    const activation = num(params.activation, 2);
    const outDuration = num(params.outDuration, 0.8);
    const win = totemWindows(stage.fps, inDuration, activation, outDuration);
    const shrink = shrinkTime(win.out.end - win.out.start);
    // 慢放：游戏的 40 刻拉长到 activation 秒，粒子的运动一起放慢
    const stretch = activation / 2;

    // 大小：一个界面像素 G 个设计单位；物品最大 225 界面像素
    const G = guiUnit(W, H, num(params.scale, 1));
    const peak = (BASE_SIZE + PEAK_GAIN) * G;
    const anchor = ANCHORS.find((a) => a === params.anchor) ?? 'center';
    const margin = anchor === 'center' ? 0 : Math.max(0, num(params.margin, 40));
    const tl = anchorTopLeft({ width: W, height: H }, anchor, Math.min(peak, W - 2 * margin), Math.min(peak, H - 2 * margin), margin);
    const homeX = -W / 2 + tl.x + Math.min(peak, W - 2 * margin) / 2;
    const homeY = H / 2 - tl.y - Math.min(peak, H - 2 * margin) / 2;
    const rng = ctx.random('totem');
    // 游戏里偏移的方向：x、y 各取 [−1, 1)
    const offX = (rng.next() * 2 - 1) * W * OFFSET_SHARE;
    const offY = (rng.next() * 2 - 1) * H * OFFSET_SHARE;

    // 物品：游戏用物品的 fixed 视角（平面物品原大，方块 0.5 倍）
    const pivot = new THREE.Object3D();
    ctx.scene.add(pivot);
    const handle = await ctx.resources.item(str(params.item, 'minecraft:totem_of_undying'), { optional: true });
    let itemScale = 1;
    let fallbackGeo: InstanceType<typeof THREE.BoxGeometry> | null = null;
    const fallbackMats: InstanceType<typeof THREE.MeshBasicMaterial>[] = [];
    if (handle) {
      pivot.add(handle.single());
      if (handle.kind === 'block') itemScale = 0.5;
    } else {
      // 没有素材：一块 16 × 16 × 1 的纯色板
      fallbackGeo = new THREE.BoxGeometry(1, 1, 1 / 16);
      const edge = new THREE.MeshBasicMaterial({ color: FALLBACK_EDGE });
      const face = new THREE.MeshBasicMaterial({ color: FALLBACK_FACE });
      fallbackMats.push(edge, face);
      pivot.add(new THREE.Mesh(fallbackGeo, [edge, edge, edge, edge, face, face]));
    }

    // 粒子：游戏的发射器 30 刻、每刻 16 个，从玩家中心附近（宽 0.6、高 1.8 的四分之一）以 (d0, d1 + 0.2, d2) 格每刻喷出
    const count = Math.max(0, Math.min(960, Math.round(num(params.particles, 480))));
    const srgbA = srgbOf(rgbOf(params.particleColor, '#338C1A'));
    const srgbB = srgbOf(rgbOf(params.accentColor, '#B3BF1A'));
    const prng = ctx.random('particles');
    const spawn = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const time = new Float32Array(count * 2);
    const color = new Float32Array(count * 3);
    const size = new Float32Array(count);
    // 每刻的速度（格 / 刻）换成连续阻力下的初速度（格 / 秒），总位移相同：v / (1 − 0.6) 刻 = v0 / k
    const v0 = 2.5 * DRAG;
    for (let i = 0; i < count; i++) {
      let d0 = 0;
      let d1 = 0;
      let d2 = 0;
      for (let k = 0; k < 16; k++) {
        d0 = prng.next() * 2 - 1;
        d1 = prng.next() * 2 - 1;
        d2 = prng.next() * 2 - 1;
        if (d0 * d0 + d1 * d1 + d2 * d2 <= 1) break;
      }
      spawn.set([(d0 * 0.6) / 4, (d1 * 1.8) / 4, (d2 * 0.6) / 4], i * 3);
      vel.set([d0 * v0, (d1 + 0.2) * v0, d2 * v0], i * 3);
      const tick = Math.floor((i * EMIT_TICKS) / Math.max(1, count)) + prng.next();
      const life = (LIFE_TICKS[0] + Math.floor(prng.next() * (LIFE_TICKS[1] - LIFE_TICKS[0]))) / 20;
      const fit = fitLife(win.activation.start + (tick / 20) * stretch, life * stretch, win.in.start, win.out.end, 0.2);
      time.set([fit.birth, fit.life], i * 2);
      // 颜色：游戏里 r、g、b 各在一个小范围里随机（绿的 0.1–0.3、0.4–0.7、0–0.2）；这里以参数颜色为中心浮动
      const accent = prng.next() < ACCENT_SHARE;
      const base = accent ? srgbB : srgbA;
      const jitter = [0.2, 0.3, 0.2];
      for (let c = 0; c < 3; c++) color[i * 3 + c] = srgbToLinear(Math.min(1, Math.max(0, (base[c] ?? 0) + (prng.next() - 0.5) * (jitter[c] ?? 0))));
      // 粒子边长：2 × 0.1 × (0.5–1) × 2 × 0.75 格的一半大小 → 0.15–0.3 格
      size[i] = 2 * 0.1 * (0.5 + prng.next() * 0.5) * 0.75 * 2 * 0.5;
    }
    const frames: (InstanceType<typeof THREE.Texture> | null)[] = [];
    for (let k = 0; k < 8; k++) frames.push((await firstTexture(ctx, [`minecraft:particle/glitter_${k}`, `minecraft:particle/generic_${k}`]))?.texture ?? null);
    const anyFrame = frames.find((f) => f !== null) ?? null;
    const u = {
      uTime: { value: 0 },
      uRate: { value: 1 / stretch },
      uDrag: { value: DRAG },
      uGravity: { value: GRAVITY },
      uEye: { value: EYE_DROP },
      uFocal: { value: H / 2 / Math.tan((FOV * Math.PI) / 360) },
      uSizeMul: { value: Math.max(0.1, num(params.particleSize, 1)) },
      uOrigin: { value: new THREE.Vector2(homeX, homeY) },
      uZ: { value: -Math.max(W, H) },
      uHasTex: { value: anyFrame ? 1 : 0 },
      // 缺的帧用最近一张有的
      ...Object.fromEntries(frames.map((f, k) => [`uG${k}`, { value: f ?? frames.slice(0, k).reverse().find((x) => x) ?? anyFrame }])),
    };
    const batch =
      count > 0
        ? particleBatch(ctx, {
            count,
            attributes: { aSpawn: { size: 3, data: spawn }, aVel: { size: 3, data: vel }, aTime: { size: 2, data: time }, aColor: { size: 3, data: color }, aSize: { size: 1, data: size } },
            vertex: VERTEX,
            fragment: FRAGMENT,
            uniforms: u,
            renderOrder: -1,
          })
        : null;
    // 粒子在物品后面（游戏里粒子是世界里的东西，物品画在界面层上）：放远、做深度测试
    if (batch) batch.material.depthTest = true;

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: num(params.volume, 0.8) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        u.uTime.value = t;
        let s: number;
        let f: number;
        if (t < win.activation.start) {
          f = 0;
          const p = progress(t, win.in);
          s = p <= 0 ? 0 : 1 - (1 - p) ** 3;
        } else if (t <= win.activation.end) {
          f = progress(t, win.activation);
          s = 1;
        } else {
          f = 1;
          const q = Math.min(1, (t - win.activation.end) / shrink);
          s = 1 - q * q;
        }
        if (t <= win.in.start || t >= win.out.end) s = 0;
        pivot.visible = s > 0;
        if (s <= 0) return;
        const pose = activationPose(f);
        const sz = Math.max(1e-4, pose.size * G * s * itemScale);
        pivot.scale.setScalar(sz);
        pivot.rotation.set((pose.tilt * Math.PI) / 180, (pose.yaw * Math.PI) / 180, (pose.tilt * Math.PI) / 180, 'YXZ');
        // 中心收进画内（按正对镜头时的半边算；偏得最远时物品还没到最大）
        const half = sz / 2;
        pivot.position.set(clampCenter(homeX, offX * pose.swing, half, W / 2, 0), clampCenter(homeY, offY * pose.swing, half, H / 2, 0), 0);
      },
      dispose() {
        batch?.dispose();
        fallbackGeo?.dispose();
        for (const m of fallbackMats) m.dispose();
      },
    };
  },
};

export default template;
