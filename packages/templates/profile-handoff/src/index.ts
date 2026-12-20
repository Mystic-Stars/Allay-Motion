import type { TemplateModule } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, str, textAtScale } from '../../_lib/src/gui-kit';
import { cursor } from '../../_lib/src/controls/cursor';
import { portrait } from '../../_lib/src/controls/portrait';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { handoffAt, pointerTime, pressedAt, SEG, selectedAt, SWITCH } from './layout';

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
    // 透明底只画一遍。外框分段铺设，避免四角重复叠色。
    const panel = gui.quads(13, null);
    const active = gui.quads(13, null, 1);
    function drawPanel(part: typeof panel, height: number, selected: boolean) {
      const ink = '#030303';
      for (let i = 0; i < 2; i++) {
        const edge = i ? 276 : 0;
        part.rect(i, 8, i ? height - 3 : 0, 263, 3);
        part.rect(2 + i, edge, 8, 3, height - 16);
        part.rect(4 + i, i ? 271 : 3, 3, 5, 5);
        part.rect(6 + i, i ? 271 : 3, height - 8, 5, 5);
      }
      for (let i = 0; i < 8; i++) part.color(i, ink);
      part.rect(8, 8, 3, 263, 5);
      part.rect(9, 8, height - 8, 263, 5);
      part.rect(10, 3, 8, 273, height - 16);
      for (let i = 8; i <= 10; i++) part.color(i, selected ? '#5D5B5E' : '#272528', selected ? 1 : .71);
      if (selected) {
        part.rect(11, 8.5, 8.5, 262, height - 17);
        part.color(11, '#2D2B2E');
        part.rect(12, 8.5, 8.5, 262, 1.4);
        part.color(12, '#232124');
      }
      part.commit();
    }
    drawPanel(panel, 128, false);
    drawPanel(active, 64.5, true);
    const label = (key: string, font: string, x: number, y: number, size: number, width: number, color: string, center = false) => {
      const text = textAtScale(ctx, { text: str(params[key], '').trim() || ' ', size, align: center ? 'center' : 'left', font: { ...fontOf(params[font]), shadow: true }, color }, root.scale.x);
      text.object.scale.setScalar(Math.min(1, width / Math.max(1, text.width)));
      gui.put(text.object, x, y, 4);
      return text.object;
    };
    const entries = await Promise.all(['old', 'new'].map(async (key, i) => {
      const y = 32.2 + i * 63.3;
      const face = await portrait(ctx, gui, key + 'Portrait', 14.6, y - 18.7, 38, i + 1);
      if (!str(params[key + 'Portrait'], '').trim()) {
        // 未选图时用两组暖色头像占位。自选图仍使用本色。
        const palette = i ? ['#8D4123', '#DE703A', '#FB9959', '#FFE2AE', '#48292A', '#E5CE77']
          : ['#41131B', '#A4111D', '#D12630', '#FFFDA6', '#160F14', '#F4DB24'];
        const mask = i
          ? ['01111110', '12211221', '12222221', '12222221', '13422431', '53333335', '53355335', '05555550']
          : ['01111110', '12222221', '13333331', '33433433', '33333333', '45454545', '54545454', '04545450'];
        for (const [row, cells] of mask.entries()) {
          for (let col = 0; col < 8; col++) face.color(8 * row + col, palette[Number(cells[col])]!);
        }
        face.commit();
      }
      const font = i ? 'newFont' : 'font';
      label(key, font, 63.5, y - 6.1, 2.12, 126, '#FFFFFF');
      label(i ? 'secondary' : 'primary', font, 63.5, y + 11.8, 1.25, 126, '#99979A');
      const button = gui.quads(4, null, 3);
      button.rect(0, 190.8, y - 14.2, 70.4, 28.4);
      button.rect(1, 192.4, y - 12.6, 67.2, 25.2);
      button.rect(2, 194, y - 11, 64, 21.5);
      button.rect(3, 192.4, y + 10.4, 67.2, 2.2);
      const captions = ['select', 'selected'].map((k) => label(k, 'font', 226, y + .1, 1.25, 60, '#FFFFFF', true));
      return { face, button, captions };
    }));
    for (const f of [10, SWITCH, 133]) {
      const key = params[f === SWITCH ? 'sound' : 'moveSound'];
      if (typeof key === 'string') ctx.audio.cue(key, timeAtRef(f, win, SEG), { gain: num(params[f === SWITCH ? 'volume' : 'moveVolume'], 0.3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const frame = refFrameAt(t, win, SEG);
        const pose = handoffAt(frame, pointerTime(frame));
        const f = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        const current = selectedAt(f);
        root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
        gui.root.scale.setScalar(pose.scale);
        gui.root.position.set(-140.7 * pose.scale, 57.5 * pose.scale, 0);
        active.object.position.y = -pose.highlight - .35;
        entries.forEach(({ button, captions }, i) => {
          const selected = i === current;
          button.color(0, i === 1 && pressedAt(f) ? '#FFFFFF' : '#030303');
          button.color(1, selected ? '#323033' : '#C0BEC1');
          button.color(2, selected ? '#484649' : '#89878A');
          button.color(3, selected ? '#323033' : '#585659');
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
