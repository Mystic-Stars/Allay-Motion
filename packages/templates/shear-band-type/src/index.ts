import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, letterAt, sample } from './layout';
import { buildLetters } from './letters';

const template: TemplateModule = {
  setup(ctx) {
    const { stage, params } = ctx;
    const clock = recipeClock(ctx, SEG);
    for (const frame of CUES) clock.cue(frame);
    const font = fontOf(params.font);
    const text = str(params.line, '').trim();
    const ink = rgbOf(params.ink, '#00E6FD');
    const unit = Math.min(stage.width / 640, stage.height / 360);
    const shift = num(params.shift, 10) / 10;
    const bands = num(params.bands, 3);
    const letters = buildLetters(ctx, text, font, ink, bands);
    letters.group.scale.setScalar(unit);
    ctx.scene.add(letters.group);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const state = sample(f);
        letters.group.visible = visible && state.visible;
        if (!letters.group.visible) return;
        letters.group.position.y = -(27 + state.drop) * unit;
        for (const [i, letter] of letters.glyphs.entries()) {
          const pose = letterAt(f, i, letters.glyphs.length);
          letter.mesh.visible = pose.height > 0;
          const scale = pose.height / 49;
          letter.place(letter.center + pose.shift * shift, scale, state.stretch);
        }
      },
      dispose: letters.dispose,
    };
  },
};
export default template;
