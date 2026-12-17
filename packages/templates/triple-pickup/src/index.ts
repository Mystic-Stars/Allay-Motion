// C107 三拍拾取 allay.builtin.triple-pickup（docs/templates/triple-pickup.md）。
// 三枚圆东西从左往右一拍一个弹出来、叠成一排（中间那枚在最前面），整组上下轻轻漂，最后左、中、右先后鼓一下收成一点。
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
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.558), num(params.hold, 2.333), num(params.outDuration, 0.525));
    const items = await multiItems(ctx, {
      slots: [
        { param: 'item1', fallback: 'minecraft:music_disc_blocks', spriteTilt: 0 },
        { param: 'item2', fallback: 'minecraft:music_disc_13', spriteTilt: 0, z: 100 },
        { param: 'item3', fallback: 'minecraft:music_disc_mall', spriteTilt: 0 },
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
