// D025 世界地图。路线、轨道、站点和镜头始终依据同一条弧长表。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { imageAspect } from '../../_lib/src/channel-image';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { atlas } from './atlas';
import { mapLayout, travelAt, travelTiming, viewAt } from './layout';
import { railway } from './railway';
import { journey, worldSize } from './route';
import { stationLayer } from './stations';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const plan = travelTiming(stage.fps, params);
    const id = str(params.mapImage, '').trim();
    const [image, icon, structure] = await Promise.all([
      id ? ctx.resources.texture(id, { optional: true, filter: 'linear' }) : null,
      ctx.resources.item(str(params.stationIcon, 'minecraft:minecart'), { optional: true }),
      bool(params.showOutpost, false)
        ? ctx.resources.structure(str(params.structure, ''), { optional: true, shading: true })
        : null,
    ]);
    const animation = image ? ctx.resources.animation(image) : null;
    const aspect = animation ? animation.frameWidth / animation.frameHeight : image ? imageAspect(image) : 16 / 9;
    const trip = journey(params, worldSize(aspect));
    const layout = mapLayout(stage, params, trip, image !== null);
    const sheet = atlas(ctx, layout, image);
    const rails = railway(ctx, layout);
    const stops = stationLayer(ctx, layout, icon, structure);
    const root = new THREE.Object3D();
    root.add(sheet.object, rails.root, stops.root);
    ctx.scene.add(root);

    const gain = num(params.volume, 0.7);
    if (typeof params.panSound === 'string' && gain > 0) {
      ctx.audio.cue(params.panSound, plan.roll.start, { gain });
    }
    const travelGain = num(params.travelVolume, 0.8);
    if (typeof params.travelSound === 'string' && travelGain > 0) {
      ctx.audio.cue(params.travelSound, plan.travel.end, { gain: travelGain });
    }

    return {
      duration: plan.duration,
      cutTime: plan.cutTime,
      update(t: number) {
        const frame = travelAt(plan, t);
        const view = viewAt(layout, frame);
        root.visible = frame.visible;
        sheet.update(t, view, frame);
        rails.update(view, frame);
        stops.update(view, frame);
      },
      dispose() {
        ctx.scene.remove(root);
        stops.dispose();
        rails.dispose();
        sheet.dispose();
      },
    };
  },
};

export default template;
