import type { FontStyle, SetupContext, TemplateModule } from '@allay/template-sdk';
import { countLabel } from '../../_lib/src/count-label';
import { frameTime } from '../../_lib/src/digit-slots';
import { fontOf, num, rgbOf, str, textAtScale } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { attendanceAt, FRONT, pageAt, project, SEG, slotAt, STAMPS } from './layout';
import { makeBadge, slotModels } from './models';
import { makePages } from './paper';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

// 两侧标题接近方形字，人数栏的正文小一号、笔画更高。给自定义字体保留整行排版。
function line(ctx: SetupContext, text: string, font: FontStyle, heading: boolean) {
  const holder = new ctx.THREE.Group();
  const row = new ctx.THREE.Group();
  const bitmap = (font.family === 'minecraft:default' || font.family === 'embedded:default') && /^[a-zA-Z0-9 ]+$/.test(text);
  const size = heading ? 2.3 : 2.1;
  const tracking = heading ? .68 : .5;
  const inkWidth = bitmap && !font.bold ? (heading ? .94 : .98) : 1;
  let width = 0;
  for (const part of bitmap ? Array.from(text) : [text]) {
    if (!part) continue;
    if (part === ' ') {
      width += heading ? 5.75 : 4.3;
      continue;
    }
    const options = { text: part, size, font: { ...font, shadow: false } };
    const glyph = ctx.text.create({ ...options, color: '#FFFFFF' });
    const inset = glyph.width * (1 - inkWidth) / 2;
    glyph.object.scale.x = inkWidth;
    if (font.shadow) {
      const shade = ctx.text.create({ ...options, color: '#292929' });
      shade.object.scale.x = inkWidth;
      shade.object.position.set(width + inset + 1, -1, 0);
      row.add(shade.object);
    }
    glyph.object.position.set(width + inset, 0, 1);
    row.add(glyph.object);
    width += glyph.width - (bitmap ? tracking : 0);
  }
  if (bitmap) width -= size - tracking;
  row.position.x = heading ? -width / 2 : 0;
  holder.add(row);
  const fit = Math.min(1, (heading ? 162 : 145) / Math.max(1, width));
  holder.scale.set(fit, fit * (bitmap && heading ? .69 : 1), 1);
  return holder;
}

// 右缘固定在人数说明左侧。文字对象在 setup 建好，读数按输出帧更新。
function counter(ctx: SetupContext, font: FontStyle) {
  const holder = new ctx.THREE.Group();
  const columns = Array.from({ length: 3 }, (_, index) => {
    const slot = new ctx.THREE.Group();
    slot.position.x = -index * 20.67;
    holder.add(slot);
    return Array.from('0123456789', (text) => {
      const options = { text, size: 3.71, font: { ...font, shadow: false }, align: 'left' as const };
      const face = ctx.text.create({ ...options, color: '#FFFFFF' });
      const fit = Math.min(1, 22.28 / Math.max(face.width, 1));
      face.object.position.set(-18.55, 0, 1);
      face.object.scale.setScalar(fit);
      slot.add(face.object);
      if (font.shadow) {
        const shade = ctx.text.create({ ...options, color: '#272727' });
        shade.object.position.set(-17.55, -1, 0);
        shade.object.scale.setScalar(fit);
        slot.add(shade.object);
        return [face.object, shade.object];
      }
      return [face.object];
    });
  });
  return {
    holder,
    show(n: number) {
      const text = String(n);
      columns.forEach((column, i) => {
        column.forEach((parts, digit) => {
          for (const object of parts) object.visible = text.at(-1 - i) === String(digit);
        });
      });
    },
  };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const before = num(params.before, 100);
    const after = num(params.after, 45);
    const day = num(params.day, 5);
    const daily = params.daily === true;
    const root = new THREE.Group();
    const fit = Math.min(num(params.scale, 1) * 3, stage.width / 610, stage.height / 275);
    ctx.scene.add(root);
    const paper = makePages(ctx, rgbOf(params.headerColor, '#C90041'));
    root.add(...paper.pages.map((p) => p.mesh));
    const front = new THREE.Group();
    root.add(front);
    const font = fontOf(params.font);
    const header = fontOf(params.headerFont);
    // 标题、人数和共用的换日数字都按纸页倍率绘制，字距和翻转仍用局部坐标。
    const textCtx: SetupContext = {
      ...ctx,
      text: { ...ctx.text, create: opts => textAtScale(ctx, opts, fit) },
    };
    const count = counter(textCtx, font);
    const date = daily ? countLabel(textCtx, 2, font, 3.8, '#FFFFFF') : null;

    function mount(object: Object3D | null, x: number, y: number, z: number) {
      const group = new THREE.Group();
      if (object) group.add(object);
      group.matrixAutoUpdate = false;
      front.add(group);
      return { group, x, y, z };
    }
    const badge = date ? null : await makeBadge(ctx);
    const labels = [
      mount(line(textCtx, str(params.left, ''), header, true), 185.7, 96.48, 14),
      mount(line(textCtx, str(params.right, ''), header, true), 429.5, 96.48, 14),
      mount(line(textCtx, str(params.label, ''), font, false), 266.55, 248.05, 14),
      mount(count.holder, 256.7, 249.25, 14),
      mount(date?.group ?? badge?.object ?? null, 309.5, 96.4, 52),
    ];
    const models = slotModels(ctx);
    const cells: ReturnType<typeof mount>[] = [];
    for (const i of STAMPS.keys()) {
      const model = await models.create(str(params[`slot${i + 1}`], 'minecraft:diamond'));
      const { x, y } = slotAt(0, i);
      cells.push(mount(model, x, y, 55));
    }
    if (typeof params.sound === 'string') {
      for (const f of daily ? [87] : [9, 20, 32, 38, 44, 49, 53, 57, 187]) {
        ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, .3) });
      }
    }

    function place(entry: ReturnType<typeof mount>, pose: ReturnType<typeof pageAt>, scale = 1) {
      const { group, x, y, z } = entry;
      const spot = project(pose, x, y);
      group.matrix.makeScale(spot.sx * scale, spot.sy * scale, scale);
      group.matrix.elements[4] = spot.skew * scale;
      group.matrix.setPosition(spot.x, spot.y, z);
    }

    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const pose = pageAt(f, FRONT);
        root.visible = pose.scale > 0 && Math.min(t, win.duration - t) * stage.fps > .5;
        if (!root.visible) return;
        root.scale.setScalar(fit * pose.scale);
        paper.update(f);
        front.visible = pose.visible;
        if (!front.visible) return;
        const frame = refFrameAt(frameTime(t, stage.fps), win, SEG);
        const state = attendanceAt(frame, before, after, day, daily);
        count.show(state.count);
        if (date) {
          date.show(state.date, 1, 'center');
          date.group.scale.y = attendanceAt(f, before, after, day, daily).flip;
        }
        for (const label of labels) place(label, pose);
        cells.forEach((entry, i) => {
          const { scale } = slotAt(f, i);
          entry.group.visible = scale > 0;
          if (scale > 0) place(entry, pose, scale);
        });
      },
      dispose() {
        badge?.dispose();
        models.dispose();
        paper.dispose();
      },
    };
  },
};

export default template;
