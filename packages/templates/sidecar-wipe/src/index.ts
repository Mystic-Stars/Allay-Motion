// C211 物件领幕。先横向拉开，再从同侧扫回。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { transitionClock } from '../../_lib/src/transition-clock';
import { CUT, entranceFrame, itemPose, SEG } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params } = ctx;
    const clock = transitionClock(ctx, SEG, CUT);
    const item = await ctx.resources.item(str(params.item, 'minecraft:totem_of_undying'), { optional: true });
    const icon = item?.single({ view: 'gui' }) ?? ctx.text.create({ text: '◆', size: 0.12, align: 'center', color: '#FFCB58', font: 'embedded:default' }).object;
    const sign = params.direction === 'right' ? -1 : 1;
    const k = Math.min(stage.width / 640, stage.height / 360);
    const gui = createGui(ctx, 1);
    const curtain = gui.quads(1, null, -600);
    curtain.rect(0, -stage.width / 2 - 3, -stage.height / 2 - 3, stage.width + 6, stage.height + 6);
    curtain.color(0, rgbOf(params.backdropColor, '#B97935'));
    curtain.commit();
    curtain.object.visible = params.solidBackdrop === true;
    gui.put(icon, 0, 0);
    const lead = num(params.lead, 38) - 38;
    clock.cue(8);
    clock.cue(37, 'pullSound', 'pullVolume');
    clock.cue(69, 'passSound', 'passVolume');
    return {
      duration: clock.duration, cutTime: clock.cutTime,
      update(t) {
        const { f, visible, full } = clock.sample(t);
        const opening = entranceFrame(f, t * stage.fps);
        const p = itemPose(opening);
        gui.root.visible = visible || (f === 0 && opening > 0);
        icon.scale.setScalar(k * p.size);
        icon.position.x = sign * ((p.x - 320) * (stage.width / 640) - k * lead * Math.max(0, 1 - Math.abs(f - 40) / 13));
        icon.rotation.z = -sign * p.tilt * Math.PI / 180;
        curtain.object.position.x = full ? 0 : sign * p.wipe * (stage.width + 6);
      },
      dispose() { curtain.dispose(); },
    };
  },
};
export default template;
