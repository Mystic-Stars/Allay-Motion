// 064 喷溅药水 allay.builtin.splash-potion（docs/templates/splash-potion.md）。叠加层。
// 抛出：药水瓶（item/splash_potion 的瓶子盖在按药水颜色染色的 item/potion_overlay 上，同游戏的物品模型两层）
//   沿一道弧飞到落点；从镜头前抛出时近大远小。游戏里飞着的药水是正对镜头的平面贴图，不转。
// 碎裂：瓶子碎成 8 片玻璃（游戏里是 8 个物品碎片粒子，取瓶子贴图里的一小块），药水的漩涡粒子（effect_* 或瞬间效果的 spell_*，
//   按药水颜色染色）在地面上往外散成一圈并慢慢升起，几滴水花（splash_*，按亮度染成药水色）溅起来落下；
//   画面边缘染上药水的颜色。滞留药水再在落点留一片效果云（effect_* 粒子在一个慢慢缩小的扁圆里不断冒出来）。
// 褪去：边缘的颜色褪掉，粒子飞完、淡掉；最后一帧全透明。
// 所有粒子的出生时刻、位置、速度在 setup 里用 ctx.random 定好，位置在顶点着色器里按 t 的闭式算。
// 只用公开的模板接口：THREE 从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { cuePosition, GLSL_AGE_FRAME, spriteFrames, spriteParticles, type SpriteParticles } from '../../_lib/src/particle-sprites';
import { linearColor, optionalTexture, shaderQuad } from '../../_lib/src/shader-kit';
import { fitLife, particleBatch, type ParticleBatch } from '../../_lib/src/shader-particles';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { cloudRadius, GROUND_SQUASH, swirlLife, swirlVelocity, SWIRL_DRAG, THROW_FROM, throwPath, tintEnvelope, type ThrowFrom } from './layout';

const BOTTLE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BOTTLE_FRAGMENT = /* glsl */ `
uniform sampler2D uBottle;
uniform sampler2D uOverlay;
uniform float uHasBottle;
uniform float uHasOverlay;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  // 预乘空间里合成：染色的液体在下，瓶子在上（物品模型的 layer0、layer1）
  vec4 col = vec4(0.0);
  if (uHasOverlay > 0.5) {
    vec4 o = texture2D(uOverlay, vUv);
    col = vec4(o.rgb * uColor * o.a, o.a);
  }
  if (uHasBottle > 0.5) {
    vec4 b = texture2D(uBottle, vUv);
    col = vec4(b.rgb * b.a, b.a) + col * (1.0 - b.a);
  }
  if (uHasBottle < 0.5 && uHasOverlay < 0.5) {
    // 没有贴图：药水颜色的圆（瓶身）加一截浅色的方块（瓶颈）
    if (length(vUv - vec2(0.5, 0.38)) < 0.3) col = vec4(uColor, 1.0);
    else if (abs(vUv.x - 0.5) < 0.1 && vUv.y > 0.6 && vUv.y < 0.86) col = vec4(0.62, 0.66, 0.78, 1.0);
  }
  if (col.a <= 0.0) discard;
  gl_FragColor = vec4(col.rgb / col.a, col.a);
}
`;

// 玻璃碎片和水花：抛体运动，贴图取 aC.xy 起、边长 aC.z 的一块（碎片取瓶子贴图的 4 × 4 像素，水花取整张）
const PIECE_VERTEX = /* glsl */ `
attribute vec2 aCorner;
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
uniform float uTime;
uniform float uGravity;
uniform float uEnd;
varying vec2 vUv;
varying vec4 vC;
varying float vAlpha;
void main() {
  float s = uTime - aA.z;
  if (s < 0.0 || s > aA.w) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 pos = aA.xy + aB.xy * s - vec2(0.0, 0.5 * uGravity * s * s);
  vUv = aCorner + 0.5;
  vC = aC;
  vAlpha = clamp((uEnd - uTime) / 0.12, 0.0, 1.0) * clamp((aA.w - s) / 0.1, 0.0, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos + aCorner * aB.z, 0.0, 1.0);
}
`;

const PIECE_FRAGMENT = /* glsl */ `
uniform sampler2D uTex;
uniform float uHasTex;
uniform float uDye;
uniform vec3 uTint;
uniform float uDisc;
varying vec2 vUv;
varying vec4 vC;
varying float vAlpha;
void main() {
  vec4 c;
  if (uHasTex > 0.5) {
    c = texture2D(uTex, vC.xy + vUv * vC.z);
    // 水花的贴图是蓝色的：按最亮的通道染成药水色
    if (uDye > 0.5) c.rgb = uTint * min(1.0, max(c.r, max(c.g, c.b)) * 1.6);
  } else {
    c = vec4(uTint, uDisc > 0.5 ? step(length(vUv - 0.5), 0.5) : 1.0);
  }
  float a = c.a * vAlpha;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(c.rgb, a);
}
`;

// 药水的漩涡粒子和效果云：阻力下往外散、匀速上升，寿命内按顺序换图（particles/effect.json 的顺序）
const SWIRL_MOTION = /* glsl */ `
${GLSL_AGE_FRAME}
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
uniform float uDrag;
uniform float uFrames;
uniform float uEnd;
bool particle(out Particle p) {
  float s = uTime - aA.z;
  if (s < 0.0 || s > aA.w) return false;
  // layout.ts 的 swirlOffset
  float e = (1.0 - exp(-uDrag * s)) / uDrag;
  p.pos = aA.xy + aB.xy * e + vec2(0.0, aB.w * s);
  float age = s / aA.w;
  p.size = aB.z;
  p.frame = ageFrame(age, uFrames);
  p.tint = aC.rgb;
  p.alpha = clamp((uEnd - uTime) / 0.12, 0.0, 1.0) * aC.a;
  return true;
}
`;

/** 没有贴图时的漩涡粒子：随帧号变小的圆 */
const SWIRL_FALLBACK = /* glsl */ `float fallbackShape(vec2 uv, float frame) { return step(length(uv - 0.5), 0.5 - frame * 0.04); }`;

const TINT_FRAGMENT = /* glsl */ `
uniform vec2 uStage;
uniform float uA;
uniform vec3 uColor;
varying vec2 vPos;
void main() {
  if (uA <= 0.0) discard;
  // 边缘染色：中间透明，往四边越来越浓
  float d = length(vPos / (0.5 * uStage));
  float a = uA * smoothstep(0.35, 1.25, d);
  if (a <= 0.0) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

/** 8 张效果粒子图（particles/effect.json、instant_effect.json 的顺序：7 → 0） */
const effectIds = (prefix: string) => Array.from({ length: 8 }, (_, i) => `minecraft:particle/${prefix}${7 - i}`);

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const short = Math.min(W, H);
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.6), num(params.hold, 0.8), num(params.outDuration, 1));
    const fromParam = str(params.from, 'viewer');
    const from: ThrowFrom = THROW_FROM.find((v) => v === fromParam) ?? 'viewer';
    const lingering = bool(params.lingering, false);
    const instant = bool(params.instant, true);
    const color = linearColor(ctx, params.color, '#F82423');
    const size = num(params.size, 0.12) * short;
    const R = num(params.spread, 1) * short * 0.3;
    const tx = (num(params.targetX, 0.5) - 0.5) * W;
    const ty = (num(params.targetY, 0.4) - 0.5) * H;
    const volume = num(params.volume, 0.8);
    const breakAt = win.in.end;
    // 粒子全部在最后一帧之前死掉
    const end = win.out.end;
    const lastDeath = end - 1e-3;

    // ---- 瓶子 ----
    const bottleTex = await optionalTexture(ctx, [lingering ? 'minecraft:item/lingering_potion' : 'minecraft:item/splash_potion']);
    const overlayTex = await optionalTexture(ctx, ['minecraft:item/potion_overlay']);
    const bottleGeo = new THREE.PlaneGeometry(1, 1);
    const bottleMat = new THREE.ShaderMaterial({
      uniforms: {
        uBottle: { value: bottleTex },
        uOverlay: { value: overlayTex },
        uHasBottle: { value: bottleTex ? 1 : 0 },
        uHasOverlay: { value: overlayTex ? 1 : 0 },
        uColor: { value: color },
      },
      vertexShader: BOTTLE_VERTEX,
      fragmentShader: BOTTLE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    const bottle = new THREE.Mesh(bottleGeo, bottleMat);
    bottle.frustumCulled = false;
    bottle.renderOrder = 3;
    bottle.visible = false;
    ctx.scene.add(bottle);
    const path = { from, tx, ty, width: W, height: H, size };
    const at: [number, number, number] = [0, 0, 0];

    // ---- 边缘染色（最底下） ----
    const tintU = { uA: { value: 0 }, uColor: { value: color } };
    const tint = shaderQuad(ctx, { fragment: TINT_FRAGMENT, uniforms: tintU, renderOrder: -1 });
    const tintStrength = num(params.tintStrength, 0.5);

    // ---- 玻璃碎片：8 片，各取瓶子贴图里 4 × 4 像素的一块，往上、往外蹦再落下 ----
    const batches: ParticleBatch[] = [];
    const pieceUniforms: { uTime: { value: number } }[] = [];
    const gravity = short * 2.2;
    const prng = ctx.random('pieces');
    const pieces = (count: number, tex: InstanceType<typeof THREE.Texture> | null, opts: { dye: boolean; disc: boolean; tint: InstanceType<typeof THREE.Color>; make: (i: number) => { vx: number; vy: number; size: number; life: number; uv: [number, number, number] } }) => {
      const aA = new Float32Array(count * 4);
      const aB = new Float32Array(count * 4);
      const aC = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        const m = opts.make(i);
        const f = fitLife(breakAt + prng.next() * 0.03, m.life, breakAt, lastDeath);
        aA.set([tx + (prng.next() - 0.5) * size * 0.3, ty + (prng.next() - 0.3) * size * 0.3, f.birth, f.life], i * 4);
        aB.set([m.vx, m.vy, m.size, 0], i * 4);
        aC.set([...m.uv, 0], i * 4);
      }
      const u = {
        uTime: { value: 0 },
        uGravity: { value: gravity },
        uEnd: { value: end },
        uTex: { value: tex },
        uHasTex: { value: tex ? 1 : 0 },
        uDye: { value: opts.dye ? 1 : 0 },
        uTint: { value: opts.tint },
        uDisc: { value: opts.disc ? 1 : 0 },
      };
      pieceUniforms.push(u);
      batches.push(particleBatch(ctx, { count, attributes: { aA: { size: 4, data: aA }, aB: { size: 4, data: aB }, aC: { size: 4, data: aC } }, vertex: PIECE_VERTEX, fragment: PIECE_FRAGMENT, uniforms: u, renderOrder: 2 }));
    };
    // 没有瓶子贴图时碎片是瓶子贴图的平均色（对照过游戏文件）
    pieces(8, bottleTex, {
      dye: false,
      disc: false,
      tint: linearColor(ctx, lingering ? '#91A4C1' : '#9998AA', '#9998AA'),
      make: () => {
        const a = Math.PI * (0.1 + 0.8 * prng.next());
        const v = short * (0.25 + 0.35 * prng.next());
        return { vx: Math.cos(a) * v, vy: Math.sin(a) * v + short * 0.3, size: size * (0.22 + 0.12 * prng.next()), life: 0.5 + 0.3 * prng.next(), uv: [Math.floor(prng.next() * 13) / 16, Math.floor(prng.next() * 13) / 16, 4 / 16] };
      },
    });
    // 水花：splash_0…3 各一个批次，每张图 6 滴
    const splashTex = await spriteFrames(ctx, [0, 1, 2, 3].map((i) => `minecraft:particle/splash_${i}`));
    for (let k = 0; k < 4; k++) {
      pieces(6, splashTex[k] ?? null, {
        dye: true,
        disc: true,
        tint: color,
        make: () => {
          const a = Math.PI * (0.15 + 0.7 * prng.next());
          const v = short * (0.3 + 0.45 * prng.next());
          return { vx: Math.cos(a) * v, vy: Math.sin(a) * v + short * 0.2, size: short * (0.022 + 0.012 * prng.next()), life: 0.4 + 0.35 * prng.next(), uv: [0, 0, 1] };
        },
      });
    }

    // ---- 药水的漩涡粒子 ----
    const frames = await spriteFrames(ctx, effectIds(instant ? 'spell_' : 'effect_'));
    const count = Math.max(1, Math.round(num(params.particles, 100)));
    const srng = ctx.random('swirl');
    const sA = new Float32Array(count * 4);
    const sB = new Float32Array(count * 4);
    const sC = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      // 游戏里 d = 随机 × 4、方向随机，速度 × d；这里 u = d / 4，最后停在 u × R 处
      const [vx, vy] = swirlVelocity(srng.next() * Math.PI * 2, srng.next(), R);
      const f = fitLife(breakAt + srng.next() * 0.05, swirlLife(srng.next()), breakAt, lastDeath);
      sA.set([tx, ty, f.birth, f.life], i * 4);
      sB.set([vx, vy, short * 0.032 * (0.8 + 0.4 * srng.next()), short * (0.04 + 0.1 * srng.next())], i * 4);
      // 颜色：药水色 × (0.75–1)（游戏里同样的随机）
      const k = 0.75 + 0.25 * srng.next();
      sC.set([color.r * k, color.g * k, color.b * k, 1], i * 4);
    }
    const swirlUniforms = { uDrag: { value: SWIRL_DRAG }, uFrames: { value: 8 }, uEnd: { value: end } };
    const swirl = spriteParticles(ctx, {
      count,
      attributes: { aA: { size: 4, data: sA }, aB: { size: 4, data: sB }, aC: { size: 4, data: sC } },
      motion: SWIRL_MOTION,
      frames,
      fallback: SWIRL_FALLBACK,
      uniforms: swirlUniforms,
      renderOrder: 1,
    });

    // ---- 滞留药水：效果云 ----
    let cloud: SpriteParticles | null = null;
    if (lingering) {
      const cframes = instant ? await spriteFrames(ctx, effectIds('effect_')) : frames;
      const n = Math.max(1, Math.round(num(params.cloudParticles, 160)));
      const crng = ctx.random('cloud');
      const cA = new Float32Array(n * 4);
      const cB = new Float32Array(n * 4);
      const cC = new Float32Array(n * 4);
      const first = breakAt + 0.08;
      const span = Math.max(0.05, win.out.start + (win.out.end - win.out.start) * 0.6 - first);
      for (let i = 0; i < n; i++) {
        const birth = first + span * (i + crng.next()) / n;
        const rr = R * 0.9 * cloudRadius((birth - first) / span) * Math.sqrt(crng.next());
        const a = crng.next() * Math.PI * 2;
        const f = fitLife(birth, 0.6 + 0.5 * crng.next(), breakAt, lastDeath);
        cA.set([tx + Math.cos(a) * rr, ty + Math.sin(a) * rr * GROUND_SQUASH, f.birth, f.life], i * 4);
        cB.set([0, 0, short * 0.028 * (0.8 + 0.4 * crng.next()), short * (0.02 + 0.05 * crng.next())], i * 4);
        const k = 0.75 + 0.25 * crng.next();
        cC.set([color.r * k, color.g * k, color.b * k, 0.85], i * 4);
      }
      cloud = spriteParticles(ctx, {
        count: n,
        attributes: { aA: { size: 4, data: cA }, aB: { size: 4, data: cB }, aC: { size: 4, data: cC } },
        motion: SWIRL_MOTION,
        frames: cframes,
        fallback: SWIRL_FALLBACK,
        uniforms: { uDrag: { value: SWIRL_DRAG }, uFrames: { value: 8 }, uEnd: { value: end } },
        renderOrder: 0,
      });
    }

    // ---- 声音：抛出时一声（不带位置，是“自己”扔的），碎瓶时一声（在落点） ----
    const arng = ctx.random('sound');
    if (typeof params.throwSound === 'string') ctx.audio.cue(params.throwSound, win.in.start, { gain: volume, rate: 0.4 / (arng.next() * 0.4 + 0.8) });
    if (typeof params.breakSound === 'string') ctx.audio.cue(params.breakSound, breakAt, { gain: volume, rate: 0.9 + 0.1 * arng.next(), position: cuePosition(stage, tx, ty) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = progress(t, win.in);
        const flying = p > 0 && t < breakAt;
        bottle.visible = flying;
        if (flying) {
          throwPath(p, path, at);
          bottle.position.set(at[0], at[1], 0);
          bottle.scale.set(size * at[2], size * at[2], 1);
        }
        const a = tintStrength * tintEnvelope(t, breakAt, win.out.start, win.out.end);
        tintU.uA.value = a;
        tint.mesh.visible = a > 0;
        for (const u of pieceUniforms) u.uTime.value = t;
        swirl.setTime(t);
        cloud?.setTime(t);
      },
      dispose() {
        bottleGeo.dispose();
        bottleMat.dispose();
        tint.dispose();
        for (const b of batches) b.dispose();
        swirl.dispose();
        cloud?.dispose();
      },
    };
  },
};

export default template;
