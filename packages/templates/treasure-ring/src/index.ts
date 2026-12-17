// C325 环围珍物 allay.builtin.treasure-ring（docs/templates/treasure-ring.md）。
// 中间一件物品从下面飞上来，七件物品绕着它从正上方起顺时针一件件弹出来围成一圈，整圈轻轻来回摆，最后按同样的顺序鼓一下收成一点，中间那件最后收。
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
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.425), num(params.hold, 2.517), num(params.outDuration, 0.875));
    const items = await multiItems(ctx, {
      slots: [
        { param: 'item1', fallback: 'minecraft:dragon_breath', spriteTilt: 0, size: 1.3 },
        { param: 'item2', fallback: 'minecraft:light_gray_bundle', spriteTilt: 0 },
        { param: 'item3', fallback: 'minecraft:black_bundle', spriteTilt: 0 },
        { param: 'item4', fallback: 'minecraft:magenta_bundle', spriteTilt: 0 },
        { param: 'item5', fallback: 'minecraft:purple_bundle', spriteTilt: 0 },
        { param: 'item6', fallback: 'minecraft:blue_bundle', spriteTilt: 0 },
        { param: 'item7', fallback: 'minecraft:light_blue_bundle', spriteTilt: 0 },
        { param: 'item8', fallback: 'minecraft:cyan_bundle', spriteTilt: 0 },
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
