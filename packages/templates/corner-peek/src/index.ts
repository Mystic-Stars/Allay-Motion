// C317 角落探签 allay.builtin.corner-peek（docs/templates/corner-peek.md）。
// 一件有厚度的物品（默认原版弩，横着摆）一下子弹出来、冲过头再回到原大，停着时慢慢长大一点，最后收成一点。
// 右下有一层淡淡的投影。轨迹按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { trackedItem } from '../../_lib/src/item-track';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, LENGTH_RATIO, poseAt } from './layout';

/** 原版弩的贴图里长轴从左上斜到右下；参考片里弩头朝左，所以左右翻过来，翻过来后长轴顺时针偏离竖直 45° */
const SPRITE_TILT = 45;
/** 弩图标的主轴长约是图标边长的 1.3 倍 */
const SPRITE_LENGTH = 1.3;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.217), num(params.hold, 1.467), num(params.outDuration, 0.367));
    const overshoot = num(params.overshoot, 0.077);
    const unit = (stage.height * LENGTH_RATIO * num(params.scale, 1)) / SPRITE_LENGTH;
    const handle = await ctx.resources.item(str(params.item, 'minecraft:crossbow'));
    const item = trackedItem(ctx, handle, { spriteTilt: SPRITE_TILT, unit, thickness: num(params.thickness, 3), shadow: num(params.shadow, 0.3), mirror: true });

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        item.update(poseAt(t, win, stage.height, overshoot));
      },
      dispose() {
        item.dispose();
      },
    };
  },
};

export default template;
