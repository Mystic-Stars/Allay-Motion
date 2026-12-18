// 028 时钟擦除 allay.builtin.clock-wipe（docs/templates/clock-wipe.md）。转场。
// 进入：画面中央弹出一个放大的时钟（或指南针、追溯指针），表盘转一圈，扇形色板从正上方开始跟着表盘扫满画面（剪辑点）；
// 退出：表盘接着转，扇形从正上方开始沿同一个方向擦掉，最后物品缩回。
// 时钟、指南针的贴图在游戏里是一组单张的帧（不是 .mcmeta 动画），按角度选第几张：全部在 setup 里按可选贴图取好，update 里只换 map。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { animatedFrame, GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { progress, transitionWindows } from '../../_lib/src/timing';
import { DIAL_FRAMES, DIAL_ITEMS, dialFrame, frameId, inverse, itemSize, POP_IN, POP_OUT, seg, SWEEP_IN, SWEEP_OUT, TICKS_PER_SWEEP, type DialItem } from './layout';

const FRAGMENT = /* glsl */ `
${GLSL_COMMON}
uniform float uFill;
uniform float uErase;
uniform float uCw;
uniform vec3 uColor;
uniform sampler2D uTex;
uniform float uHasTex;
uniform vec2 uOff;
uniform vec2 uRep;
uniform float uTile;
uniform float uEdge;
varying vec2 vPos;

void main() {
  vec2 p = vPos;
  // 从正上方顺着扫的方向量的角度（圈）
  float a = atan(p.x, p.y) / 6.28318530718;
  if (uCw < 0.5) a = -a;
  a = fract(a);
  // 平铺的方块贴图（导数在分支外面算）
  vec4 tex = tileFrame(uTex, uOff, uRep, p / uTile);
  bool full = uFill >= 1.0 && uErase <= 0.0;
  if (!full && (a < uErase || a >= uFill)) discard;
  vec3 c = uHasTex > 0.5 ? tex.rgb * uColor : uColor;
  // 正在走的那条边（进入时是扇形的前沿，退出时是擦掉的那条边）带一点暗影，看得出在走
  if (!full) {
    float d = (uFill < 1.0 ? uFill - a : a - uErase) * 6.28318530718 * length(p);
    c *= 1.0 - 0.28 * (1.0 - smoothstep(0.0, uEdge, d));
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : fallback);

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const win = transitionWindows(stage.fps, num(params.inDuration, 0.9), num(params.hold, 0.2), num(params.outDuration, 0.8));
    const ease = ctx.ease.from(params.easing ?? 'cubicInOut');
    const popIn = ctx.ease.backOut;
    const popOut = ctx.ease.backIn;
    const item = pick<DialItem>(params.item, DIAL_ITEMS, 'clock');
    const clockwise = bool(params.clockwise, true);
    const turns = Math.max(1, Math.round(num(params.turns, 1)));
    const volume = num(params.volume, 0.6);
    const size = itemSize(W, H, num(params.scale, 0.3));
    const short = Math.min(W, H);

    // 填充：颜色，或者方块（平铺，乘颜色）
    let fillTex: InstanceType<typeof THREE.Texture> | null = null;
    if (str(params.fill, 'color') === 'block') {
      const handle = await ctx.resources.block(str(params.block, 'minecraft:gold_block'), { optional: true });
      fillTex = handle ? handle.faceTexture('south') : null;
    }
    const frame = animatedFrame(ctx, fillTex);
    const u = {
      uFill: { value: 0 },
      uErase: { value: 0 },
      uCw: { value: clockwise ? 1 : 0 },
      uColor: { value: linearColor(ctx, fillTex ? params.blockTint : params.color, fillTex ? '#FFFFFF' : '#1E2440') },
      uTex: { value: fillTex },
      uHasTex: { value: fillTex ? 1 : 0 },
      uOff: frame.off,
      uRep: frame.rep,
      uTile: { value: short / Math.max(1, num(params.tiles, 8)) },
      uEdge: { value: short * 0.06 },
    };
    const quad = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u, renderOrder: 0 });
    quad.mesh.visible = false;

    // 物品：全部帧按可选贴图取好；缺了的帧用最近的一张有的帧，一张都没有时画纯色的表盘和指针
    const { count } = DIAL_FRAMES[item];
    const frames: (InstanceType<typeof THREE.Texture> | null)[] = [];
    for (let i = 0; i < count; i++) frames.push(await ctx.resources.texture(frameId(item, i), { optional: true }));
    const any = frames.find((f) => f !== null) ?? null;
    const geometries: InstanceType<typeof THREE.BufferGeometry>[] = [];
    const materials: InstanceType<typeof THREE.MeshBasicMaterial>[] = [];
    const holder = new THREE.Group();
    holder.renderOrder = 1;
    let itemMaterial: InstanceType<typeof THREE.MeshBasicMaterial> | null = null;
    let needle: InstanceType<typeof THREE.Object3D> | null = null;
    if (any) {
      const geometry = new THREE.PlaneGeometry(size, size);
      itemMaterial = new THREE.MeshBasicMaterial({ map: any, transparent: true, alphaTest: 0.1, depthTest: false, depthWrite: false });
      geometries.push(geometry);
      materials.push(itemMaterial);
      const mesh = new THREE.Mesh(geometry, itemMaterial);
      mesh.renderOrder = 1;
      holder.add(mesh);
    } else {
      // 没有素材：一个纯色的圆盘加一根转动的指针（时钟是金色的，指南针是灰色的、红色指针）
      const disk = new THREE.CircleGeometry(size * 0.42, 48);
      const bar = new THREE.PlaneGeometry(size * 0.08, size * 0.36);
      bar.translate(0, size * 0.18, 0);
      const diskMat = new THREE.MeshBasicMaterial({ color: item === 'clock' ? '#D9A831' : '#7E7E86', transparent: true, depthTest: false, depthWrite: false });
      const barMat = new THREE.MeshBasicMaterial({ color: item === 'clock' ? '#FFF1A8' : '#D8312A', transparent: true, depthTest: false, depthWrite: false });
      geometries.push(disk, bar);
      materials.push(diskMat, barMat);
      const d = new THREE.Mesh(disk, diskMat);
      d.renderOrder = 1;
      const n = new THREE.Mesh(bar, barMat);
      n.renderOrder = 2;
      holder.add(d, n);
      needle = n;
    }
    // 缺帧时用往前找到的最近一张
    const shown: (InstanceType<typeof THREE.Texture> | null)[] = frames.map((f, i) => {
      for (let k = 0; k < count; k++) {
        const g = frames[(i - k + count) % count];
        if (g) return g;
      }
      return f;
    });
    holder.scale.setScalar(0);
    scene.add(holder);

    // 扫过的比例：进入阶段 0 → 1，退出阶段擦掉 0 → 1；表盘转的圈数跟着扫过的比例 × turns
    const inLen = win.in.end - win.in.start;
    const outLen = win.out.end - win.out.start;
    const clamp = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
    const sweepIn = (p: number) => {
      const s = seg(p, SWEEP_IN);
      return s <= 0 ? 0 : s >= 1 ? 1 : clamp(ease(s));
    };
    const sweepOut = (q: number) => {
      const s = seg(q, SWEEP_OUT);
      return s <= 0 ? 0 : s >= 1 ? 1 : clamp(ease(s));
    };

    // 滴答声：每扫过 1/12 圈一下，进入、退出各 12 下，合起来最多 12 个 cue（按时刻均匀抽样）
    if (typeof params.tickSound === 'string') {
      const times: number[] = [];
      for (let j = 1; j <= TICKS_PER_SWEEP; j++) times.push(win.in.start + inverse(sweepIn, j / TICKS_PER_SWEEP) * inLen);
      for (let j = 1; j <= TICKS_PER_SWEEP; j++) times.push(win.out.start + inverse(sweepOut, j / TICKS_PER_SWEEP) * outLen);
      const rs = ctx.random('tick');
      for (const at of sampleCues(times)) ctx.audio.cue(params.tickSound, at, { gain: volume, rate: 0.95 + 0.1 * rs.next() });
    }

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        frame.update(t);
        let fill: number;
        let erase: number;
        let scale: number;
        let dial: number;
        if (t <= win.cutTime) {
          const p = progress(t, win.in);
          fill = sweepIn(p);
          erase = 0;
          const k = seg(p, POP_IN);
          scale = k <= 0 ? 0 : k >= 1 ? 1 : popIn(k);
          dial = fill * turns;
        } else {
          const q = progress(t, win.out);
          fill = 1;
          erase = sweepOut(q);
          const k = seg(q, POP_OUT);
          scale = k <= 0 ? 1 : k >= 1 ? 0 : 1 - popOut(k);
          dial = turns + erase * turns;
        }
        u.uFill.value = fill;
        u.uErase.value = erase;
        quad.mesh.visible = fill > erase;
        holder.scale.setScalar(Math.max(0, scale));
        holder.visible = scale > 0;
        const f = dialFrame(item, dial, clockwise);
        if (itemMaterial) itemMaterial.map = shown[f] ?? any;
        if (needle) {
          const steps = Math.floor(dial * count + 0.5) / count;
          needle.rotation.z = (clockwise ? -1 : 1) * steps * Math.PI * 2;
        }
      },
      dispose() {
        quad.dispose();
        for (const g of geometries) g.dispose();
        for (const m of materials) m.dispose();
      },
    };
  },
};

export default template;
