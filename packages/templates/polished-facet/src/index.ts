// C128 抛光棱面 allay.builtin.polished-facet（docs/templates/polished-facet.md）。
// 一件有厚度的物品（默认原版紫水晶碎片）从画面下边外面升上来，边升边从侧面翻到正面、冲过头再回到原大，
// 停留时慢慢转；退出时往回转、再翻成侧面，一边翻一边掉出画面下边。右下有一层淡淡的投影。轨迹按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { trackedItem } from '../../_lib/src/item-track';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, LENGTH_RATIO, poseAt } from './layout';

/** 原版紫水晶碎片的贴图是斜 45° 的 */
const SPRITE_TILT = 45;
/** 碎片图标的主轴长约是图标边长的 1.25 倍 */
const SPRITE_LENGTH = 1.25;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.167), num(params.hold, 1.5), num(params.outDuration, 1.033));
    const overshoot = num(params.overshoot, 0.139);
    const unit = (stage.height * LENGTH_RATIO * num(params.scale, 1)) / SPRITE_LENGTH;
    const handle = await ctx.resources.item(str(params.item, 'minecraft:amethyst_shard'));
    const item = trackedItem(ctx, handle, { spriteTilt: SPRITE_TILT, unit, thickness: num(params.thickness, 3), shadow: num(params.shadow, 0.3) });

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
