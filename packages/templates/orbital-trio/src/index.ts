// C108 三件环行 allay.builtin.orbital-trio（docs/templates/orbital-trio.md）。
// 三个斜着看的方块一个接一个转着弹出来：先到的往左让，三个排成一行停着，最后从右往左先后收成一点。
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
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.725), num(params.hold, 1.567), num(params.outDuration, 0.358));
    const items = await multiItems(ctx, {
      slots: [
        { param: 'item1', fallback: 'minecraft:fletching_table', spriteTilt: 0 },
        { param: 'item2', fallback: 'minecraft:barrel', spriteTilt: 0 },
        { param: 'item3', fallback: 'minecraft:smithing_table', spriteTilt: 0 },
      ],
      tracks: TRACKS,
      seg: SEG,
      unitRatio: UNIT_RATIO,
      thickness: 1,
      shadow: 0,
      block: { yaw: 25, pitch: 20 },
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
