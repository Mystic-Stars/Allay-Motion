// C102 并排出示。两件独立的模型在各自的局部合成里投影。
import type { Composition, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { cueFrames, keyPose, SEG, windows } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { params, stage, scene } = ctx;
    const win = windows(stage.fps, params);
    const gap = num(params.gap, 40);
    const delay = num(params.delay, 5 / 60) * 60;
    const scale = num(params.scale, 1);
    const thickness = num(params.thickness, 2);
    const shadow = num(params.shadow, 0.75);
    const unit = Math.min(stage.height / 360, stage.width / (222 + 188 * scale));
    const size = unit * scale;
    const side = Math.ceil(236 * size);
    type Model = InstanceType<SetupContext['THREE']['Object3D']>;
    const keys: { layer: Composition; model: Model; right: boolean; depth: number }[] = [];
    for (const [right, id] of [
      [false, str(params.item1, 'minecraft:trial_key')],
      [true, str(params.item2, 'minecraft:ominous_trial_key')],
    ] as const) {
      if (!id.trim()) continue;
      const handle = await ctx.resources.item(id);
      const model = handle.single({ view: 'model' });
      const layer = ctx.compositions.create({ width: side, height: side });
      layer.scene.add(model);
      layer.setEffects({
        blur: 1.05 * size, shadow, shadowX: 1.85 * size, shadowY: -1.85 * size, shadowRadius: 6.2 * size,
      });
      scene.add(layer.object);
      keys.push({ layer, model, right, depth: handle.kind === 'item' ? thickness : 1 });
    }
    if (typeof params.sound === 'string' && keys.length) {
      for (const frame of cueFrames(delay)) {
        ctx.audio.cue(params.sound, timeAtRef(frame, win, SEG), { gain: num(params.volume, 0.4) });
      }
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const frame = refFrameAt(t, win, SEG);
        for (const { layer, model, right, depth } of keys) {
          const pose = keyPose(frame, right, delay, gap);
          layer.object.visible = t > win.in.start && t < win.out.end && pose.scale > 0;
          if (!layer.object.visible) continue;
          layer.object.position.set((pose.x - 320) * unit, (180 - pose.y) * unit, right ? 1 : 0);
          const edge = 176 * pose.scale * size;
          model.scale.set(edge, edge, edge * depth);
          const angle = -pose.tilt * Math.PI / 180;
          model.rotation.set(0, angle * 0.35, angle, 'ZXY');
        }
      },
      dispose() {
        for (const { layer } of keys) layer.dispose();
      },
    };
  },
};

export default template;
