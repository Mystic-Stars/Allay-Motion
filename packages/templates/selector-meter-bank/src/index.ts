import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { enchantmentFont } from '../../_lib/src/enchantment-book';
import { showcase } from '../../_lib/src/showcase';
import { CROSS, SEG, aperture, badgeAt, cardStep, carousel, clamp, descriptionAt, dial, gauge, order, panelAt, pointerInset, positionAt } from './layout';
import { ARROW, CREST, PANEL, POINTER, WINDOW } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const runesFont = await enchantmentFont(ctx, fontOf(params.runesFont));
    const s = showcase({ ...ctx, params: { ...params, runesFont: { ...runesFont } } }, SEG);

    const select = num(params.select, 2);
    const stats = ['A', 'B'].map((k, i) => [1, 2, 3].map(j => num(params[`stat${k}${j}`], i ? 70 : 40)));
    const show = params.meters === true || stats.some((values, i) => values.some(v => v !== (i ? 70 : 40)));
    const colors = [['#FE742E', '#FFE126', '#FF5000'], ['#9555FD', '#EB55FF', '#701CFF'], ['#332741', '#48375C', '#0D0123'], ['#30FC8B', '#38F4DD', '#00FC83']];
    const sequence = order(select);
    const cards = await Promise.all([...sequence, ...sequence].map(async (slot, i) => {
      const card = s.group(0, 0);
      const [a, b, c] = colors[[2, 3, 1, 4].indexOf(slot)]!;
      const size = { value: new ctx.THREE.Vector3() };
      s.plane(card, 416, 326, -165, PANEL, { size, orange: { value: slot === 2 }, a: { value: new ctx.THREE.Color(a!) }, b: { value: new ctx.THREE.Color(b!) }, c: { value: new ctx.THREE.Color(c!) } });
      const mask = s.plane(card, 416, 326, 150, WINDOW, { size }, true);
      const icon = s.group(0, 0, 0, card);
      const item = await s.item(icon, `slot${slot}`, 135, slot === 3);
      const mark = slot === 2 && params.crest === true && params.icon2 === 'minecraft:glowstone_dust'
        ? s.plane(card, 25, 25, 1, CREST, {}) : await s.item(card, `icon${slot}`, 27);
      const key = `name${slot}`;
      const name = str(params[key], '').trim();
      const split = /^(\S.*?)\s+(\d+)$/u.exec(name);
      const title = s.group(0, 0, 2, card);
      const word = s.label(title, key, 0, 0, 2, 100, '#FFFFFF', 'left', split?.[1] ?? name, 'titleFont');
      const number = split ? s.label(title, key, 0, 0, 2, 100, '#FFFFFF', 'center', split[2], 'titleFont') : null;
      const numberX = Math.min(100, word.line.width) + 15 + Math.min(100, number?.line.width ?? 0) / 2;
      const span = number ? numberX + Math.min(100, number.line.width) / 2 : Math.min(100, word.line.width);
      // 单独旋转每个符文，纵向节距由卡高决定，窄字不改变下一格的起点。
      const column = s.group(0, 0, 2, card);
      const symbols = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(str(params.runes, '').trim()));
      const runes = symbols.map(({ segment }) => {
        const rune = s.label(column, 'runes', 0, 0, 2.18, 17, '#FFF4EB', 'center', segment, 'runesFont');
        rune.holder.rotation.z = -Math.PI / 2;
        return rune.holder;
      });
      return (frame: number) => {
        const p = dial(frame, select);
        const measured = carousel(frame);
        const index = cardStep(116, select, i);
        const step = show ? cardStep(frame, select, i) : index + (measured.center - 320) / 162.5;
        const center = slot === select;
        const focus = clamp(1 - Math.abs(step));
        const expand = show ? p.expand : measured.expand;
        const z = center ? expand : 0;
        const w = center && !show ? measured.width : 140 + focus * 18 + z * 250;
        const face = panelAt(frame, center, z, focus);
        const h = 210 + focus * 28 + z * 81 + face.height;
        const opening = aperture(frame, step);
        const x = show ? step * 162.5 + (center ? 0 : Math.sign(step) * 129 * expand)
          : positionAt(frame, index, measured.center) - 320;
        card.visible = opening > 0 && Math.abs(x) < 320 + w / 2 && (center || expand < 0.97);
        card.position.set(x + face.dx, 180 - face.y - p.drop, 15 * focus);
        mask.visible = opening < h;
        size.value.set(w, h, opening);
        const scale = h / 216;
        icon.position.set(-93 * z, h * .09, 0);
        // 物品来自用户的资源栈。只在换格时让图标略微倾向滑动方向。
        item.rotation.z = (slot === 4 ? .62 : .65) - .045 * clamp(1 - Math.abs(frame - 74) / 12);
        icon.scale.setScalar(scale * (slot === 2 ? .965 : .855));
        if (slot === 2 && params.slot2 === 'minecraft:blaze_rod') icon.scale.x *= 1.28;
        const badge = badgeAt(frame, focus, z);
        const titleScale = Math.min(badge.titleScale, (w - 47 - z * 22) / Math.max(1, span));
        title.position.set(-w / 2 + 40 + 6 * focus + 16 * z, -h * 0.39 + 3 * focus - 3 * z, 2);
        title.scale.set(titleScale, titleScale * .86, 1);
        if (number) {
          number.holder.visible = badge.scale > 0;
          number.holder.position.set(numberX, -badge.drop / title.scale.y, 2);
          number.holder.scale.setScalar(badge.scale);
        }
        mark.position.set(-w / 2 + 22 + 3 * focus + z * 10, -h * 0.38 + 2 * z, 0);
        mark.scale.setScalar(scale);
        column.position.set(13 + 6 * z - w / 2, h / 2 - badge.runeInset, 2);
        const pitch = Math.min(23, badge.runeHeight / Math.max(1, runes.length));
        runes.forEach((glyph, k) => {
          glyph.scale.setScalar(Math.min(1 + 0.28 * z, pitch / 17));
          glyph.position.y = -(k + 0.5) * pitch;
        });
      };
    }));
    const inset = { value: 35 };
    const trim = [1, -1].map(sign => {
      const pointer = s.plane(s.root, 416, 38, 185, POINTER, { inset });
      pointer.position.y = sign * 161;
      pointer.rotation.z = sign < 0 ? Math.PI : 0;
      return pointer;
    });
    const meters = s.keep(s.quads(4, null, 196));
    const rows = ['A', 'B'].map((k, i) => {
      const values = stats[i]!;
      const key = `label${k}`;
      const row = s.group(-21, 0, 205);
      const caption = str(params[key], '');
      if (show) s.label(row, 'font', 22, 0, 2.26, 188, '#FFFBF2', 'left', `${caption} ${values[select - 1]}`, 'titleFont');
      const arrow = s.plane(row, 14, 18, 2, ARROW, {});
      arrow.position.set(7, -3, 2);
      const run = s.group(22, 0, 1, row);
      let x = 0;
      const letters = show ? [] : Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(caption), ({ segment }) => {
        if (!segment.trim()) { x += 9; return null; }
        const glyph = s.label(run, key, x, 0, 2.26, 189, '#FFFBF2', 'left', segment, 'titleFont');
        x += glyph.line.width + 2.26;
        return glyph.holder;
      });
      run.scale.x = Math.min(1, 190 / Math.max(1, x - 2.26));
      const origins = letters.map(glyph => glyph?.position.x ?? 0);
      // 换位时把读数放在卡片下方的空带，展开后移入卡内。两段共用同一横向零点。
      const readouts = show ? values.map(value => s.label(s.root, key, -9, 130 + 28 * i, 1.65, 174,
        '#FFFBF2', 'right', `${caption} ${value}`, 'titleFont')) : [];
      return (frame: number, center: number, drop: number) => {
        const a = clamp((frame - 130 - i * 8) / 29);
        row.position.y = 55 - 50 * i - drop - panelAt(frame, true, 1).y + 175;
        row.scale.setScalar(show ? a : 1);
        arrow.visible = show || frame >= 156 + i * 5;
        const typed = descriptionAt(frame, i);
        run.position.x = typed.x - 299;
        const front = carousel(frame);
        const end = front.center + front.width / 2 - 7;
        letters.forEach((glyph, j) => {
          if (!glyph) return;
          const v = clamp((typed.progress * (letters.length + 5) - j) / 5);
          const offset = origins[j]! + j * typed.tracking;
          glyph.visible = v > 0 && typed.x + (offset + 12 * v) * run.scale.x < end;
          glyph.position.x = offset;
          glyph.scale.setScalar(v);
          glyph.position.y = -5 * (1 - v);
        });
        if (show) {
          const g = gauge(frame, select, values, center);
          readouts.forEach(({ holder, line }, j) => {
            holder.visible = g.early > 0 && j + 1 === g.active;
            line.setOpacity(g.early);
          });
          const y = g.early > 0 ? 128 + 28 * i : 15 - row.position.y;
          const opacity = Math.max(g.early, a);
          meters.rect(i * 2, g.x + 1, y, 172, 5); meters.color(i * 2, '#191919', opacity);
          meters.rect(i * 2 + 1, g.x + 1, y, g.length, 5); meters.color(i * 2 + 1, '#F96289', opacity);
        }
      };
    });
    s.cue(show ? CROSS : 67); s.cue(134); s.cue(156); s.cue(5, 'moveSound', 'moveVolume'); s.cue(198, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, frame: center, visible } = s.sample(t);
        const p = dial(frame, select);
        s.root.visible = visible && center < 255;
        for (const draw of cards) draw(frame);
        for (const draw of rows) draw(frame, center, p.drop);
        inset.value = pointerInset(frame);
        for (const [i, pointer] of trim.entries()) pointer.visible = inset.value < 35 && !(show && i === 1);
        meters.commit();
      },
    };
  },
};
export default template;
