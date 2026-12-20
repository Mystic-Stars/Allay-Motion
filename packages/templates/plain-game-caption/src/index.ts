import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { captionAt, captionFit, captionSpacing, SEG } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { scene, params, stage, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const size = num(params.size, 4);
    const shadow = params.shadow !== false;
    const root = new THREE.Group();
    scene.add(root);
    const line = str(params.line, ''), description = str(params.description, '');
    function row(text: string, main: boolean, paired: boolean) {
      if (!text.trim()) return null;
      const base = fontOf(main ? params.font : params.descriptionFont);
      const font = { ...base, bold: main || base.bold === true, shadow };
      const color = main ? rgbOf(params.ink, '#FF55FF') : '#FFFFFF';
      const object = new THREE.Group();
      root.add(object);
      object.position.y = paired ? size * (main ? 2.88 : -6.66) : 0;
      // 拉丁位图字逐字按实际步进排版。其他文字、样式串和外部字体保持整行塑形。
      const bitmap = base.family === 'embedded:default' || base.family === 'minecraft:default';
      if (!bitmap || !/^[ -~]+$/.test(text) || base.italic || base.underline || base.strikethrough || base.outline) {
        const line = ctx.text.create({ text, font, size: size * (main ? 1.38 : .79), align: 'center', color });
        object.add(line.object);
        return { object, width: line.width, height: line.height, setOpacity: (a: number) => line.setOpacity(a) };
      }
      const letters = [...text.trim()].map(ch => ch === ' ' ? null : ctx.text.create({
        text: ch, font, size, align: 'left', color,
      }));
      const spacing = captionSpacing(letters.map(g => g ? g.width / size : 0), size, main);
      const sy = main ? 1.38 : .79;
      let height = 0;
      for (const [i, g] of letters.entries()) {
        if (!g) continue;
        g.object.scale.set(spacing.cell / size, sy, 1);
        g.object.position.x = spacing.x[i]!;
        height = Math.max(height, g.height * sy);
        object.add(g.object);
      }
      return { object, width: spacing.width + (shadow ? 2 * spacing.cell : 0), height,
        setOpacity: (a: number) => { for (const g of letters) g?.setOpacity(a); } };
    }
    const title = row(line, true, !!description.trim());
    const detail = row(description, false, !!line.trim());
    const width = Math.max(...[title, detail].map((t) => t ? t.width * t.object.scale.x + 2 * Math.abs(t.object.position.x) : 0));
    const height = Math.max(...[title, detail].map((t) => t ? t.height * t.object.scale.y + 2 * Math.abs(t.object.position.y) : 0));
    root.scale.setScalar(captionFit(width, height, stage.width, stage.height, num(params.scale, 1)));
    if (typeof params.sound === 'string' && (title || detail)) ctx.audio.cue(params.sound, timeAtRef(title ? 52 : 80, win, SEG), { gain: num(params.volume, 0.3) });
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const state = captionAt(refFrameAt(t, win, SEG));
        root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
        title?.setOpacity(state.title);
        detail?.setOpacity(state.detail);
      },
    };
  },
};
export default template;
