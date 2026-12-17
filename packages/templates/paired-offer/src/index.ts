// C102 并排出示 allay.builtin.paired-offer（docs/templates/paired-offer.md）。
// 两件有厚度的物品（默认原版的试炼钥匙和不祥试炼钥匙）一前一后弹出来、并排停着轻轻上下浮动，最后先后收成一点。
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
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.408), num(params.hold, 2.483), num(params.outDuration, 0.425));
    const items = await multiItems(ctx, {
      slots: [
        { param: 'item1', fallback: 'minecraft:trial_key', spriteTilt: 0 },
        { param: 'item2', fallback: 'minecraft:ominous_trial_key', spriteTilt: 0 },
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
