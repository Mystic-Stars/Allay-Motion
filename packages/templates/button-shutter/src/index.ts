// C151 按键合幕。用同一组台阶画两枚相向的箭头，手指绕指尖缩放。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { transitionClock } from '../../_lib/src/transition-clock';
import { HAND, HAND_UNIT, KEY_UNIT } from './shapes';
import { shadows } from './shadow';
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
    const caption = ctx.text.create({ text: target, size: 2.5, font: fontOf(params.font), color: '#FFFFFF', align: 'center' });
    const fit = Math.min(1, 312 / Math.max(1, caption.width), 44 / Math.max(1, caption.height));
    gui.root.add(caption.object);
    const shade = shadows(ctx, gui.root);
    const arrow = (side: number, edge: string) => {
      const q = gui.quads(51, null);
      const u = KEY_UNIT;
      let n = 0;
      for (let row = 0; row < 17; row++) {
        const start = Math.abs(8 - row);
        const strip = (a: number, b: number, hex: string) => {
          q.rect(n, (a - 5.5) * u, (row - 8.5) * u, (b - a) * u, u);
          q.color(n++, hex);
        };
        strip(start, 11, edge);
        if (start < 8) {
          strip(start + 1, 10, row <= 8 ? '#D0D0D0' : '#3F3F3F');
          if (start + 3 < 10) strip(start + 3, 10, rgbOf(params.face, '#909090'));
        }
      }
      q.object.position.x = side * (x + .65) + .65;
      q.commit();
      return q;
    };
    const left = arrow(-1, '#000000');
    const right = arrow(1, '#000000');
    const hit = arrow(1, '#FDFDFD');
    const hand = gui.quads(128, null, 1);
    let i = 0;
    for (const [y, row] of HAND.entries()) {
      for (let start = 0; start < row.length;) {
        let end = start + 1;
        while (row[end] === row[start]) end++;
        if (row[start] !== ' ') {
          hand.rect(i, (start - 6) * HAND_UNIT, y * HAND_UNIT, (end - start) * HAND_UNIT, HAND_UNIT);
          hand.color(i++, row[start] === '#' ? '#000000' : rgbOf(params.pointer, '#FDFDFD'));
        }
        start = end;
      }
    }
    hand.commit();
    clock.cue(7, 'popSound', 'popVolume');
    clock.cue(CUT);
    clock.cue(120, 'exitSound', 'exitVolume');
    return {
      duration: clock.duration, cutTime: clock.cutTime,
      update(t) {
        const { f, visible, full } = clock.sample(t);
        gui.root.visible = visible;
        const p = buttonPose(f);
        curtain.object.position.x = full ? 0 : (1 - p.sweep) * (stage.width / k + 4);
        caption.object.visible = !!target && p.sweep >= 0.5 && p.sweep <= 1.5 && p.pressed;
        caption.object.scale.setScalar(fit * Math.max(0, 1 - 2 * Math.abs(p.sweep - 1)));
        shade.left.update(left.object.position.x, 0, p.scale);
        shade.right.update(right.object.position.x, 0, p.scale);
        left.object.scale.setScalar(p.scale);
        right.object.scale.set(-p.scale, p.scale, 1);
        hit.object.scale.set(-p.scale, p.scale, 1);
        right.object.visible = !p.pressed;
        hit.object.visible = p.pressed;
        const tipX = x + p.tipX, tipY = p.tipY - 180;
        shade.hand.update(tipX, tipY, p.hand, p.angle, p.alpha, right.object.position.x, KEY_UNIT * p.scale);
        hand.object.position.x = tipX;
        hand.object.position.y = -tipY;
        hand.object.rotation.z = -p.angle;
        hand.object.scale.setScalar(p.hand);
        hand.setOpacity(p.alpha);
      },
      dispose() {
        shade.dispose();
        for (const layer of [curtain, left, right, hit, hand]) layer.dispose();
      },
    };
  },
};
export default template;
