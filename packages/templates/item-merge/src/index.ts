// C233 物品汇流 allay.builtin.item-merge（docs/templates/item-merge.md）。
// 火药在正中弹出来，往左让出位置，“+”和三叉戟先后从右边弹着滑进来，排成一道“算式”；接着三件一下子没了，
// 正中换成一只充能苦力怕长出来，停着（电流一直在滚），最后收成一点。轨迹按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { multiItems, refPoint } from '../../_lib/src/multi-item';
import { lerpKeys, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { CREEPER, PLUS, SEG, TRACKS, UNIT_RATIO } from './layout';

const DEG = Math.PI / 180;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 2.8), num(params.hold, 1.825), num(params.outDuration, 0.208));
    const H = stage.height;
    const k = (H / 1080) * num(params.scale, 1);
    const items = await multiItems(ctx, {
      slots: [
        { param: 'item1', fallback: 'minecraft:gunpowder', spriteTilt: 0 },
        { param: 'item2', fallback: 'minecraft:trident', spriteTilt: 0, size: 0.82 },
      ],
      tracks: TRACKS,
      seg: SEG,
      unitRatio: UNIT_RATIO,
      thickness: num(params.thickness, 2),
      shadow: num(params.shadow, 0.3),
    });

    // “+”：两条白色的长方形
    const own: { dispose(): void }[] = [];
    const plus = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    own.push(mat);
    for (const [w, h] of [[PLUS.size, PLUS.stroke], [PLUS.stroke, PLUS.size]] as const) {
      const geo = new THREE.PlaneGeometry(w, h);
      own.push(geo);
      plus.add(new THREE.Mesh(geo, mat));
    }
    scene.add(plus);

    // 充能苦力怕：中心对到原点（实体原点在脚底），取不到时不画
    const creeper = await ctx.resources.entity('minecraft:creeper', { variant: 'charged', optional: true });
    const holder = new THREE.Group();
    if (creeper) {
      creeper.object.position.y = -1.625 / 2;
      holder.add(creeper.object);
    }
    scene.add(holder);

    if (typeof params.sound === 'string') {
      for (const at of items.appearTimes(win)) ctx.audio.cue(params.sound, at, { gain: num(params.volume, 0.4) });
      ctx.audio.cue(params.sound, Math.max(win.in.start, timeAtRef(PLUS.s[0]![0], win, SEG)), { gain: num(params.volume, 0.4) });
    }
    if (typeof params.mergeSound === 'string') ctx.audio.cue(params.mergeSound, timeAtRef(CREEPER.appear, win, SEG), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        items.update(t, win);
        const inside = t > win.in.start && t < win.out.end;
        const f = inside ? refFrameAt(t, win, SEG) : Number.NaN;

        const ps = inside ? lerpKeys(PLUS.s, f) : 0;
        plus.visible = ps > 0;
        if (plus.visible) {
          const [x, y] = refPoint(lerpKeys(PLUS.x, f), lerpKeys(PLUS.y, f), H);
          plus.position.set(x, y, 0);
          plus.scale.setScalar(k * ps);
        }

        const cs = inside ? lerpKeys(CREEPER.s, f) : 0;
        holder.visible = cs > 0;
        if (holder.visible) {
          const [x, y] = refPoint(CREEPER.x, CREEPER.y, H);
          holder.position.set(x, y, 0);
          holder.scale.setScalar(CREEPER.block * k * cs);
          holder.rotation.set(CREEPER.pitch * DEG, CREEPER.yaw * DEG, 0);
          // 电流按游戏刻滚动（一秒 20 刻），从出现那一刻算
          creeper?.setPose({ controls: { age: (Math.max(0, t - timeAtRef(CREEPER.appear, win, SEG)) * 20) } });
        }
      },
      dispose() {
        items.dispose();
        scene.remove(plus);
        scene.remove(holder);
        for (const o of own) o.dispose();
      },
    };
  },
};

export default template;
