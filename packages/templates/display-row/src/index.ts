// C217 一字陈列 allay.builtin.display-row（docs/templates/display-row.md）。
// 十个斜着看的潜影盒从左往右一个接一个弹出来排成一行，一道波从左往右轻轻起伏，最后从左往右先后收成一点。
// 轨迹按参考片逐帧量（见 layout.ts）。潜影盒是实体模型（盖子合着），取不到时退回紫珀块。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { multiItems } from '../../_lib/src/multi-item';
import { overlayWindows } from '../../_lib/src/timing';
import { SEG, TRACKS, UNIT_RATIO } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.433), num(params.hold, 0.85), num(params.outDuration, 1.317));
    const boxes = await multiItems(ctx, {
      slots: [
        { param: 'color1', fallback: 'yellow', spriteTilt: 0 },
        { param: 'color2', fallback: 'red', spriteTilt: 0, z: 300 },
        { param: 'color3', fallback: 'magenta', spriteTilt: 0, z: 600 },
        { param: 'color4', fallback: 'purple', spriteTilt: 0, z: 900 },
        { param: 'color5', fallback: 'blue', spriteTilt: 0, z: 1200 },
        { param: 'color6', fallback: 'cyan', spriteTilt: 0, z: 1500 },
        { param: 'color7', fallback: 'light_blue', spriteTilt: 0, z: 1800 },
        { param: 'color8', fallback: 'lime', spriteTilt: 0, z: 2100 },
        { param: 'color9', fallback: 'white', spriteTilt: 0, z: 2400 },
        { param: 'color10', fallback: 'default', spriteTilt: 0, z: 2700 },
      ],
      tracks: TRACKS,
      seg: SEG,
      unitRatio: UNIT_RATIO,
      thickness: 1,
      shadow: 0,
      block: { yaw: 45, pitch: 25 },
      shulker: { fallbackBlock: 'minecraft:purpur_block' },
    });

    if (typeof params.sound === 'string') for (const at of boxes.appearTimes(win)) ctx.audio.cue(params.sound, at, { gain: num(params.volume, 0.3) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        boxes.update(t, win);
      },
      dispose() {
        boxes.dispose();
      },
    };
  },
};

export default template;
