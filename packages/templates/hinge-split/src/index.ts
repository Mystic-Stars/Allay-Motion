// C200 两半断件 allay.builtin.hinge-split（docs/templates/hinge-split.md）。
// 一件物品从画面下边冒上来、减速停在正中，沿一条锯齿裂缝断成左右两半（断口描白边），两半各自歪一点、分开，越落越快落出画面。
// 轨迹按参考片逐帧量（见 layout.ts）。只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refPoint } from '../../_lib/src/multi-item';
import { lerpKeys, refFrameAt, timeAtRef, type Keys } from '../../_lib/src/ref-track';
import { splitItem } from '../../_lib/src/split-item';
import { overlayWindows } from '../../_lib/src/timing';
import { CRACK, HALVES, SEG, SPLIT_FRAME, UNIT_RATIO, WHOLE } from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.792), num(params.hold, 0.317), num(params.outDuration, 0.908));
    const unit = stage.height * UNIT_RATIO * num(params.scale, 1);
    const handle = await ctx.resources.item(str(params.item, 'minecraft:totem_of_undying'));
    const split = splitItem(ctx, handle, { crack: CRACK, edge: num(params.edge, 0) });

    const volume = num(params.volume, 0.5);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: volume });
    if (typeof params.breakSound === 'string') ctx.audio.cue(params.breakSound, timeAtRef(SPLIT_FRAME, win, SEG), { gain: volume });

    const place = (o: Object3D, x: number, y: number, tilt: number, squash = 1) => {
      const [px, py] = refPoint(x, y, stage.height);
      o.visible = true;
      o.position.set(px, py, 0);
      o.scale.set(unit * squash, unit, unit);
      o.rotation.z = (-tilt * Math.PI) / 180;
    };
    const half = (o: Object3D, k: { x: Keys; y: Keys; tilt: Keys; squash: Keys }, f: number) =>
      place(o, lerpKeys(k.x, f), lerpKeys(k.y, f), lerpKeys(k.tilt, f), lerpKeys(k.squash, f));

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        split.whole.visible = false;
        split.left.visible = false;
        split.right.visible = false;
        if (t <= win.in.start || t >= win.out.end) return;
        const f = refFrameAt(t, win, SEG);
        if (f < SPLIT_FRAME || !split.splittable) {
          // 取不到贴图的物品不断开：整件跟着左半落
          if (f < SPLIT_FRAME) place(split.whole, WHOLE.x, lerpKeys(WHOLE.y, f), 0);
          else half(split.whole, HALVES.left, f);
          return;
        }
        half(split.left, HALVES.left, f);
        half(split.right, HALVES.right, f);
      },
      dispose() {
        split.dispose();
      },
    };
  },
};

export default template;
