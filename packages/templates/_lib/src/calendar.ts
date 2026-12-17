// 两种装订的日历共用翻页和逐格填物。页轴固定，所有子层按同一参考帧摆放。
import type { SetupContext, TemplateInstance, TextObject } from '@allay/template-sdk';
import { calendarItem } from './calendar-item';
import { calendarPage } from './calendar-page';
import { calendarScale, calendarSegments, dayCell, DAYS, FRONT, stampScale } from './calendar-track';
import { fontOf, num, rgbOf, str } from './gui-kit';
import { refFrameAt, timeAtRef } from './ref-track';
import { overlayWindows } from './timing';

export async function calendar(ctx: SetupContext, bold: boolean): Promise<TemplateInstance> {
  const { THREE, stage, params, scene } = ctx;
  const segment = calendarSegments(bold);
  const win = overlayWindows(stage.fps, num(params.inDuration, 0.73333), num(params.hold, 1.41667), num(params.outDuration, bold ? 0.85 : 0.76666));
  const limit = num(params.day, 10);
  const dateMode = bold && params.mode === 'date';
  const root = new THREE.Group();
  scene.add(root);
  const fit = Math.min(num(params.scale, 1), stage.width * 0.94 / 1350, stage.height * 0.94 / 680);
  const accent = rgbOf(params.headerColor, bold ? '#E30139' : '#DD112F');
  const pages = Array.from({ length: FRONT + 1 }, (_, i) => {
    const page = calendarPage(ctx, i, bold, accent, !dateMode);
    root.add(page.pivot);
    return page;
  });
  const front = pages[FRONT]!.pivot;
  const font = { ...fontOf(params.font), shadow: true };
  const label = str(dateMode ? params.weekday : params.label, '');
  const heading = label ? ctx.text.create({ text: label, color: '#FFFFFF', font, align: 'left', size: 6.7 }) : null;
  if (heading) {
    heading.object.position.set(bold ? -490 : -450, bold ? -68 : -88, 1);
    heading.object.scale.setScalar(Math.min(1, 920 / Math.max(1, heading.width)));
    front.add(heading.object);
  }
  // 单日预设把新旧两张日期分别钉在最上面两页。翻下的纸面始终挡住后页日期。
  if (dateMode) {
    for (const i of [FRONT - 1, FRONT]) {
      const day = num(i < FRONT ? params.oldDay : params.newDay, i < FRONT ? 14 : 15);
      const date = ctx.text.create({ text: String(day), color: '#FFFFFF', size: 37, font, align: 'center' });
      date.object.position.set(0, -371, 0.5);
      pages[i]!.pivot.add(date.object);
    }
  }
  const cells: { x: number; y: number; number: TextObject; item: Awaited<ReturnType<typeof calendarItem>> | null }[] = [];
  for (let i = 0; !dateMode && i < DAYS.length; i++) {
    const { x, y } = dayCell(i);
    const number = ctx.text.create({ text: String(i + 1), size: 4.85, font, color: '#FFFFFF', align: 'right' });
    front.add(number.object);
    const item = i < limit ? await calendarItem(ctx, str(params[`slot${i + 1}`], 'minecraft:diamond')) : null;
    if (item) front.add(item.holder);
    cells.push({ x, y, item, number });
  }
  if (typeof params.sound === 'string') {
    const gain = num(params.volume, 0.35);
    for (const f of [13, 24, 40]) ctx.audio.cue(params.sound, timeAtRef(f, win, segment), { gain });
  }
  if (!dateMode && typeof params.tick === 'string') {
    for (const f of DAYS.slice(0, limit)) ctx.audio.cue(params.tick, timeAtRef(f, win, segment), { gain: num(params.tickVolume, 0.25) });
  }
  return {
    duration: win.duration,
    cutTime: null,
    update(t: number) {
      const f = refFrameAt(t, win, segment);
      const scale = calendarScale(f) * fit;
      root.visible = f > 0 && scale > 0;
      if (!root.visible) return;
      root.scale.setScalar(scale);
      for (const [i, page] of pages.entries()) {
        const pose = page.update(f);
        if (i !== FRONT) continue;
        for (const [j, cell] of cells.entries()) {
          const { x, y, number, item } = cell;
          const stretch = 1 + (pose.bottom - 1) * y / 594;
          number.object.visible = f >= 41.5;
          number.object.position.set((x + 77) * stretch, -y - 55, 225);
          if (!item) continue;
          const k = stampScale(f, j, limit);
          item.holder.visible = k > 0;
          item.holder.position.set(x * stretch, -y, 116);
          item.holder.scale.set(k * stretch, k, k);
        }
      }
    },
    dispose() {
      for (const page of pages) page.dispose();
      for (const cell of cells) cell.item?.dispose();
    },
  };
}
