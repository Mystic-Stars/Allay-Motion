// C218 对向升降 allay.builtin.opposed-elevators（docs/templates/opposed-elevators.md）。
// 三件物品从画面下边先后斜着升上来，到顶后一边摆正一边慢慢落下去，再先后沉出画面下边。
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
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.558), num(params.hold, 1.233), num(params.outDuration, 0.458));
    const items = await multiItems(ctx, {
      slots: [
        { param: 'item1', fallback: 'minecraft:gold_ingot', spriteTilt: 0 },
        { param: 'item2', fallback: 'minecraft:diamond', spriteTilt: 0 },
        { param: 'item3', fallback: 'minecraft:iron_ingot', spriteTilt: 0 },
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
