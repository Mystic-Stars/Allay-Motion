// C208。物件分别合成，剑尖、瓶沿和镐柄的柔影落在各自遮住的物品上。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refDurations, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { PILE, SEG, itemOptics, pilePose, pileUnit } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { params, stage } = ctx;
    const timing = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, timing.inDuration), num(params.hold, timing.hold), num(params.outDuration, timing.outDuration));
    const size = num(params.scale, 1);
    const unit = pileUnit(stage.width, stage.height, size);
    const thickness = num(params.thickness, 1);
    const layers: { index: number; layer: ReturnType<SetupContext['compositions']['create']> }[] = [];

    for (const [index, item] of PILE.entries()) {
      const id = str(params[`item${index + 1}`], item.id).trim();
      if (!id) continue;
      const handle = await ctx.resources.item(id);
      const model = handle.single({ view: 'model' });
      const side = unit * 192;
      const layer = ctx.compositions.create({ width: side, height: side });
      const edge = unit * item.edge;
      const roll = -item.tilt * Math.PI / 180;
      if (handle.kind === 'block') {
        model.scale.setScalar(edge * 0.63);
        model.rotation.set(Math.PI / 6, Math.PI / 4, roll, 'ZXY');
      } else {
        const optics = itemOptics(index, id);
        if (optics) {
          model.position.set(optics.dx * unit, -optics.dy * unit, 0);
          model.traverse((node) => {
            if (node instanceof ctx.THREE.Mesh && node.material instanceof ctx.THREE.MeshBasicMaterial) {
              const [red, green, blue] = optics.gain;
              node.material.color.setRGB(red, green, blue);
            }
          });
        }
        model.scale.set(edge, edge, edge * thickness);
        model.rotation.set(0, (thickness - 1) * Math.PI / 90, roll, 'ZXY');
      }
      layer.scene.add(model);
      layer.setEffects({ shadow: num(params.shadow, 0.33), shadowX: 0, shadowY: 0, shadowRadius: 10.5 * unit });
      layer.object.renderOrder = item.order;
      ctx.scene.add(layer.object);
      layers.push({ index, layer });
      if (typeof params.sound === 'string') {
        const gain = num(params.volume, 0.4);
        ctx.audio.cue(params.sound, timeAtRef(8 + index * 13, win, SEG), { gain });
        if (item.last === 299 || item.last === 303 || item.last === 307) {
          ctx.audio.cue(params.sound, timeAtRef(item.last, win, SEG), { gain });
        }
      }
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        for (const { index, layer } of layers) {
          const pose = pilePose(index, t, win);
          layer.object.visible = pose.scale > 0;
          layer.object.position.set((pose.x - 320) * unit, (180 - pose.y) * unit, 0);
          layer.object.scale.setScalar(pose.scale * size);
        }
      },
      dispose() {
        for (const { layer } of layers) layer.dispose();
      },
    };
  },
};

export default template;
