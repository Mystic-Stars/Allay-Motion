// C106 四角样品 allay.builtin.sample-quartet（docs/templates/sample-quartet.md）。
// 四件物品排成 2 × 2，按左上、右上、左下、右下一件件弹出来，停着不动，最后按同样的顺序鼓一下收成一点。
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
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.292), num(params.hold, 1.3), num(params.outDuration, 0.292));
    const items = await multiItems(ctx, {
      slots: [
        { param: 'item1', fallback: 'minecraft:netherite_helmet', spriteTilt: 0 },
        { param: 'item2', fallback: 'minecraft:netherite_chestplate', spriteTilt: 0 },
        { param: 'item3', fallback: 'minecraft:netherite_leggings', spriteTilt: 0 },
        { param: 'item4', fallback: 'minecraft:netherite_boots', spriteTilt: 0 },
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
