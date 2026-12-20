import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { enchantmentFont } from '../../_lib/src/enchantment-book';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { showcase } from '../../_lib/src/showcase';
import { SEG, clamp, exhibitAt, folio, paragraph, reveal, titleInk, trayPhase } from './layout';
import { itemMap } from '../../_lib/src/split-item';
import { headingInk } from './heading';
import { MASK, NEON, RANK, REFLECTION, ROOM, TRAY } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const runesFont = await enchantmentFont(ctx, fontOf(params.runesFont));
    const s = showcase({ ...ctx, params: { ...params, runesFont: { ...runesFont } } }, SEG);
    const f = { value: 0 };
    const edge = { value: 650 };
    const bow = { value: 0 };
    const shift = { value: 0 };
    s.backdrop(MASK, { f, edge, bow }, true);
    const zoom = { value: 0 };
    s.backdrop(ROOM, { f, zoom, shift });
    const pageRoot = s.group(0, 0);
    const typed = (key: string, x: number, y: number, size: number, maxWidth: number, strong = false) => {
      const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
      const letters = str(params[key], '').split('\n').slice(0, 2).flatMap((row, j) => {
        const line = s.group(x, y + 12.5 * j, 2, pageRoot);
        let offset = 0;
        const run = Array.from(segmenter.segment(row), ({ segment }) => {
          if (!segment.trim()) { offset += 4 * size; return null; }
          const glyph = s.keep(clipGlyph(ctx, {
            text: segment, font: fontOf(params[strong ? 'titleFont' : 'font']), size, cells: 2,
            top: key === 'abilities' ? '#FA94EF' : '#FFFFFF', bottom: key === 'abilities' ? '#DE45D2' : '#FBF8FF',
            shadow: null, thicken: key === 'heading' ? 2 : strong ? 1 : 0, thickenY: 0,
          }));
          const holder = s.group(offset, 0, 0, line);
          holder.add(glyph.object);
          // 标题宽 W 和窄 I 分开排。正文去掉半格重描，留出原先的字距。
          const stretch = key === 'heading' ? (segment === 'W' ? 1.42 : segment === 'I' ? .53 : 1) : 1;
          glyph.object.scale.x = stretch;
          glyph.object.position.x = glyph.width * stretch / 2;
          offset += glyph.width * stretch + size * (strong ? .27 : 1);
          return holder;
        });
        // 原片每行单独排版。换成短句不拉伸，长句限制在同一栏内。
        const widths: Record<string, number[]> = { detail1: [192, 201], detail2: [170, 114], detail3: [207, 115], detail4: [151] };
        line.scale.x = Math.min(1, (widths[key]?.[j] ?? maxWidth) / Math.max(1, offset - size * (strong ? .27 : 1)));
        if (strong) line.scale.y = key === 'heading' ? 1.1 : 1;
        return run;
      });
      return (amount: number) => {
        letters.forEach((glyph, k) => {
          if (!glyph) return;
          const scale = clamp(amount * (letters.length + 5) - k) * clamp((amount * (letters.length + 5) - k) / 5);
          glyph.visible = scale > 0;
          glyph.scale.setScalar(scale);
        });
      };
    };
    const selected = num(params.selected, 2);
    const focus = params.focus === true || selected !== 2;
    const ink = s.keep(s.quads(16, null, -32));
    pageRoot.add(ink.object);
    const box = (i: number, x: number, y: number, w: number, h: number, color: string) => {
      ink.rect(i, x - 320, y - 180, w, h); ink.color(i, color);
    };
    box(0, 345, 97, 0.9, 179, '#8C819E'); box(1, 345, 97, 93, 0.9, '#8C819E');
    const rank = s.plane(pageRoot, 98, 15, -32, RANK, {});
    rank.position.set(0, 155.5, -32);
    const phase = { value: 0 };
    const trayLight = s.plane(pageRoot, 214, 90, -30, TRAY, { f, phase });
    trayLight.position.set(132, -126, -30);
    s.label(pageRoot, 'rank', 0, -155, 1.46, 92, '#281530', 'center', undefined, 'titleFont');
    const { THREE } = ctx;
    const name = str(params.name, '').trim();
    const font = fontOf(params.titleFont);
    const face = headingInk(name, font);
    const bmp = face ?? ctx.text.rasterize({ text: name || ' ', size: 5, cells: 2, font });
    const data = face?.data ?? titleInk(bmp.data, bmp.width);
    const tex = s.keep(new THREE.DataTexture(data.length ? data : new Uint8Array(1), Math.max(1, bmp.width), Math.max(1, bmp.height), THREE.RedFormat));
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    const progress = { value: 0 };
    const width = Math.max(1, Math.min(318, (face ? 1 : 2.65) * bmp.width));
    const height = face ? 35 : 40;
    const title = s.plane(pageRoot, width + 58, height + 40, 2, NEON, { ink: { value: tex }, extent: { value: new THREE.Vector2(width, height) }, progress });
    title.position.set(6, 140 - height / 2, 2);
    const head = typed('heading', 35, -64, 2.29, 129, true);
    const tray = typed('abilities', 45, 105, 1.13, 56, true);
    const id = str(params.item, '').trim();
    const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
    const projection = s.group(0, 0);
    const axe = s.group(0, 0, 0, projection);
    if (handle) {
      const exhibit = s.group(0, 0, 0, axe);
      const model = handle.single({ view: 'gui', glint: false });
      const standard = id === 'minecraft:diamond_axe';
      const size = standard ? 229 : 244;
      model.scale.setScalar(size);
      exhibit.add(model);
      if (standard) {
        // 沿物品的对角线换向，使宽侧朝向右上。自选展品保留自身配色和朝向。
        exhibit.scale.x = -1;
        exhibit.rotation.z = -Math.PI / 2;
        const map = handle.kind === 'item' ? itemMap(ctx, handle) : null;
        if (map) s.plane(exhibit, size * 1.14, size * 1.14, 28, REFLECTION, { tex: { value: map } });
      }
    } else if (id) {
      s.label(axe, 'item', 0, 0, 18, 244, '#F3E9CC', 'center', '?', 'font');
    }
    const ring = s.group(-177, 42, -40);
    // 字随圆环转动，左下的反光停在舞台原位。内环更小，亮度低于外环。
    const runes = Array.from(str(params.runes, '').trim()).slice(0, 16);
    const rings = [125, 92].flatMap((radius, layer) => runes.map((r, i) => {
      const a = (i + layer * 0.5) * Math.PI / 8;
      const glyph = s.label(ring, 'runes', radius * Math.sin(a), radius * Math.cos(a), layer ? 1.84 : 2.65, 21,
        layer ? '#ED57B9' : '#F4B3FF', 'center', r);
      glyph.holder.rotation.z = a;
      return (angle: number) => {
        const light = Math.max(0, Math.cos(a + angle + 0.32));
        glyph.line.setOpacity(layer ? 0.12 + 0.35 * light ** 3 : 0.15 + 0.71 * light ** 5);
      };
    }));
    const lines = await Promise.all(['#F804FF', '#FF7AF4', '#FFFF40', '#46D3FF'].map(async (tint, i) => {
      const icon = await s.item(pageRoot, `slot${i + 1}`, 33);
      const marker = s.group(36, -40 + 34.5 * i, 2, pageRoot);
      const dot = s.keep(s.quads(1, null)); marker.add(dot.object); marker.rotation.z = Math.PI / 4;
      dot.rect(0, -3.4, -3.4, 6.8, 6.8); dot.color(0, tint); dot.commit();
      const key = `detail${i + 1}`;
      const text = typed(key, 45, -40 + i * 34.5 - (i === 2 ? .6 : 0), 1.31, 207);
      const label = s.label(s.root, `skill${i + 1}`, 34, -64, 2.65, 244, '#FFFFFF', 'left', undefined, 'titleFont');
      return (frame: number) => {
        const current = folio(frame, selected).active === i;
        const y = focus && current ? 286 : 291;
        box(5 + i * 2, 364 + i * 44, y, 40, 40, focus && current ? tint : '#413444');
        box(6 + i * 2, 365 + i * 44, y + 1, 38, 38, '#09040E');
        if (frame < 26 + 6 * i) { ink.hide(5 + i * 2); ink.hide(6 + i * 2); }
        icon.position.set(64 + i * 44, 160 - y, 0);
        icon.scale.setScalar(clamp((frame - 23 - 4 * i) / 13));
        const v = paragraph(frame, i, selected, focus);
        marker.scale.setScalar(clamp(v * 7));
        text(v);
        label.holder.visible = focus && current && v > 0;
      };
    }));
    for (const at of [26, 48, 65, 76, 84, 102]) s.cue(at);
    for (const at of [19, 420]) s.cue(at, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, visible } = s.sample(t);
        f.value = frame;
        s.root.visible = visible;
        const page = folio(frame, selected);
        edge.value = page.edge;
        s.root.visible = visible && page.open;
        zoom.value = page.zoom;
        bow.value = page.bend;
        shift.value = page.shift;
        pageRoot.position.x = page.shift;
        progress.value = clamp((frame + 1) / 15);
        head(focus ? 0 : reveal(frame, -1));
        tray(clamp((frame - 22) / 26));
        // 外框从右下起，沿底边向左，再从左侧沿顶边合拢。
        const stroke = 494 * clamp((frame - 27) / 22);
        const bottom = Math.min(186, stroke);
        const left = 61 * clamp((stroke - 186) / 61);
        const top = 186 * clamp((stroke - 247) / 186);
        const right = 61 * clamp((stroke - 433) / 61);
        phase.value = trayPhase(frame);
        box(2, 545 - bottom, 336, bottom, 1, '#33233E');
        box(13, 359, 337 - left, 1, left, '#604A69');
        box(14, 359, 275.5, top, 1, '#392745');
        box(15, 544, 276, 1, right, '#604A69');
        box(3, 360, 277, 184, 59, '#11091D');
        ink.color(3, '#11091D', clamp((frame - 29) / 12) * 0.8);
        const pose = exhibitAt(frame, page.itemZoom);
        projection.position.set(pose.x - 320, 180 - pose.y, 0);
        projection.scale.set(id === 'minecraft:diamond_axe' ? pose.width : pose.height, pose.height, 1);
        axe.rotation.z = 1.19;
        ring.position.x = -177 + page.shift;
        ring.rotation.z = frame * 0.006;
        for (const illuminate of rings) illuminate(ring.rotation.z);
        ring.scale.setScalar(page.zoom);
        for (const draw of lines) draw(frame);
        ink.commit();
      },
    };
  },
};
export default template;
