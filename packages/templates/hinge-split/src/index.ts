// C200。用原版物品的同一张贴图裁出两个互补半件，整体投影随物品移动。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refPoint } from '../../_lib/src/multi-item';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { splitItem } from '../../_lib/src/split-item';
import { overlayWindows } from '../../_lib/src/timing';
import { BREAK_FRAME, CRACK, LAST_TRACE, pieceAt, SEG, softnessAt, SPLIT_FRAME, UNIT_RATIO, WHOLE } from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold),
      num(params.outDuration, d.outDuration));
    const size = num(params.scale, 1);
    const unit = stage.height * UNIT_RATIO * size;
    const id = str(params.item, 'minecraft:totem_of_undying');
    const handle = await ctx.resources.item(id);
    const split = splitItem(ctx, handle, { crack: CRACK, edge: num(params.edge, 0) });
    const px = stage.height / 360;
    // 合成只包住局部物品，随其上下移动，离开舞台时下沿仍有完整的模糊核。
    const layer = ctx.compositions.create({ width: unit * 1.45 + 116 * px, height: unit * 1.45 + 32 * px });
    layer.scene.add(split.whole, split.left, split.right);
    ctx.scene.add(layer.object);
    const volume = num(params.volume, 0.5);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(4, win, SEG), { gain: volume });
    if (typeof params.breakSound === 'string') ctx.audio.cue(params.breakSound, timeAtRef(BREAK_FRAME, win, SEG), { gain: volume });

    const half = (o: Object3D, pose: ReturnType<typeof pieceAt>, centre: number) => {
      o.visible = true;
      o.position.set((pose.x - WHOLE.x) * px / 3, (centre - pose.y) * px / 3, 0);
      o.scale.set(unit * pose.scale * pose.squash, unit * pose.scale, unit);
      o.rotation.z = -pose.tilt * Math.PI / 180;
    };

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const f = refFrameAt(t, win, SEG);
        split.whole.visible = split.left.visible = split.right.visible = false;
        layer.object.visible = t > win.in.start && t < win.out.end && f > 3.5 && f < LAST_TRACE + 0.5;
        if (!layer.object.visible) return;
        const centre = f <= SPLIT_FRAME ? lerpKeys(WHOLE.y, f) : pieceAt('left', f).y;
        const [x, y] = refPoint(WHOLE.x, centre, stage.height);
        layer.object.position.set(x, y, 0);
        layer.setEffects({
          blur: softnessAt(f) * px, shadow: 0.26, shadowRadius: 8 * px, shadowX: 0, shadowY: 0,
          hue: id === 'minecraft:totem_of_undying' ? 2 : 0,
        });
        layer.setOpacity(Math.min(1, Math.max(0, (LAST_TRACE + 0.5 - f) * 0.56)));
        if (f <= SPLIT_FRAME) {
          split.whole.visible = true;
          split.whole.position.set(0, 0, 0);
          split.whole.scale.setScalar(unit);
          split.whole.rotation.z = 0;
        } else if (split.splittable) {
          half(split.left, pieceAt('left', f), centre);
          half(split.right, pieceAt('right', f), centre);
        } else {
          half(split.whole, pieceAt('left', f), centre);
        }
      },
      dispose() {
        layer.scene.remove(split.whole, split.left, split.right);
        split.dispose();
        layer.dispose();
      },
    };
  },
};

export default template;
