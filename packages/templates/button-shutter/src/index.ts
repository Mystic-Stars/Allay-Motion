// C151 按键合幕。用同一组台阶画两枚相向的箭头，手指绕指尖缩放。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, rgbOf, str, textAtScale } from '../../_lib/src/gui-kit';
import { transitionClock } from '../../_lib/src/transition-clock';
import { controls } from './shadow';
import { buttonPose, CUT, SEG } from './layout';

const template: TemplateModule = {
  setup(ctx) {
    const { params, stage } = ctx;
    const clock = transitionClock(ctx, SEG, CUT);
    const gui = createGui(ctx, 1);
    const k = Math.min(stage.width / 640, stage.height / 360);
    gui.root.scale.setScalar(k);
    const x = stage.width / (2 * k) - 37 - num(params.keyGap, 16);
    const curtain = gui.quads(1, null, -10);
    curtain.rect(0, -stage.width / (2 * k) - 2, -stage.height / (2 * k) - 2, stage.width / k + 4, stage.height / k + 4);
    curtain.color(0, rgbOf(params.backdropColor, '#929292'));
    curtain.commit();
    curtain.object.visible = params.solidBackdrop === true;
    const target = str(params.target, '').trim();
    const caption = textAtScale(ctx, { text: target, size: 2.5, font: fontOf(params.font), color: '#FFFFFF', align: 'center' }, k);
    const fit = Math.min(1, 312 / Math.max(1, caption.width), 44 / Math.max(1, caption.height));
    gui.root.add(caption.object);
    caption.object.position.z = 1;
    const buttons = controls(ctx, gui.root, x);
    clock.cue(7, 'popSound', 'popVolume');
    clock.cue(CUT);
    clock.cue(120, 'exitSound', 'exitVolume');
    return {
      duration: clock.duration, cutTime: clock.cutTime,
      update(t) {
        const { f, visible, full } = clock.sample(t);
        gui.root.visible = visible;
        const center = clock.sample(Math.round(t * stage.fps) / stage.fps).f;
        const p = buttonPose(f, Math.round(center));
        curtain.object.position.x = full ? 0 : (1 - p.sweep) * (stage.width / k + 4);
        caption.object.visible = !!target && p.sweep >= 0.5 && p.sweep <= 1.5 && p.pressed;
        caption.object.scale.setScalar(fit * Math.max(0, 1 - 2 * Math.abs(p.sweep - 1)));
        buttons.update(p);
      },
      dispose() {
        buttons.dispose();
        curtain.dispose();
      },
    };
  },
};
export default template;
