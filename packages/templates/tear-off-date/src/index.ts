// C140，原片 196。坐标取自 640 × 360，合成时换成短边 1080 的设计单位。
import type { SetupContext, TemplateModule, TextObject } from '@allay/template-sdk';
import { DAYS, stampScale } from '../../_lib/src/calendar-track';
import { fontOf, num, rgbOf, str, textAtScale } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { calendarBlur, calendarScale, dayCell, FRONT, modelOffset, type pagePose, project, SEG } from './layout';
import { eventModels } from './models';
import { calendarPage } from './page';

type Pose = ReturnType<typeof pagePose>;

function placeText(label: TextObject, pose: Pose, x: number, y: number, z: number, limit: number) {
  const p = project(pose, x, y);
  const size = Math.min(1, limit / Math.max(1, label.width));
  label.object.position.set(p.x, p.y, z);
  label.object.scale.set(p.sx * size, p.sy * size, 1);
}

const template: TemplateModule = {
  async setup(ctx: SetupContext) {
    const { THREE, stage, params } = ctx;
    const dateMode = params.mode === 'date';
    const accent = rgbOf(params.headerColor, '#E30139');
    const win = overlayWindows(stage.fps, num(params.inDuration, 44 / 60), num(params.hold, 85 / 60), num(params.outDuration, 0.85));
    const fit = Math.min(num(params.scale, 1), stage.width * 0.94 / 1344, stage.height * 0.94 / 666);
    const book = ctx.compositions.create({ width: 1620, height: 918 });
    ctx.scene.add(book.object);
    const root = new THREE.Group();
    root.position.set(12, 291, 0);
    // 文字先随纸页画进合成，fit 只缩放已经合成的整本日历。
    const pageScale = 3;
    root.scale.setScalar(pageScale);
    book.scene.add(root);
    const pages = Array.from({ length: FRONT + 1 }, (_, i) => {
      const page = calendarPage(ctx, i, accent, !dateMode);
      root.add(page.paper);
      return page;
    });

    const font = fontOf(params.font);
    const title = str(dateMode ? params.weekday : params.label, '');
    const ink = { ...font, shadow: false };
    const shadow = font.shadow && !font.outline;
    const headline = (color: string) => title ? textAtScale(ctx, { text: title, font: ink, size: 2.2, color, align: 'left' }, pageScale) : null;
    const headingShadow = shadow ? headline('#400012') : null;
    const heading = headline('#FFF8F9');
    if (headingShadow) root.add(headingShadow.object);
    if (heading) root.add(heading.object);
    const models = eventModels(ctx);
    const dates: TextObject[] = [];
    const cells: { number: TextObject; shade: TextObject | null; offset: ReturnType<typeof modelOffset>; holder: InstanceType<typeof THREE.Group> }[] = [];
    if (dateMode) {
      for (const day of [num(params.oldDay, 14), num(params.newDay, 15)]) {
        const label = textAtScale(ctx, { text: String(day), size: 12.3, font, color: '#FFFFFF', align: 'center' }, pageScale);
        dates.push(label);
        root.add(label.object);
      }
    } else {
      for (let i = 0; i < DAYS.length; i++) {
        const digit = (color: string) => textAtScale(ctx, { text: String(i + 1), size: 1.62, font: ink, color, align: 'right' }, pageScale);
        const shade = shadow ? digit('#212121') : null;
        const number = digit('#FFFFFF');
        const holder = new THREE.Group();
        const id = str(params[`slot${i + 1}`], 'minecraft:diamond');
        holder.add(await models.create(id));
        if (shade) root.add(shade.object);
        root.add(holder, number.object);
        cells.push({ number, shade, holder, offset: modelOffset(id) });
      }
    }
    if (typeof params.sound === 'string') {
      for (const f of [14, 24, 34]) ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.35) });
    }
    if (!dateMode && typeof params.tick === 'string') {
      for (const f of DAYS) ctx.audio.cue(params.tick, timeAtRef(f, win, SEG), { gain: num(params.tickVolume, 0.25) });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const f = refFrameAt(t, win, SEG);
        const scale = calendarScale(f);
        book.object.visible = t * stage.fps > 0.5 && scale > 0;
        if (!book.object.visible) return;
        book.object.scale.setScalar(fit * scale);
        book.setOpacity(Math.max(0, Math.min(1, f / 4.3)));
        book.setEffects({ blur: calendarBlur(f) });
        let lowest = true;
        for (const [i, page] of pages.entries()) {
          const pose = page.update(f, lowest);
          if (pose.visible) lowest = false;
          if (dateMode && i >= FRONT - 1) {
            const date = dates[i - FRONT + 1]!;
            date.object.visible = pose.visible;
            placeText(date, pose, 0, 122, i * 2 + 1, 270);
          }
          if (i !== FRONT) continue;
          if (headingShadow) {
            headingShadow.object.visible = pose.visible;
            placeText(headingShadow, pose, -160.5, 25.5, 14, 324);
            headingShadow.object.scale.y *= 1.035;
          }
          if (heading) {
            heading.object.visible = pose.visible;
            placeText(heading, pose, -162.7, 23.3, 15, 324);
            heading.object.scale.y *= 1.035;
          }
          cells.forEach(({ number, shade, holder, offset }, j) => {
            const cell = dayCell(j);
            if (shade) {
              shade.object.visible = pose.visible;
              placeText(shade, pose, cell.x + 27.4, cell.y + 20.5, 89, 24);
            }
            number.object.visible = pose.visible;
            placeText(number, pose, cell.x + 25.9, cell.y + 18.95, 90, 24);
            const k = stampScale(f, j, DAYS.length);
            holder.visible = k > 0;
            if (!holder.visible) return;
            const p = project(pose, cell.x + offset.x, cell.y + offset.y);
            holder.position.set(p.x, p.y, 47);
            holder.scale.set(p.sx * k, p.sy * k, k);
          });
        }
      },
      dispose() {
        for (const page of pages) page.dispose();
        models.dispose();
        book.dispose();
      },
    };
  },
};
export default template;
