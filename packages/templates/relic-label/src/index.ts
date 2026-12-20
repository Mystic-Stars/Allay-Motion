import type { TemplateModule } from '@allay/template-sdk';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { itemMap } from '../../_lib/src/split-item';
import { SEG, bulletAt, clamp, headingCount, opening, labelAt, labelWidth, exhibitScale, lineLayout, typing } from './layout';
import { ARROW, LENS, LIGHT, MASK, PANEL, ROOM, TITLE } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const s = showcase(ctx, SEG);
    const f = { value: 0 };
    const radius = { value: 0 };
    s.backdrop(MASK, { f, radius }, true);
    const shift = { value: 0 };
    s.backdrop(ROOM, { f, shift, radius });
    const set = s.group(0, 0);
    const name = str(params.name, '').trim();
    // 字面顶端保留一段纯白，末两行像素逐渐露出背后的绿光。
    const bmp = ctx.text.rasterize({ text: name || ' ', size: 4.7, font: fontOf(params.titleFont), cells: 2 });
    const w = Math.max(1, bmp.width + 1), h = Math.max(1, bmp.height);
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < bmp.width; x++) {
      if (!bmp.data[y * bmp.width + x]) continue;
      const k = ((h - 1 - y) * w + x) * 4;
      data[k + 3] = data[k + 7] = 255;
    }
    const tex = s.keep(new ctx.THREE.DataTexture(data, w, h, ctx.THREE.RGBAFormat));
    tex.magFilter = tex.minFilter = ctx.THREE.NearestFilter;
    tex.needsUpdate = true;
    const width = Math.min(255, w * 2.985);
    const opacity = { value: 0 };
    const title = s.plane(s.root, width, 39, 2, TITLE, { tex: { value: tex }, opacity });
    title.position.set(-269 + width / 2, 97, 2);
    const footer = s.label(s.root, 'footer', -239, 122, 0.94, 211, '#829487', 'left', undefined, 'font');
    footer.line.setOpacity(0.34);
    const ink = s.keep(s.quads(12, null, -102));
    set.add(ink.object);
    const serial = num(params.serial, 12);
    const numbered = serial !== 12 || params.showSerial === true;
    const icon = await s.item(set, 'item', 146, false);
    if (params.item === 'minecraft:diamond_sword') {
      const handle = await ctx.resources.item(params.item, { optional: true });
      const map = handle && itemMap(ctx, handle);
      if (map) s.plane(icon, 210, 210, 12, LIGHT, { tex: { value: map } });
    }
    const mini = params.lens && params.badgeIcon === 'minecraft:spyglass'
      ? s.plane(set, 22, 22, 0, LENS, {}) : await s.item(set, 'badgeIcon', 20);
    mini.position.set(69, 105, 0);
    let bodyWidth = 0;
    const drawFrame = (width: number) => {
      const panel = s.plane(set, width + 4, 278, -105, PANEL, { width: { value: width } });
      panel.position.set(43 + width / 2, 1, -105);
      ink.color(5, '#FFB30B');
      for (const i of [0, 1]) {
        const x = i ? width - 11 : 61;
        // 两个翻页键相向，折角轮廓由着色器绘制。
        const arrow = s.plane(set, 39, 23, -100, ARROW, { flip: { value: Boolean(i) } });
        arrow.position.set(x + 19.5, -105, -100);
      }
    };
    const badge = s.label(s.root, 'badge', -244, -125, 0.86, 49, '#FFFFFF', 'center', undefined, 'titleFont');
    const headingText = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(name));
    const caption = s.group(86.45, -105.5, 2, set);
    let advance = 0;
    const font = fontOf(params.font);
    const letters = headingText.map(({ segment }) => {
      const glyph = s.keep(clipGlyph(ctx, { text: segment, size: 1.97, cells: 2, font,
        top: '#FFFFFF', bottom: '#FFFFFF', shadow: font.shadow ? { color: '#080808', offset: 1 } : null }));
      caption.add(glyph.object);
      glyph.object.position.x = advance + glyph.width / 2;
      advance += segment.trim() ? glyph.width : 7.8;
      return glyph.object;
    });
    caption.scale.setScalar(Math.min(1, 182 / Math.max(1, advance)));
    const groups = ['origin', 'note2', 'note3'].map((key, i) => {
      const rows = str(params[key], '').split('\n').slice(0, 3);
      // 先排完整段落再揭字，已显示的字不随进度拉伸。组合字符共用一个显现时刻。
      const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
      const letters = rows.flatMap((row, j) => {
        const position = lineLayout(i, j);
        const line = s.group(position.x, position.y, 2, set);
        let x = 0;
        const glyphs = Array.from(segmenter.segment(row), ({ segment }) => {
          if (!segment.trim()) { x += 4.72; return null; }
          const glyph = s.keep(clipGlyph(ctx, { text: segment, size: 1.18, cells: 2, font,
            top: '#FFF47D', bottom: '#F7DF54', shadow: font.shadow ? { color: '#0A0904', offset: 1.1 } : null }));
          line.add(glyph.object);
          glyph.object.position.x = x + glyph.width / 2;
          x += glyph.width;
          return glyph.object;
        });
        const span = Math.max(1, x - 1.18);
        line.scale.x = Math.min(1.12, position.width / span);
        bodyWidth = Math.max(bodyWidth, span * line.scale.x);
        return glyphs;
      });
      const hasText = rows.some(row => row.trim());
      return (frame: number) => {
        const p = typing(frame, i);
        ink.rect(6 + i, 61, [-59, -16, 28][i]!, 5, 5.6);
        ink.color(6 + i, '#FFFFFF', hasText ? bulletAt(frame, i) : 0);
        const count = Math.floor(letters.length * p + 1e-6);
        letters.forEach((glyph, index) => { if (glyph) glyph.visible = index < count; });
      };
    });
    drawFrame(labelWidth(numbered, advance, bodyWidth));
    const number = s.label(set, 'serial', -161, 89, 1.5, 125, '#B3F9DC', 'center', `№ ${serial}`, 'font');
    number.holder.visible = numbered;
    const scale = exhibitScale(str(params.item, ''), numbered);
    icon.scale.set(scale.x, scale.y, 1);
    s.cue(9, 'moveSound', 'moveVolume'); s.cue(19); s.cue(221, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, frame: textFrame, visible } = s.sample(t);
        f.value = frame;
        radius.value = opening(frame);
        s.root.visible = visible;
        const p = labelAt(frame, str(params.origin, ''));
        shift.value = p.shift;
        set.position.x = p.shift;
        icon.visible = p.itemVisible;
        icon.position.set(-161, 180 - p.itemY, 0);
        title.position.y = 97 + p.lift;
        badge.holder.position.y = 125 + p.lift;
        icon.rotation.z = p.angle;
        // 左端跟编号一起停在物品下方，右端跟随灰框的第一项。
        number.holder.position.set(-161 - p.shift, 180 - p.serialY, 2);
        const alpha = numbered && p.showOrigin ? clamp((frame - 35) / 6) : 0;
        ink.rect(9, -92 - p.shift, p.serialY - 180, 72 + p.shift, 1);
        ink.rect(10, -21, -58, 1, p.serialY - 121);
        ink.rect(11, -21, -58, 82, 1);
        for (const i of [9, 10, 11]) ink.color(i, '#B3F9DC', alpha);
        // 品级、页脚和主标题在画布上固定，右侧的标题随展签移动。
        ink.rect(5, -270 - p.shift, -131 - p.lift, 52, 11);
        opacity.value = clamp((frame - 20) / 9);
        const count = headingCount(textFrame, letters.length);
        letters.forEach((glyph, i) => { glyph.visible = i < count; });
        for (const pose of groups) pose(textFrame);
        ink.commit();
      },
    };
  },
};
export default template;
