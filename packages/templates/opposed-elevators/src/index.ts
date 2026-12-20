import type { Composition, CompositionEffects, SetupContext, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { flight, layout, SEG, SLOTS } from './layout';

const DEG = Math.PI / 180;

// r1 以第 38–83 帧无边缘的色块校准。仅校正原演示的物品，替换后保留其本色。
function grade(id: string): CompositionEffects {
  if (id === 'minecraft:gold_ingot') return { brightness: -0.014, contrast: 0.049, hue: 2.1, saturation: -0.086 };
  if (id === 'minecraft:diamond') return { brightness: 0.022, contrast: 0.026, hue: -5.9, saturation: -0.051 };
  return { brightness: id === 'minecraft:iron_ingot' ? -0.002 : 0 };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext) {
    const { params, stage, THREE } = ctx;
    const defaults = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, defaults.inDuration), num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration));
    const { unit, side } = layout(stage.width, stage.height, num(params.scale, 1));
    const yaw = num(params.yaw, 0) * DEG;
    const offset = side * 0.0424;
    const layers: { layer: Composition; pivot: InstanceType<SetupContext['THREE']['Group']>; delay: number }[] = [];
    for (const [i, slot] of SLOTS.entries()) {
      const id = str(params[`item${i + 1}`], slot.id).trim();
      if (!id) continue;
      const handle = await ctx.resources.item(id);
      const object = handle.single({ view: 'model' });
      const pivot = new THREE.Group();
      object.rotation.y = yaw;
      if (handle.kind === 'item') object.scale.z = num(params.thickness, 2);
      pivot.scale.setScalar(side);
      pivot.add(object);

      // 每件独立投影，保持右下方向。画布取整到偶数像素，转动时中心不漂移。
      const extent = handle.kind === 'item' ? 1.62 : 1.86;
      const size = 2 * Math.ceil(side * extent * stage.pixelScale / 2) / stage.pixelScale;
      const layer = ctx.compositions.create({ width: size, height: size });
      layer.scene.add(pivot);
      layer.setEffects({ ...grade(id), shadow: num(params.shadow, 0.4), shadowX: offset, shadowY: -offset, shadowRadius: 0 });
      layer.object.position.x = (slot.x - 320) * unit;
      ctx.scene.add(layer.object);
      layers.push({ layer, pivot, delay: slot.delay });
      if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(slot.enter, win, SEG), { gain: num(params.volume, 0.4) });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const frame = refFrameAt(t, win, SEG);
        for (const { layer, pivot, delay } of layers) {
          const pose = flight(frame - delay);
          layer.object.visible = pose !== null && t > win.in.start && t < win.out.end;
          if (!pose) continue;
          layer.object.position.y = (180 - pose.y) * stage.height / 360;
          pivot.rotation.z = -pose.tilt * DEG;
        }
      },
      dispose() {
        for (const { layer } of layers) layer.dispose();
      },
    };
  },
};

export default template;
