// C208 拾物垒堆 allay.builtin.loot-pile（docs/templates/loot-pile.md）。
// 五件物品一件接一件在原地弹出来、歪歪斜斜地叠成一堆，停着不动，最后一起鼓一下再先后收成一点。
// 右下各有一层淡淡的投影。轨迹按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { multiItems } from '../../_lib/src/multi-item';
import { overlayWindows } from '../../_lib/src/timing';
import { SEG, TRACKS, UNIT_RATIO } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.342), num(params.hold, 3.233), num(params.outDuration, 0.492));
    const items = await multiItems(ctx, {
      slots: [
        { param: 'item1', fallback: 'minecraft:honey_bottle', spriteTilt: 0, size: 0.97, z: 300 },
        { param: 'item2', fallback: 'minecraft:diamond_sword', spriteTilt: 0, size: 1.09, z: 400 },
        { param: 'item3', fallback: 'minecraft:totem_of_undying', spriteTilt: 0, z: 200 },
        { param: 'item4', fallback: 'minecraft:diamond_pickaxe', spriteTilt: 0, size: 1.01 },
        { param: 'item5', fallback: 'minecraft:gold_ingot', spriteTilt: 0, size: 1.15, z: 100 },
      ],
      tracks: TRACKS,
      seg: SEG,
      unitRatio: UNIT_RATIO,
      thickness: 2,
      shadow: 0.3,
    });

    if (typeof params.sound === 'string') for (const at of items.appearTimes(win)) ctx.audio.cue(params.sound, at, { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        items.update(t, win);
      },
      dispose() {
        items.dispose();
      },
    };
  },
};

export default template;
