import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { fragment } from './fragment';
import { letterStrip } from './letters';
import { anchorY, CUES, SEG, sample } from './layout';

const template: TemplateModule = {
  setup(ctx) {
    const { params } = ctx;
    const clock = recipeClock(ctx, SEG);
    for (const f of CUES) clock.cue(f);
    const font = fontOf(params.font);
    const title = letterStrip(ctx, str(params.place, ''), font, false);
    const captionFont = fontOf(params.captionFont);
    const caption = letterStrip(ctx, str(params.caption, ''), captionFont, true);
    const tilt = num(params.tilt, 0);
    const frame = { value: 0 };
    const widthScale = { value: 1 };
    const captionScale = { value: 1 };
    const heightScale = { value: 1 };
    const ruleRadius = { value: 0 };
    const showTitle = { value: false };
    const showCaption = { value: false };
    const showRule = { value: false };
    const sheet = shaderQuad(ctx, {
      fragment,
      uniforms: {
        letters: { value: title.texture },
        heading: { value: caption.texture },
        titleWidth: { value: title.width },
        captionWidth: { value: caption.width },
        tilt: { value: tilt },
        anchor: { value: anchorY(tilt, title.width, caption.width) },
        offset: { value: num(params.offset, 34) - 34 },
        accent: { value: linearColor(ctx, params.accent, '#E217FA') },
        shadow: { value: font.shadow === false ? 0 : 1 },
        captionShadow: { value: captionFont.shadow ? 1 : 0 },
        frame, widthScale, captionScale, heightScale, ruleRadius, showTitle, showCaption, showRule,
      },
    });
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const state = sample(f);
        frame.value = f;
        widthScale.value = state.width;
        captionScale.value = state.captionWidth;
        heightScale.value = state.height;
        ruleRadius.value = state.radius;
        showTitle.value = state.title && title.width > 0;
        showCaption.value = state.caption && caption.width > 0;
        showRule.value = state.rule && title.width > 0;
        sheet.mesh.visible = visible && (showTitle.value || showCaption.value || showRule.value);
      },
      dispose() {
        ctx.scene.remove(sheet.mesh);
        sheet.dispose();
        title.texture.dispose();
        caption.texture.dispose();
      },
    };
  },
};

export default template;
