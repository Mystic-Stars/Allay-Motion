import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { enabledAt, latchAt, plateVisible, SEG, SWITCH } from './layout';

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
    for (let j = 0; j < 10; j++) rect(left - .73 * j, -28 - .45 * j, width + 1.46 * j, 59 + .9 * j, '#000000', (10 - j) * .013);
    rect(left + 4, -30, width - 8, 60, '#000000');
    rect(left, -26, width, 52, '#000000');
    rect(left + 4, -27.5, width - 8, 52, '#383838');
    rect(left + 5, -27.5, width - 10, 3.6, '#4A4A4A');
    rect(left + 5, 24, width - 10, 3.8, '#171717');
    rect(base - 12.3, -14.5, distance + 25, 29, '#020202');
    const track = gui.quads(3, null, 1);
    track.rect(0, base - 9.8, -12, distance + 19.6, 24);
    track.rect(1, base + distance - Math.min(11, distance * .26) - 7, -7, 14, 14);
    track.rect(2, base + distance - Math.min(11, distance * .26) - 4, -4, 8, 8);
    const bar = gui.quads(1, null, 1);
    bar.rect(0, base + Math.min(14.5, distance * .41) - 2, -7.5, 4, 15);
    bar.color(0, '#353535');
    bar.commit();
    const knob = gui.quads(6, null, 2);
    for (const [j, color] of ['#020202', '#090909', '#FFFFFF', '#C5C5C5'].entries()) {
      knob.rect(j, base - 11.5 + j, -19.6 + j, 23 - 2 * j, 39.2 - 2 * j);
      knob.color(j, color);
    }
    knob.rect(4, base - 8.5, 14, 17, 3.2);
    knob.color(4, '#565656');
    knob.rect(5, base + 6.7, -16.5, 2.8, 30.5);
    knob.color(5, '#686868');
    knob.commit();
    plate.commit();
    const caption = (key: string, fontKey: string, color: string) => {
      const text = str(params[key], '').trim();
      return text ? ctx.text.create({ text, font: { ...fontOf(params[fontKey]), shadow: true }, color, size: 3, align: 'left' }) : null;
    };
    const title = caption('label', 'font', '#FFFFFF');
    const off = caption('offLabel', 'offLabelFont', '#50FF14');
    const on = caption('onLabel', 'onLabelFont', '#FF55E9');
    const prefix = (title?.width ?? 0) * .947 + (title && (off || on) ? 13 : 0);
    const k = Math.min(1, (width / 2 - labelX - 17) / Math.max(1, prefix + Math.max(off?.width ?? 0, on?.width ?? 0)));
    for (const text of [title, off, on]) if (text) {
      text.object.scale.set(k * .947, k, 1);
      gui.put(text.object, labelX + 1 + (text === title ? 0 : prefix * k), .45, 3);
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
        const frame = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        const active = enabledAt(frame, initial);
        gui.root.visible = plateVisible(frame) && pose.scale > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        gui.root.scale.setScalar(pose.scale * fit);
        gui.root.position.x = 5.5 * pose.scale * fit;
        knob.object.position.x = pose.knob * 1.035 - .55;
        track.color(0, active ? '#7D7D7D' : '#3F3F3F');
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
