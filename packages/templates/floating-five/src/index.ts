// C132 五点悬浮列。合成只包住一件模型及其软影，避免相邻的阴影穿透前景。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refDurations, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { bookLight, itemFinish } from './finish';
import { FLIGHTS, SEG, UNIT, rowPose, rowUnit } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const timing = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, timing.inDuration), num(params.hold, timing.hold), num(params.outDuration, timing.outDuration));
    const size = num(params.scale, 1);
    const step = num(params.step, 48);
    const bob = num(params.bob, 9);
    const thickness = num(params.thickness, 1);
    const unit = rowUnit(stage.width, stage.height, step, size);
    const items: { i: number; light: ReturnType<typeof bookLight> | null; layer: ReturnType<SetupContext['compositions']['create']> }[] = [];
    for (const [i, flight] of FLIGHTS.entries()) {
      const id = str(params[`item${i + 1}`], flight.id).trim();
      if (!id) continue;
      const handle = await ctx.resources.item(id);
      const model = handle.single({ view: 'model' });
      const side = 144 * unit;
      const layer = ctx.compositions.create({ width: side, height: side });
      const edge = UNIT * unit;
      if (handle.kind === 'block') {
        model.rotation.set(Math.PI / 6, Math.PI / 4, 0);
        model.scale.setScalar(edge * 0.62);
      } else {
        // 默认正对镜头。加厚时同时转出侧壁，基础物品仍由资源栈负责挤出和附魔。
        model.rotation.y = (thickness - 1) * Math.PI / 90;
        model.scale.set(edge, edge, edge * thickness);
      }
      const light = id === 'minecraft:enchanted_book' ? bookLight(ctx, model) : null;
      layer.scene.add(model);
      layer.setEffects({
        ...itemFinish(id, num(params.shadow, 0.5)),
        shadowX: 0, shadowY: -unit, shadowRadius: 13 * unit,
      });
      // f75–77 瓶塞先盖住钻石下沿，接着从绿宝石前面划过。
      layer.object.renderOrder = i + 1;
      ctx.scene.add(layer.object);
      items.push({ i, layer, light });
      if (typeof params.sound === 'string') {
        ctx.audio.cue(params.sound, timeAtRef(flight.start, win, SEG), { gain: num(params.volume, 0.4) });
      }
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        for (const { i, layer, light } of items) {
          const pose = rowPose(i, t, win, bob, step);
          light?.update(pose.f);
          layer.object.visible = pose.scale > 0;
          layer.object.position.set((pose.x - 320) * unit, (180 - pose.y) * stage.height / 360, 0);
          layer.object.scale.setScalar(size * pose.scale);
        }
      },
      dispose() {
        for (const { layer, light } of items) {
          light?.dispose();
          layer.dispose();
        }
      },
    };
  },
};

export default template;
