import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { enabledAt, latchAt, SEG, SWITCH } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const initial = params.initial === 'on';
    const travel = num(params.travel, 44);
    const distance = latchAt(0, initial, travel).distance;
    const width = 295 + distance - 36.96;
    const left = -width / 2;
    const base = left + 38;
    const labelX = base + distance + 24;
    const gui = createGui(ctx, 1);
    const plate = gui.quads(16, null);
    let i = 0;
    const rect = (x: number, y: number, w: number, h: number, color: string, a = 1) => {
      plate.rect(i, x, y, w, h);
      plate.color(i++, color, a);
    };
    for (let j = 0; j < 10; j++) rect(left - j, -28 - j, width + 2 * j, 60 + 2 * j, '#000000', (10 - j) * 0.012);
    rect(left + 4, -30, width - 8, 60, '#000000');
    rect(left, -26, width, 52, '#000000');
    rect(left + 4, -27, width - 8, 51, '#373737');
    rect(left + 7, -27, width - 14, 2, '#535353');
    rect(left + 7, 24, width - 14, 3, '#202020');
    rect(base - 11, -14, distance + 22, 28, '#090909');
    const track = gui.quads(3, null, 1);
    track.rect(0, base - 9, -12, distance + 18, 24);
    track.rect(1, base + distance - 6, -6, 12, 12);
    track.rect(2, base + distance - 4, -4, 8, 8);
    const bar = gui.quads(1, null, 1);
    bar.rect(0, base, -7, 3, 14);
    bar.color(0, '#353535');
    bar.commit();
    const knob = gui.quads(6, null, 2);
    for (const [j, color] of ['#070707', '#101010', '#F9F9F9', '#BDBDBD'].entries()) {
      knob.rect(j, base - 11 + j, -19 + j, 22 - 2 * j, 38 - 2 * j);
      knob.color(j, color);
    }
    knob.rect(4, base - 8, 13, 16, 3);
    knob.color(4, '#858585');
    knob.rect(5, base + 6, -15, 2, 28);
    knob.color(5, '#919191');
    knob.commit();
    plate.commit();
    const caption = (key: string, fontKey: string, color: string) => {
      const text = str(params[key], '').trim();
      return text ? ctx.text.create({ text, font: { ...fontOf(params[fontKey]), shadow: true }, color, size: 3.05, align: 'left' }) : null;
    };
    const title = caption('label', 'font', '#FFFFFF');
    const off = caption('offLabel', 'offLabelFont', '#50FF14');
    const on = caption('onLabel', 'onLabelFont', '#FF55E9');
    const prefix = (title?.width ?? 0) + (title && (off || on) ? 7 : 0);
    const k = Math.min(1, (width / 2 - labelX - 17) / Math.max(1, prefix + Math.max(off?.width ?? 0, on?.width ?? 0)));
    for (const text of [title, off, on]) if (text) {
      text.object.scale.setScalar(k);
      gui.put(text.object, labelX + (text === title ? 0 : prefix * k), -1.5, 3);
    }
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.88 / width);
    for (const f of [5, SWITCH, 155]) {
      const sound = params[f === SWITCH ? 'sound' : 'moveSound'];
      if (typeof sound === 'string') ctx.audio.cue(sound, timeAtRef(f, win, SEG), { gain: num(params[f === SWITCH ? 'volume' : 'moveVolume'], 0.3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const pose = latchAt(refFrameAt(t, win, SEG), initial, travel);
        const active = enabledAt(refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG), initial);
        gui.root.visible = pose.scale > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        gui.root.scale.setScalar(pose.scale * fit);
        gui.root.position.x = 5.5 * pose.scale * fit;
        knob.object.position.x = pose.knob;
        track.color(0, active ? '#737373' : '#414141');
        track.color(1, '#AAAAAA', active ? 0 : 1);
        track.color(2, '#414141', active ? 0 : 1);
        track.commit();
        bar.object.visible = active;
        if (off) off.object.visible = !active;
        if (on) on.object.visible = active;
      },
      dispose() { for (const part of [plate, track, bar, knob]) part.dispose(); },
    };
  },
};
export default template;
