import type { TemplateModule } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { cursor } from '../../_lib/src/controls/cursor';
import { portrait } from '../../_lib/src/controls/portrait';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { handoffAt, SEG, selectedAt, SWITCH } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const root = new THREE.Group();
    root.scale.setScalar(Math.min(3 * num(params.scale, 1), stage.width * 0.9 / 279));
    ctx.scene.add(root);
    const gui = createGui(ctx, 1);
    root.add(gui.root);
    const mouse = bool(params.showCursor, true) ? cursor(ctx) : null;
    if (mouse) root.add(mouse.root);
    const panel = gui.quads(4, null);
    const active = gui.quads(4, null, 1);
    function drawPanel(part: typeof panel, height: number, edge: string, fill: string) {
      for (const [j, color] of [edge, fill].entries()) {
        const inset = j * 3;
        part.rect(j * 2, 5 + inset, inset, 269 - 2 * inset, height - 2 * inset);
        part.rect(j * 2 + 1, inset, 5 + inset, 279 - 2 * inset, height - 10 - 2 * inset);
        part.color(j * 2, color);
        part.color(j * 2 + 1, color);
      }
      part.commit();
    }
    drawPanel(panel, 128, '#111111', '#494949');
    drawPanel(active, 63, '#121212', '#292929');
    const label = (key: string, font: string, x: number, y: number, size: number, width: number, color: string, center = false) => {
      const text = ctx.text.create({ text: str(params[key], '').trim() || ' ', size, align: center ? 'center' : 'left', font: { ...fontOf(params[font]), shadow: true }, color });
      text.object.scale.setScalar(Math.min(1, width / Math.max(1, text.width)));
      gui.put(text.object, x, y, 4);
      return text.object;
    };
    const entries = await Promise.all(['old', 'new'].map(async (key, i) => {
      const y = 32 + i * 63;
      const face = await portrait(ctx, gui, key + 'Portrait', 15, y - 18, 37, i + 1);
      const font = i ? 'newFont' : 'font';
      label(key, font, 61, y - 7, 2.06, 126, '#FFFFFF');
      label(i ? 'secondary' : 'primary', font, 61, y + 10, 1.23, 126, '#9D9D9D');
      const button = gui.quads(3, null, 3);
      for (let j = 0; j < 3; j++) button.rect(j, 190 + j * 2, y - 14 + j * 2, 69 - j * 4, 28 - j * 4);
      const captions = ['select', 'selected'].map((k) => label(k, 'font', 224.5, y, 1.32, 60, '#FFFFFF', true));
      return { face, button, captions };
    }));
    for (const f of [10, SWITCH, 133]) {
      const key = params[f === SWITCH ? 'sound' : 'moveSound'];
      if (typeof key === 'string') ctx.audio.cue(key, timeAtRef(f, win, SEG), { gain: num(params[f === SWITCH ? 'volume' : 'moveVolume'], 0.3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const pose = handoffAt(refFrameAt(t, win, SEG));
        const f = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        const current = selectedAt(f);
        root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
        gui.root.scale.setScalar(pose.scale);
        gui.root.position.set(-141 * pose.scale, 58 * pose.scale, 0);
        active.object.position.y = -pose.highlight;
        entries.forEach(({ button, captions }, i) => {
          const selected = i === current;
          button.color(0, i === 1 && selected && f < 47 - 1e-6 ? '#FFFFFF' : '#101010');
          button.color(1, selected ? '#282828' : '#BDBDBD');
          button.color(2, selected ? '#383838' : '#888888');
          button.commit();
          captions[0]!.visible = !selected;
          captions[1]!.visible = selected;
        });
        mouse?.update(pose.pointer);
      },
      dispose() { for (const { face, button } of entries) { face.dispose(); button.dispose(); } active.dispose(); panel.dispose(); mouse?.dispose(); },
    };
  },
};
export default template;
