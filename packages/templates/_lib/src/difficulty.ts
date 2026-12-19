import { cursor } from './controls/cursor';
import type { SetupContext } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, rgbOf, str, textAtScale } from './gui-kit';
import { refDurations, refFrameAt, timeAtRef, type RefSegments } from './ref-track';
import { overlayWindows } from './timing';
import { createButton, loadButtonSkin } from './ui-button';

interface ButtonPose {
  width: number;
  angle: number;
  x: number;
  y: number;
  label: number;
  pointer: { x: number; y: number; scale: number; alpha: number };
}
interface ButtonTrack {
  seg: RefSegments;
  maxWidth: number;
  before: number;
  after: number;
  sound: readonly [number, number, number];
  pose(f: number, changed: boolean): ButtonPose;
  state(f: number): { changed: boolean; hover: boolean };
}

export async function difficulty(ctx: SetupContext, track: ButtonTrack) {
  const { THREE, stage, params } = ctx;
  const d = refDurations(track.seg);
  const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
  const root = new THREE.Group();
  ctx.scene.add(root);
  const fit = Math.min(num(params.scale, 1) * 3, stage.width * 0.88 / track.maxWidth);
  root.scale.setScalar(fit);
  const gui = createGui(ctx, 1);
  root.add(gui.root);
  const button = createButton(ctx, gui, await loadButtonSkin(ctx), { x: -45, y: -10, w: 90, font: fontOf(params.font), label: '' });
  const shadow = gui.quads(10, null, -1);
  for (let i = 0; i < 10; i++) {
    const r = 0.44 * i;
    shadow.rect(i, -45 - r, -9 - r, 90 + 2 * r, 20 + 2 * r);
    shadow.color(i, '#000000', 0.084 * (1 - i / 10));
  }
  shadow.commit();
  // 高亮使用资源包的悬停态。额外线宽只向外扩，避免改变按钮和文字的尺寸。
  const border = gui.quads(4, null, 0.5);
  const stroke = num(params.lineWidth, 3) / 3;
  const half = 44 + stroke;
  for (let i = 0; i < 2; i++) {
    border.rect(i, -half, i ? 9 : -9 - stroke, half * 2, stroke);
    border.rect(i + 2, i ? 44 : -half, -9, stroke, 18);
    border.color(i, '#FFFFFF');
    border.color(i + 2, '#FFFFFF');
  }
  border.commit();
  const prefix = str(params.label, '').trim();
  function caption(index: number) {
    const group = new THREE.Group();
    gui.put(group, 0, -0.57, 1);
    const option = `option${index}`;
    const value = str(params[option], '').trim();
    const text = (key: string, content: string, color: string) => {
      if (!content) return null;
      const font = fontOf(params[key]);
      return textAtScale(ctx, {
        text: content, align: 'left', color, size: 1, font: { ...font, shadow: font.shadow ?? true },
      }, fit * track.maxWidth / 90);
    };
    const a = text('font', prefix, '#FFFFFF');
    const b = text(option + 'Font', value, rgbOf(params[option + 'Color'], '#FFFFFF'));
    const gap = a && b ? 1.7 : 0;
    const width = (a?.width ?? 0) + gap + (b?.width ?? 0);
    if (a) { a.object.position.x = -width / 2; group.add(a.object); }
    if (b) { b.object.position.x = width / 2 - b.width; group.add(b.object); }
    const size = Math.min(1, 81 / Math.max(1, width), 14 / Math.max(1, a?.height ?? 0, b?.height ?? 0));
    return (show: boolean, scale: number) => {
      group.visible = show && scale > 0;
      group.scale.setScalar(size * scale);
    };
  }
  const before = caption(track.before), after = caption(track.after);
  const mouse = bool(params.showCursor, true) ? cursor(ctx) : null;
  if (mouse) root.add(mouse.root);
  for (const [i, key] of ['moveSound', 'sound', 'moveSound'].entries()) {
    const sound = params[key];
    if (typeof sound === 'string') ctx.audio.cue(sound, timeAtRef(track.sound[i]!, win, track.seg), { gain: num(params[i === 1 ? 'volume' : 'moveVolume'], 0.3) });
  }
  return {
    duration: win.duration, cutTime: null,
    update(t: number) {
      const f = refFrameAt(t, win, track.seg);
      const { changed, hover } = track.state(refFrameAt(Math.round(t * stage.fps) / stage.fps, win, track.seg));
      const p = track.pose(f, changed);
      root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
      gui.root.visible = p.width > 0;
      gui.root.position.set(p.x, -p.y, 0);
      gui.root.rotation.z = p.angle;
      gui.root.scale.setScalar(p.width / 90);
      button.setState(hover ? 'hover' : 'normal');
      border.object.visible = hover;
      before(!changed, p.label);
      after(changed, p.label);
      mouse?.update(p.pointer);
    },
    dispose() { button.dispose(); border.dispose(); shadow.dispose(); mouse?.dispose(); },
  };
}
