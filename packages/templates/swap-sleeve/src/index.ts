// C203 换物套筒 allay.builtin.swap-sleeve（docs/templates/swap-sleeve.md）。
// 旧的一件从中心冒出来、慢慢长大，再加速冲到原大的那一刻一下子换成新的一件（不交叉溶解），新的一件冲过一点、回落再回原大，
// 停一会儿后越缩越快地收没。方块按物品栏里的斜视角画（参考片就是斜视角的方块）。轨迹按参考片量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refPoint } from '../../_lib/src/multi-item';
import { lerpKeys, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { CENTER, ITEM_SIZE, SEG, SWAP, swapState } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { scene, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.292), num(params.hold, 0.25), num(params.outDuration, 0.333));
    const H = stage.height;
    const size = ITEM_SIZE * (H / 1080) * num(params.scale, 1);
    const [x, y] = refPoint(CENTER.x, CENTER.y, H);

    const make = async (key: string, fallback: string) => {
      const o = (await ctx.resources.item(str(params[key], fallback))).single({ view: 'gui' });
      o.position.set(x, y, 0);
      o.visible = false;
      scene.add(o);
      return o;
    };
    const before = await make('before', 'minecraft:iron_block');
    const after = await make('after', 'minecraft:diamond_block');

    const volume = num(params.volume, 0.4);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(SEG.inStart, win, SEG), { gain: volume });
    if (typeof params.swapSound === 'string') ctx.audio.cue(params.swapSound, timeAtRef(SWAP, win, SEG), { gain: volume });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const on = t > win.in.start && t < win.out.end;
        before.visible = false;
        after.visible = false;
        if (!on) return;
        const s = swapState(refFrameAt(t, win, SEG), lerpKeys);
        if (s.scale <= 0) return;
        const o = s.which === 'before' ? before : after;
        o.visible = true;
        o.scale.setScalar(size * s.scale);
      },
      dispose() {},
    };
  },
};

export default template;
