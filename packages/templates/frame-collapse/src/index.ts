// C147 格框崩落 allay.builtin.frame-collapse（docs/templates/frame-collapse.md）。
// 一块像素画盖板在正中弹出来，照挖方块的样子一级级裂开（原版的裂纹贴图乘上去）、越裂越胀、左右晃，
// 最后碎成一块块往外掉，露出底下的物品格和格里的物品；停一会儿，物品格先胀一下再缩没。
// 盖板和物品格是纯色矩形拼的像素画（_lib/slot-row 的 bevelRects），在 setup 里画进一张小贴图，裂纹和碎块都从这张贴图取。
// 轨迹按参考片量（见 layout.ts）；碎块照原版的方块破坏粒子（_lib/vanilla-particles），随机数在 setup 里用 ctx.random 定好。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bakeCrack, crackedSprite, loadCrackStages } from '../../_lib/src/crack';
import { num, str } from '../../_lib/src/gui-kit';
import { refPoint } from '../../_lib/src/multi-item';
import { lerpKeys, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { bevelRects, type BevelFrame } from '../../_lib/src/slot-row';
import { softRectTexture } from '../../_lib/src/soft-texture';
import { overlayWindows } from '../../_lib/src/timing';
import { blockBreakParticles } from '../../_lib/src/vanilla-particles';
import {
  COVER_AT,
  COVER_FRAME,
  COVER_S,
  CRACK_FRAMES,
  ITEM_SIZE,
  SEG,
  SHADOW,
  SHATTER,
  SLOT_AT,
  SLOT_FRAME,
  SLOT_S,
  SLOT_SHINE,
  UNIT,
  WOBBLE,
  crackStage,
} from './layout';

type Texture = InstanceType<SetupContext['THREE']['DataTexture']>;

/** 盖板第 f 帧的倾角（弧度）：振幅随帧号涨满，按周期左右晃 */
export function wobbleAt(f: number): number {
  if (!(f > WOBBLE.start)) return 0;
  const ramp = Math.min(1, (f - WOBBLE.start) / (WOBBLE.full - WOBBLE.start));
  return ((WOBBLE.degrees * Math.PI) / 180) * ramp * Math.sin((2 * Math.PI * (f - WOBBLE.start)) / WOBBLE.period);
}

/** 把像素画格框画进一张 size × size 的贴图（最近邻采样，sRGB） */
function frameTexture(ctx: SetupContext, frame: BevelFrame): Texture {
  const { THREE } = ctx;
  const n = frame.size;
  const data = new Uint8Array(n * n * 4);
  for (const r of bevelRects(frame)) {
    // 颜色是 #RRGGBB（sRGB），字节直接写进贴图
    const hex = Number.parseInt(r.color.slice(1), 16);
    const bytes = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        // DataTexture 的第 0 行在下面：按格框的 y（向下）翻过来
        const k = ((n - 1 - y) * n + x) * 4;
        data[k] = bytes[0] ?? 0;
        data[k + 1] = bytes[1] ?? 0;
        data[k + 2] = bytes[2] ?? 0;
        data[k + 3] = 255;
      }
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const SHINE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// 离左上角的“斜距”d（0 在左上角、1 在右下角）；亮度按离光带中心的距离平滑落到 0
const SHINE_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float uCenter;
uniform float uHalf;
uniform float uAmount;
varying vec2 vUv;
void main() {
  float mask = texture2D(map, vUv).a;
  float d = (vUv.x + (1.0 - vUv.y)) * 0.5;
  float t = clamp(abs(d - uCenter) / uHalf, 0.0, 1.0);
  float band = 1.0 - t * t * (3.0 - 2.0 * t);
  gl_FragColor = vec4(vec3(uAmount * band * mask), 1.0);
}
`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, scene, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.842), num(params.hold, 1), num(params.outDuration, 0.225));
    const k = (stage.height / 1080) * num(params.scale, 1);
    const unit = UNIT * k;
    const coverSize = COVER_FRAME.size * unit;
    const slotSize = SLOT_FRAME.size * unit;
    const handle = await ctx.resources.item(str(params.item, 'minecraft:diamond_chestplate'));
    const cracks = params.cracks !== false ? await loadCrackStages(ctx) : [];
    const coverTex = frameTexture(ctx, COVER_FRAME);
    const slotTex = frameTexture(ctx, SLOT_FRAME);
    const disposables: { dispose(): void }[] = [coverTex, slotTex];

    // 投影：贴图中间实心、往外柔和地淡掉；挂在格框下面，跟着格框缩放
    const shadowFor = (frameSize: number) => {
      const tex = softRectTexture(ctx, frameSize / (frameSize + 2 * SHADOW.spread));
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0x000000, transparent: true, opacity: SHADOW.opacity, depthWrite: false });
      const geo = new THREE.PlaneGeometry(1, 1);
      disposables.push(tex, mat, geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.scale.setScalar((frameSize + 2 * SHADOW.spread) / frameSize);
      mesh.position.set(SHADOW.offset / frameSize, -SHADOW.offset / frameSize, -0.5);
      return mesh;
    };

    // 物品格（盖板碎开后才画）：格框、投影、格里的物品
    const [sx, sy] = refPoint(SLOT_AT[0], SLOT_AT[1], stage.height);
    const slot = new THREE.Group();
    slot.position.set(sx, sy, 0);
    scene.add(slot);
    const slotGeo = new THREE.PlaneGeometry(1, 1);
    const slotMat = new THREE.MeshBasicMaterial({ map: slotTex, transparent: true });
    disposables.push(slotGeo, slotMat);
    slot.add(shadowFor(SLOT_FRAME.size), new THREE.Mesh(slotGeo, slotMat));
    const item = handle.single({ view: 'gui' });
    item.scale.setScalar(ITEM_SIZE / SLOT_FRAME.size);
    item.position.z = 0.5;
    slot.add(item);
    // 扫光：一道斜着（“/” 方向）的柔和白光从格子左上扫到右下，只亮在格框的不透明像素上（物品也一起亮）
    const shineUniforms = { map: { value: slotTex }, uCenter: { value: -1 }, uHalf: { value: SLOT_SHINE.halfWidth }, uAmount: { value: SLOT_SHINE.amount } };
    const shineMat = new THREE.ShaderMaterial({
      uniforms: shineUniforms,
      vertexShader: SHINE_VERTEX,
      fragmentShader: SHINE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    disposables.push(shineMat);
    const shine = new THREE.Mesh(slotGeo, shineMat);
    shine.position.z = 0.8;
    slot.add(shine);

    // 盖板：投影和带裂纹的方片
    const [cx, cy] = refPoint(COVER_AT[0], COVER_AT[1], stage.height);
    const cover = new THREE.Group();
    cover.position.set(cx, cy, 2);
    scene.add(cover);
    const sprite = crackedSprite(ctx, coverTex, cracks);
    cover.add(shadowFor(COVER_FRAME.size), sprite.mesh);

    // 碎块：原版的方块破坏粒子（ParticleEngine.destroy 的生成规则和每 tick 的运动），按位置取盖板贴图的一格，
    // 往四面八方、也往镜头飞（透视下越飞越大），带重力往下掉；碎开那一帧盖板的倾角整体转过去
    const shatterAt = timeAtRef(SHATTER.frame, win, SEG);
    const debrisRoot = new THREE.Group();
    debrisRoot.position.set(cx, cy, 0);
    debrisRoot.rotation.z = wobbleAt(SHATTER.frame);
    scene.add(debrisRoot);
    // 碎块带着碎开那一刻的裂纹（最后一级）：烤进一张贴图；读不到像素时照用盖板本身
    const shardTex = bakeCrack(ctx, coverTex, cracks[crackStage(SHATTER.frame)] ?? null);
    if (shardTex) disposables.push(shardTex);
    const debris = blockBreakParticles(ctx, shardTex ?? coverTex, 'shatter', {
      x: 0,
      y: 0,
      unit: coverSize * lerpKeys(COVER_S, SHATTER.frame),
      time: shatterAt,
      cameraDistance: SHATTER.cameraDistance,
      shade: 1,
      rules: SHATTER.rules,
      z: 3,
    });
    debrisRoot.add(debris.object);

    const volume = num(params.volume, 0.5);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: volume });
    if (typeof params.crackSound === 'string' && cracks.length > 0) {
      for (const at of CRACK_FRAMES) ctx.audio.cue(params.crackSound, timeAtRef(at, win, SEG), { gain: volume * 0.6 });
    }
    if (typeof params.breakSound === 'string') ctx.audio.cue(params.breakSound, shatterAt, { gain: volume });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        debris.setTime(t);
        const on = t > win.in.start && t < win.out.end;
        debrisRoot.visible = on;
        const f = on ? refFrameAt(t, win, SEG) : Number.NaN;
        const cs = on && f < SHATTER.frame ? lerpKeys(COVER_S, f) : 0;
        cover.visible = cs > 0;
        if (cover.visible) {
          cover.scale.setScalar(coverSize * cs);
          cover.rotation.z = wobbleAt(f);
          sprite.setStage(crackStage(f));
        }
        const ss = on && f >= SHATTER.frame ? lerpKeys(SLOT_S, f) : 0;
        slot.visible = ss > 0;
        // 只缩放 x、y：z 也乘上去的话物品会跑到碎块前面
        if (slot.visible) slot.scale.set(slotSize * ss, slotSize * ss, 1);
        const sc = lerpKeys([[SLOT_SHINE.from, -SLOT_SHINE.halfWidth], [SLOT_SHINE.to, 1 + SLOT_SHINE.halfWidth]], f);
        shine.visible = f > SLOT_SHINE.from && f < SLOT_SHINE.to;
        shineUniforms.uCenter.value = sc;
      },
      dispose() {
        sprite.dispose();
        debris.dispose();
        for (const x of disposables) x.dispose();
      },
    };
  },
};

export default template;
