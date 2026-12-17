// C181 悬点拾光 allay.builtin.hover-spark-token（docs/templates/hover-spark-token.md）。
// 一件有厚度的物品（默认原版弓）从一点长出来、冲过头再回到原大，斜着慢慢上下浮动；中途一道白光从下端扫到上端；
// 最后缩成一点。右下有一层淡淡的投影。轨迹按参考片逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { trackedItem } from '../../_lib/src/item-track';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, LENGTH_RATIO, poseAt } from './layout';

/** 原版弓的贴图是斜 45° 的 */
const SPRITE_TILT = 45;
/** 弓图标的主轴长约是图标边长的 1.3 倍 */
const SPRITE_LENGTH = 1.3;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.167), num(params.hold, 4.067), num(params.outDuration, 0.65));
    const overshoot = num(params.overshoot, 0.054);
    const bob = bool(params.float, true) ? 1 : 0;
    const sheen = bool(params.sheen, true);
    const unit = (stage.height * LENGTH_RATIO * num(params.scale, 1)) / SPRITE_LENGTH;
    const handle = await ctx.resources.item(str(params.item, 'minecraft:bow'));
    const item = trackedItem(ctx, handle, { spriteTilt: SPRITE_TILT, unit, thickness: num(params.thickness, 3), shadow: num(params.shadow, 0.3), sheen });

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = poseAt(t, win, stage.height, overshoot, bob);
        item.update(sheen ? p : { ...p, sheen: undefined });
      },
      dispose() {
        item.dispose();
      },
    };
  },
};

export default template;
