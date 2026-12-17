import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { captionAt, captionFit, SEG } from './layout';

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
    const title = line ? ctx.text.create({ text: line, font: { ...fontOf(params.font), shadow, bold: true }, size: size * 1.32, align: 'center', color: rgbOf(params.ink, '#FF55FF') }) : null;
    const detail = description ? ctx.text.create({ text: description, font: { ...fontOf(params.descriptionFont), shadow }, size: size * 0.71, align: 'center', color: '#FFFFFF' }) : null;
    if (title) {
      title.object.scale.set(0.982, 1.04, 1);
      title.object.position.set(size * 0.6, detail ? size * 3 : 0, 0);
      root.add(title.object);
    }
    if (detail) {
      detail.object.scale.set(1.05, 1.12, 1);
      detail.object.position.set(size * 0.35, title ? -size * 6.75 : 0, 0);
      root.add(detail.object);
    }
    const width = Math.max(...[title, detail].map((t) => t ? t.width * t.object.scale.x + 2 * Math.abs(t.object.position.x) : 0));
    const height = Math.max(...[title, detail].map((t) => t ? t.height * t.object.scale.y + 2 * Math.abs(t.object.position.y) : 0));
    root.scale.setScalar(captionFit(width, height, stage.width, stage.height, num(params.scale, 1)));
    if (typeof params.sound === 'string' && (line || description)) ctx.audio.cue(params.sound, timeAtRef(line ? 52 : 80, win, SEG), { gain: num(params.volume, 0.3) });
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
