import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { itemMap } from '../../_lib/src/split-item';
import { SEG, clamp, displayAt, gemScale, windowAt, noteAt, noteLetter, pillar, titleAt, titleLayout, trayAt } from './layout';
import { CLOSE, CORNER, GRAY, LETTER, ROOM } from './surface';
import { titleInk } from './heading';

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const s = showcase(ctx, SEG);
    const f = { value: 0 };
    const radius = { value: 0 };
    const fade = { value: 0 }, softness = { value: 0 };
    // 入场圆窗只揭背景，白字先于圆窗露头。退场则裁掉整组。
    s.backdrop(ROOM, { f, fade, radius });
    const opening = { value: 0 }, tailLight = { value: 0 };
    const close = ctx.post(CLOSE, { opening, tailLight, softness, ratio: { value: ctx.stage.aspect } });
    const { THREE } = ctx;
    const id = str(params.item, '').trim();
    const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
    const standard = id === 'minecraft:netherite_axe';
    const icon = s.group(0, 0);
    if (handle) {
      const model = handle.single({ view: 'gui', glint: false });
      model.scale.setScalar(237);
      icon.add(model);
      const map = handle.kind === 'item' ? itemMap(ctx, handle) : null;
      if (map) s.plane(icon, 237, 237, 12, GRAY, { tex: { value: map }, fade, standard: { value: standard } });
    } else if (id) s.label(icon, 'item', 0, 0, 18, 237, '#F3E9CC', 'center', '?', 'font');
    const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
    const titles = ['heading', 'name'].map((key, i) => {
      const label = str(params[key], '').trim();
      const font = fontOf(params.titleFont);
      const letters = Array.from(segmenter.segment(label), part => part.segment);
      const layout = titleLayout(letters, i === 1);
      const height = i ? 37 : 17;
      const depth = 10;
      const base = s.group(i ? 2 : -2, i ? -124.5 : -155.5, 0);
      const glyphs = letters.map((text, j) => {
        if (!text.trim()) return null;
        const bmp = titleInk(label, j, i === 1, font) ?? ctx.text.rasterize({ text, size: i ? 5 : 2, cells: 2, font });
        const tex = s.keep(new THREE.DataTexture(bmp.data.length ? bmp.data.map(v => v * 255) : new Uint8Array(1),
          Math.max(1, bmp.width), Math.max(1, bmp.height), THREE.RedFormat));
        tex.minFilter = tex.magFilter = THREE.NearestFilter;
        tex.needsUpdate = true;
        const { width: w, x } = layout[j]!;
        const glyph = s.plane(base, w + 8, height + depth + 8, i * 2 + 4, LETTER, {
          ink: { value: tex }, fade, softness, seed: { value: j }, depth: { value: depth },
          crimson: { value: i === 1 }, extent: { value: new THREE.Vector2(w, height) },
        });
        glyph.position.x = x;
        return glyph;
      });
      return (frame: number) => glyphs.forEach((glyph, j) => {
        if (!glyph) return;
        const v = frame < (i ? 56.5 : 46.5) ? 0 : titleAt(frame, i === 1, j, letters.length);
        glyph.visible = v > 0;
        glyph.scale.set(v, Math.sqrt(v), 1);
        glyph.position.y = -4 * (1 - v);
      });
    });
    const cornerLights = Array.from({ length: 4 }, () => {
      const size = { value: 0 };
      const glow = s.plane(s.root, 28, 28, -143, CORNER, { softness, size });
      return { glow, size };
    });
    const ink = s.keep(s.quads(17, null, -145));
    const rect = (i: number, x: number, y: number, w: number, h: number, color = '#FDF7FD') => {
      ink.rect(i, x - 320, y - 180, w, h); ink.color(i, color);
    };
    // 底槽和刻柱互斥，顶线只占两柱之间的空隙。
    for (let k = 12; k < 14; k++) ink.color(k, '#FDF7FD');
    const values = [1, 2, 3].map(i => num(params[`stat${i}`], 60));
    const meters = params.meters === true || values.some(v => v !== 60) || params.capLine === false;
    const bars = values.map((v, i) => {
      const x = 320 + (i - 1) * 65;
      const label = s.label(s.root, `label${i + 1}`, x - 320, 138, 1.5, 60, '#FFFFFF', 'center', undefined, 'font');
      const digit = s.label(s.root, 'font', x - 320, 0, 1.4, 50, '#FFFFFF', 'center', String(v), 'font');
      return (frame: number) => {
        const p = pillar(v, frame);
        label.holder.visible = digit.holder.visible = meters && frame > 61;
        digit.holder.position.y = 180 - p.digit;
        if (meters) rect(14 + i, x - 8, p.cap, 16, p.height, '#F96289');
      };
    });
    const gems = Array.from({ length: 5 }, (_, i) => {
      const group = s.group(-37 + i * 18.5, 143.5, -144);
      group.rotation.z = Math.PI / 4;
      const chip = s.keep(s.quads(1, null)); group.add(chip.object);
      chip.rect(0, -4.5, -4.5, 9, 9); chip.color(0, '#FFFFFF', i < 3 ? 1 : 0.076); chip.commit();
      return (frame: number) => { group.scale.setScalar(meters ? 0 : gemScale(frame, i)); };
    });
    const notes = [0, 1].map(i => {
      const holder = s.group(i ? 223 : -223, 0);
      const box = s.keep(s.quads(6, null, -10)); holder.add(box.object);
      box.color(0, '#020001', 0.88);
      const key = `note${i + 1}`;
      const rows = str(params[key], '').split('\n').slice(0, 2);
      const lines = rows.map((text, j) => {
        const line = s.group(i ? 72 : -72, -11 + j * 18, 2, holder);
        let x = 0;
        const letters = Array.from(segmenter.segment(text), ({ segment, index }) => {
          if (!segment.trim()) { x += 5; return null; }
          const accent = j && !(text.startsWith('an ') && index < 3);
          const glyph = s.label(line, key, x, 0, 1.49, 147, accent ? i ? '#FEB83B' : '#FCFF28' : '#FFFFFF', 'left', segment, 'font');
          x += glyph.line.width + 1.4;
          return glyph.holder;
        });
        const content = Math.max(x - 1.4, 1);
        line.scale.x = Math.min(1, (j ? 85 : 147) / content);
        if (i) line.position.x -= content * line.scale.x;
        return (frame: number) => letters.forEach((glyph, k) => {
          if (!glyph) return;
          const p = noteLetter(frame, i === 1, j === 1, k / Math.max(1, letters.length - 1));
          glyph.scale.setScalar(p.scale);
          glyph.position.y = -p.drop;
        });
      });
      return (frame: number) => {
        const p = noteAt(frame, i === 1);
        holder.visible = p.fill > 0 || p.end > p.start;
        holder.position.y = 180 - p.top - 24;
        const h = p.bottom - p.top;
        box.rect(0, -79, -21, p.fill, h - 5);
        box.rect(1, -83 + p.start, -24, p.end - p.start, 1);
        box.rect(2, p.end - 84, -23, 1, (h - 1) * p.down);
        box.rect(3, p.end - 83 - p.lower, h - 24, p.lower, 1);
        box.rect(4, -83, h - 24 - (h - 1) * p.up, 1, (h - 1) * p.up);
        box.rect(5, -83, -24, p.upper, 1);
        for (let k = 1; k < 6; k++) box.color(k, '#FFF0F4', (k === 2 || k === 4 ? 0.62 : 0.73) * (1 - 0.6 * softness.value));
        box.commit();
        for (const draw of lines) draw(frame);
      };
    });
    for (const at of [60, 99, 129, 203]) s.cue(at);
    for (const at of [47, 439]) s.cue(at, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, visible } = s.sample(t);
        f.value = frame;
        const aperture = windowAt(frame);
        s.root.visible = visible && aperture.open;
        radius.value = frame < 410 ? aperture.radius : 375;
        opening.value = aperture.radius;
        tailLight.value = aperture.tail;
        close.enabled = s.root.visible && frame > 410;
        const p = displayAt(frame);
        fade.value = p.fade;
        softness.value = p.softness;
        for (const draw of titles) draw(frame);
        // 下界合金斧的透明边比参考展品宽。放大实际模型，斧柄下端越过框底，刻柱模式另留读数空间。
        icon.rotation.z = Math.PI / 2 + .02 * Math.sin(frame / 34) - (standard && !meters ? .082 : 0);
        icon.position.x = standard && !meters ? -7 : 0;
        icon.position.y = meters ? 26 + .45 * p.lift : -31 + p.lift;
        icon.scale.setScalar(p.scale * (meters ? .59 : standard ? 1.23 : 1));
        icon.visible = p.scale > 0;
        const h = meters ? 105 : 189;
        rect(0, 229, 118, 183 * p.top, 0.85, '#856164');
        rect(1, 412 - 183 * p.bottom, 118 + h, 183 * p.bottom, 0.85, '#856164');
        rect(2, 229, 118 + h * (1 - p.left), 0.85, h * p.left, '#856164');
        rect(3, 412, 118, 0.85, h * p.right, '#856164');
        for (const i of [0, 1]) {
          for (const j of [0, 1]) {
            const side = 10 * clamp((frame - (i ? 49 : j ? 65 : 71)) / 5);
            const k = i * 2 + j;
            const { glow, size } = cornerLights[k]!;
            glow.position.set(229 + i * 183 - 320, 180 - 118 - h * j, -143);
            glow.visible = side > 0 && p.softness > 0;
            size.value = side;
            rect(4 + k, 229 + i * 183 - side / 2, 118 + h * j - side / 2, side, side);
            ink.color(4 + k, '#FDF7FD', 1 - p.softness);
          }
        }
        if (!meters) {
          const tray = trayAt(frame);
          rect(8, tray.start, 336, tray.end - tray.start, 1, '#AC8282');
          rect(9, 271, 336 - tray.left, 1, tray.left, '#AC8282');
          rect(10, 271, 311, tray.top, 1, '#AC8282');
          rect(11, 368, 312, 1, tray.right, '#AC8282');
        }
        if (meters && params.capLine && frame > 61) {
          const cap = pillar(Math.max(...values), frame).cap;
          rect(12, 273, cap, 29, 1); rect(13, 338, cap, 29, 1);
        } else { ink.hide(12); ink.hide(13); }
        for (const draw of [...bars, ...gems, ...notes]) draw(frame);
        ink.commit();
      },
    };
  },
};
export default template;
