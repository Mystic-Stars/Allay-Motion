// C102 并排出示。两件独立的模型在各自的局部合成里投影。
import type { Composition, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { cueFrames, keyFinish, keyPose, SEG, windows } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { params, stage, scene } = ctx;
    const win = windows(stage.fps, params);
    const gap = num(params.gap, 40);
    const delay = num(params.delay, 5 / 60) * 60;
    const scale = num(params.scale, 1);
    const thickness = num(params.thickness, 2);
    const shadow = num(params.shadow, 0.75);
    const unit = Math.min(stage.height / 360, stage.width / (80 + 366 * scale));
    const size = unit * scale;
    const side = Math.ceil(236 * size);
    type Model = InstanceType<SetupContext['THREE']['Object3D']>;
    const keys: {
      layer: Composition; model: Model; right: boolean; depth: number; finish: ReturnType<typeof keyFinish>;
    }[] = [];
    for (const [right, id] of [
      [false, str(params.item1, 'minecraft:trial_key')],
      [true, str(params.item2, 'minecraft:ominous_trial_key')],
    ] as const) {
      if (!id.trim()) continue;
      const handle = await ctx.resources.item(id);
      const model = handle.single({ view: 'model' });
      const layer = ctx.compositions.create({ width: side, height: side });
      layer.scene.add(model);
      scene.add(layer.object);
      keys.push({
        layer, model, right, depth: handle.kind === 'item' ? thickness : 1,
        finish: keyFinish(id.trim(), params.colorMatch !== false),
      });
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
        for (const { layer, model, right, depth, finish } of keys) {
          const pose = keyPose(frame, right, delay, gap);
          layer.object.visible = t > win.in.start && t < win.out.end && pose.scale > 0;
          if (!layer.object.visible) continue;
          // 整组缩放时同步拉开中心，单件回弹仍绕自身中心。小轮廓的投影也随之缩短。
          layer.object.position.set((pose.x - 320) * size, (180 - pose.y) * size, right ? 1 : 0);
          const factor = pose.scale * size;
          layer.setEffects({
            ...finish, blur: 0.54 * factor, shadow: 1 - (1 - shadow) ** 3,
            shadowX: factor, shadowY: -1.3 * factor, shadowRadius: 6.28 * factor,
          });
          const edge = 174.85 * factor;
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
