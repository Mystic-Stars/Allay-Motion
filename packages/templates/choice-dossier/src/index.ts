import type { TemplateModule } from '@allay/template-sdk';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { lerpKeys } from '../../_lib/src/ref-track';
import { showcase } from '../../_lib/src/showcase';
import { aperture, clamp, headingPose, position, reveal, SEG, selection, stoneHeight } from './layout';
import { blockLetter, blockTitle } from './heading';
import { gridRadii } from './opening';
import { CARD, MASK, PANEL, STONE, WALL } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const s = showcase(ctx, SEG);
    const f = { value: 0 }, reach = { value: 0 };
    const chosen = num(ctx.params.selected, 2);
    const keys = selection(chosen);
    const exit = { value: 0 }, radii = { value: gridRadii(0) };
    s.backdrop(MASK, { f, aperture: exit, radii }, true);
    const slide = { value: 0 };
    s.backdrop(STONE, { f, slide, trim: { value: false } });
    const wall = s.backdrop(WALL, { reach });
    wall.position.z = 620 / s.fit;
    const choose = s.group(0, 0);
    // 正交相机下只限制纵深，避免高分辨率输出时标题穿过详情页。
    const depth = Math.min(1, 2.4 / s.fit);
    choose.scale.z = depth;
    const trim = s.backdrop(STONE, { f, slide, trim: { value: true } });
    trim.position.z = 190 * depth;
    const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
    const headline = (parent: typeof choose, key: string, detail: boolean) => {
      const label = str(ctx.params[key], '').trim();
      const font = fontOf(ctx.params.font);
      const blocks = blockTitle(label, detail, font);
      const base = s.group(detail ? 113.5 : 0, detail ? -104.5 : -152.5, detail ? 2 : 910 / (s.fit * depth), parent);
      let width = 0;
      const letters = Array.from(segmenter.segment(label), ({ segment }) => {
        if (!segment.trim()) { width += 14; return null; }
        const glyph = blocks ? blockLetter(ctx, s, base, segment, detail, !!font.shadow) : s.keep(clipGlyph(ctx, {
          text: segment, size: detail ? 3.4 : 3.55, font,
          cells: 2, thicken: 1, thickenY: 0,
          top: detail ? '#EA5FE3' : '#FFE642', bottom: detail ? '#C931BC' : '#D79B0C',
          edgeLight: 0.52, bevel: true, shadow: { color: detail ? '#470A3C' : '#50370A', offset: 0.72 },
        }));
        if (!blocks) base.add(glyph.object);
        glyph.object.position.x = width + glyph.width / 2;
        width += glyph.width + 2;
        return glyph;
      });
      width -= 2;
      base.scale.x = Math.min(blocks ? 1.08 : 1, 340 / Math.max(width, 1));
      for (const glyph of letters) if (glyph) glyph.object.position.x -= width / 2;
      return (frame: number) => {
        letters.forEach((glyph, i) => {
          if (!glyph) return;
          const pose = headingPose(frame, i, letters.length, detail);
          glyph.object.rotation.z = pose.angle;
          glyph.object.position.y = -pose.dy;
          glyph.object.scale.setScalar(pose.scale);
          glyph.object.visible = pose.scale > 0;
        });
      };
    };
    const heading = headline(choose, 'heading', false);
    const panels = await Promise.all(['#7F000A', '#9B034B', '#006F95', '#59048C'].map(async (tone, i) => {
      const group = s.group(0, 0, 0, choose);
      const tint = { value: new ctx.THREE.Color(['#490307', '#490026', '#06364B', '#28014D'][i]!) };
      s.plane(group, 202, 264, -40, CARD, { tint });
      const pivot = s.group(0, -3, 0, group);
      const icon = s.group(0, 0, 0, pivot);
      const id = str(ctx.params[`slot${i + 1}`], '').trim();
      const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
      if (handle) {
        const model = handle.single({ view: 'model', glint: false });
        model.scale.setScalar(110);
        icon.add(model);
      } else if (id) {
        s.label(icon, `slot${i + 1}`, 0, 0, 8, 78, '#BCD8FF', 'center', '?', 'font');
      }
      // 选择卡中的展品是带厚度的模型，停稳时保留轻微俯视和偏航。
      icon.rotation.set(.13, [-.34, .27, -.29, .36][i]!, Math.PI / 4);
      const shadow = s.plane(group, 118, 18, -28, `varying vec2 screen;
        void main(){vec2 p=(screen-.5)*2.;
          gl_FragColor=vec4(.01,.005,.02,.36*(1.-smoothstep(.02,1.,dot(p,p))));
          #include <colorspace_fragment>
        }`, {});
      shadow.position.y = -62;
      const caption = s.label(group, `caption${i + 1}`, 0, 75, 1.9, 110, tone, 'center', undefined, 'font');
      return (frame: number) => {
        const p = position(frame, i, chosen);
        const selected = p.slot === 1;
        group.position.set(p.x, -p.y, selected && frame >= 263 ? 820 / (s.fit * depth) : p.z);
        group.scale.set(p.width, p.scale, p.scale);
        const turn = [23, 33, 41, 26][p.slot]!;
        pivot.rotation.y = Math.PI * clamp((frame - turn + 13) / 26) - Math.PI;
        pivot.visible = !selected || frame < 263;
        shadow.visible = !!handle && pivot.visible;
        caption.line.setOpacity(clamp((frame - 34) / 18) * (selected ? clamp((270 - frame) / 7) : 1));
      };
    }));
    const sheet = s.group(0, 0, 1140 / s.fit);
    sheet.scale.z = depth;
    const model = s.group(0, 0, 0, sheet);
    const mainId = str(ctx.params[keys.item], '').trim();
    const mainHandle = mainId ? await ctx.resources.item(mainId, { optional: true }) : null;
    if (mainHandle) {
      const mesh = mainHandle.single({ view: 'model', glint: false });
      mesh.scale.setScalar(176);
      model.add(mesh);
    } else if (mainId) {
      s.label(model, keys.item, 0, 0, 10, 120, '#F3E9CC', 'center', '?', 'font');
    }
    const title = headline(sheet, keys.title, true);
    const ink = s.keep(s.quads(9, null, -92));
    sheet.add(ink.object);
    // 起点、宽高和各自的起止帧。左框从右上角逆时针延伸，分隔线从中心向两侧伸出。
    const sides = [
      [-282, -81, 180, 3, 275, 288], [-282, -81, 3, 181, 284, 291],
      [-282, 97, 180, 3, 290, 299], [-105, -81, 3, 181, 298, 314],
      [-70, -57, 370, 1, 273, 286], [-292, -91, 22, 2, 301, 312],
      [-292, -91, 2, 22, 310, 320], [-114, 108, 22, 2, 301, 312], [-94, 88, 2, 22, 310, 320],
    ] as const;
    const gem = s.group(116, -57, 2, sheet);
    const mark = s.keep(s.quads(2, null)); gem.add(mark.object); gem.rotation.z = Math.PI / 4;
    mark.rect(0, -8.5, -8.5, 17, 17); mark.color(0, '#FFFDFE');
    mark.rect(1, -7, -7, 14, 14); mark.color(1, '#CF0FBA'); mark.commit();
    const cards = await Promise.all([0, 1].map(async side => {
      const holder = s.group(25 + 182 * side, 48, 0, sheet);
      const halfHeight = { value: 0 }, radius = { value: 0 }, fill = { value: 0 }, plus = { value: 0 };
      s.plane(holder, 150, 188, -60, PANEL, { halfHeight, radius, fill, plus, side: { value: side } });
      const line = s.group(-64, -79, 2, holder);
      let width = 0;
      const letters = Array.from(segmenter.segment(str(ctx.params[`skill${side + 1}`], '')), ({ segment }) => {
        if (!segment.trim()) { width += 5; return null; }
        const glyph = s.label(line, 'bodyFont', width, 0, 1.33, 127, side ? '#D3FF68' : '#FFFFFF', 'left', segment, 'bodyFont');
        width += glyph.line.width + 1;
        return glyph;
      });
      line.scale.x = Math.min(1, 93 / Math.max(1, width - 1));
      const detail = s.label(holder, keys.detail, -65, -62, 1, 128, '#F6DFC6', 'left', undefined, 'bodyFont');
      const icon = await s.item(holder, `icon${side + 1}`, 52);
      icon.position.y = -17;
      return (frame: number) => {
        const p = reveal(frame);
        holder.visible = p.half > 0;
        halfHeight.value = p.half;
        radius.value = lerpKeys([[284, 0], [291, 6], [300, 15], [308, 31], [316, 43], [330, 51], [350, 54]], frame - side * 4);
        const progress = reveal(frame - side * 13).icon;
        fill.value = progress;
        plus.value = clamp((frame - 306 - 4 * side) / 12) * (1 - clamp(progress));
        const typed = clamp((frame - 273) / 31) * (letters.length + 3);
        letters.forEach((letter, i) => {
          if (!letter) return;
          const scale = clamp((typed - i) / 3);
          letter.holder.scale.setScalar(scale);
          letter.holder.visible = scale > 0;
        });
        detail.line.setOpacity(side === 0 ? clamp((frame - 319) / 13) : 0);
        icon.scale.setScalar(progress);
      };
    }));
    for (const at of [96, 156, 218]) s.cue(at);
    for (const at of [16, 277, 524]) s.cue(at, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { visible, f: frame } = s.sample(t);
        s.root.visible = visible && frame >= 2 && frame < 525;
        f.value = frame;
        slide.value = 53 - stoneHeight(frame);
        exit.value = aperture(frame);
        gridRadii(frame, radii.value);
        choose.visible = frame < 310;
        trim.visible = frame < 66 || (frame > 260 && frame < 283);
        panels.forEach(pose => pose(frame));
        reach.value = reveal(frame).radius;
        sheet.visible = frame >= 263;
        heading(frame);
        title(frame);
        gem.scale.setScalar(clamp((frame - 274) / 12));
        model.position.x = lerpKeys([[273, -3], [279, -24], [286, -51], [296, -96], [304, -156], [316, -192]], frame);
        model.position.y = lerpKeys([[263, -4], [276, 1], [286, -11], [306, -2], [324, 0]], frame);
        model.scale.setScalar(lerpKeys([[263, 0.625], [278, 0.58], [291, 0.74], [305, 0.93], [320, 1]], frame));
        model.rotation.x = lerpKeys([[263, .12], [286, .22], [320, .16], [390, .14]], frame);
        model.rotation.y = lerpKeys([[263, -.36], [286, -.58], [320, -.44], [390, -.4]], frame);
        model.rotation.z = lerpKeys([[263, 0.785], [274, 0.93], [286, 1.72], [300, 3.61], [308, 5.29], [318, 6.51], [332, 6.75], [390, 6.87]], frame);
        sides.forEach(([x, y, w, h, start, end], i) => {
          const p = clamp((frame - start) / (end - start));
          const dx = i === 4 ? w * (1 - p) / 2 : i === 0 || i === 5 ? w * (1 - p) : 0;
          const dy = i === 3 || i === 8 ? h * (1 - p) : 0;
          ink.rect(i, x + dx, y + dy, w * (w > 3 ? p : 1), h * (h > 3 ? p : 1));
          ink.color(i, i === 4 ? '#FFFFFF' : i < 5 ? '#F5DAEE' : '#EA50C7');
        });
        ink.commit();
        cards.forEach(pose => pose(frame));
      },
    };
  },
};
export default template;
