// C279 凿块出物 allay.builtin.ore-chip（docs/templates/ore-chip.md）。
// 一件物品在正中弹出来，照挖方块的样子一级级裂开（原版的裂纹贴图乘上去）、越裂越胀，最后像方块被挖掉一样碎成原版的破坏粒子。
// 轨迹按参考片量（见 layout.ts）；粒子照原版 TerrainParticle 按 tick 算、帧间插值（_lib/vanilla-particles），随机数在 setup 里定好。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { crackedSprite, crackStageAt, loadCrackStages } from '../../_lib/src/crack';
import { num, str } from '../../_lib/src/gui-kit';
import { refPoint } from '../../_lib/src/multi-item';
import { lerpKeys, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { itemMap } from '../../_lib/src/split-item';
import { overlayWindows } from '../../_lib/src/timing';
import { blockBreakParticles } from '../../_lib/src/vanilla-particles';
import { CRACK_TIMES, ITEM, ITEM_S, ROLL_DEG, SEG, SHATTER } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, scene, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.2), num(params.hold, 1.6), num(params.outDuration, 0.675));
    const k = (stage.height / 1080) * num(params.scale, 1);
    const size = ITEM.size * k;
    const [cx, cy] = refPoint(ITEM.x, ITEM.y, stage.height);
    const handle = await ctx.resources.item(str(params.item, 'minecraft:diamond_chestplate'));
    const map = itemMap(ctx, handle);
    const cracks = params.cracks !== false ? await loadCrackStages(ctx) : [];

    // 整件：取到贴图时走裂纹着色器，取不到（方块这类）时照常画、不裂
    const holder = new THREE.Group();
    holder.position.set(cx, cy, 0);
    scene.add(holder);
    const sprite = map ? crackedSprite(ctx, map, cracks) : null;
    holder.add(sprite ? sprite.mesh : handle.single({ view: 'gui' }));

    // 碎开：原版方块破坏的 64 个粒子，一格按碎开那一帧的图标边长算
    const shatterAt = timeAtRef(SHATTER.frame, win, SEG);
    const particles = map
      ? blockBreakParticles(ctx, map, 'shatter', {
          x: cx,
          y: cy,
          unit: size * lerpKeys(ITEM_S, SHATTER.frame),
          time: shatterAt,
          cameraDistance: SHATTER.cameraDistance,
          shade: SHATTER.shade,
          sideShade: SHATTER.sideShade,
          rules: SHATTER.rules,
          z: 1,
        })
      : null;
    if (particles) scene.add(particles.object);

    const volume = num(params.volume, 0.5);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: volume });
    if (typeof params.crackSound === 'string') {
      for (const frame of CRACK_TIMES) ctx.audio.cue(params.crackSound, timeAtRef(frame, win, SEG), { gain: volume * 0.6 });
    }
    if (typeof params.breakSound === 'string') ctx.audio.cue(params.breakSound, shatterAt, { gain: volume });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const on = t > win.in.start && t < win.out.end;
        if (particles) {
          particles.object.visible = on;
          particles.setTime(t);
        }
        const f = on ? refFrameAt(t, win, SEG) : Number.NaN;
        const s = on && f < SHATTER.frame ? lerpKeys(ITEM_S, f) : 0;
        holder.visible = s > 0;
        if (!holder.visible) return;
        holder.scale.setScalar(size * s);
        holder.rotation.z = (-lerpKeys(ROLL_DEG, f) * Math.PI) / 180;
        sprite?.setStage(crackStageAt(f, CRACK_TIMES));
      },
      dispose() {
        sprite?.dispose();
        particles?.dispose();
      },
    };
  },
};

export default template;
