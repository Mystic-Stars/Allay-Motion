// C210 工艺与测值对照。所有字体与图标都取自宿主，背景不使用参考图。
import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { trackedItem } from '../../_lib/src/item-track';
import { recipeClock, recipeInk } from '../../_lib/src/recipe-grid';
import { polishedBow } from './bow';
import { FOREST, MASK, VERTEX } from './backdrop';
import { notePart } from './note';
import { backgroundZoom, composition, CUES, exhibitAt, INSERT, plateAt, ROWS, rowAt, rowText, SEG, showReadings, titleAt, wipeAt } from './layout';

type Material = InstanceType<SetupContext['THREE']['Material']>;
const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const clock = recipeClock(ctx, SEG);
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(v: T) => (own.push(v), v);
    const { wide, fit, uiX, uiY, itemX, itemY, shadowY } = composition(stage.width, stage.height);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);
    gui.root.position.set(uiX * fit, uiY * fit, 0);
    const sheet = keep(new THREE.PlaneGeometry(stage.width, stage.height));
    const wipe = { aspect: { value: stage.width / stage.height }, middle: { value: 0 }, bend: { value: 0 }, direction: { value: 1 }, zoom: { value: 1 } };
    const bg = new THREE.Mesh(sheet, keep(new THREE.ShaderMaterial({
      uniforms: wipe, vertexShader: VERTEX, fragmentShader: FOREST, transparent: true, depthWrite: false, depthTest: false,
    })));
    bg.renderOrder = -200;
    bg.position.z = -2000;
    scene.add(bg);
    const mask = new THREE.Mesh(sheet, keep(new THREE.ShaderMaterial({
      uniforms: wipe, vertexShader: VERTEX, fragmentShader: MASK, colorWrite: false, depthWrite: true,
    })));
    mask.renderOrder = -100;
    mask.position.z = 1500;
    scene.add(mask);

    const fetchItem = async (key: string) => {
      const id = str(params[key], '').trim();
      return id ? ctx.resources.item(id, { optional: true }) : null;
    };
    const result = await fetchItem('result');
    const bow = result && params.result === 'minecraft:bow' && params.polishedBow !== false
      ? polishedBow(ctx, result, own) : null;
    const exhibit = result ? keep(trackedItem(ctx, bow ?? result, {
      unit: 341 * fit, spriteTilt: 45, thickness: 1, restYaw: 22, shadow: bow ? 0 : 0.32, shadowOffset: 0.018,
    })) : null;
    const missing = result ? null : ctx.text.create({ text: '?', size: 22, align: 'center', color: '#FFFFFF' });
    if (missing) scene.add(missing.object);
    const shadow = new THREE.Mesh(keep(new THREE.CircleGeometry(1, 64)), keep(new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.72, depthWrite: false })));
    shadow.scale.set(135 * fit, 16 * fit, 1);
    shadow.renderOrder = -100;
    scene.add(shadow);

    // 标签上沿单独留一条亮边，下沿投出深色阴影。
    const badge = keep(gui.quads(19, null, -4));
    badge.rect(0, 476, 107, 164, 28);
    badge.color(0, '#000000');
    for (let i = 0; i < 18; i++) {
      const k = i / 17;
      const color = i === 0 ? '#F693FF' : `#${(0xd25af4 - (Math.round(19 * k) << 16) - (Math.round(52 * k) << 8)).toString(16)}`;
      badge.rect(i + 1, 476, 104 + i * 28 / 18, 164, 28 / 18);
      badge.color(i + 1, color);
    }
    badge.commit();
    const tag = str(params.tag, '').trim();
    const caption = keep(clipGlyph(ctx, { text: tag, font: fontOf(params.tagFont), size: 2.2, cells: 2, top: '#070309', bottom: '#070309', shadow: null }));
    caption.object.scale.set(Math.min(1.4, 151 / caption.width), 1, 1);
    gui.put(caption.object, 560.25, 120.075, 1);

    // 以每个字素的墨迹范围居中，横向加粗不侵占字间距。四个大写字母的格心相隔约 75 px。
    const headings = ['title1', 'title2'].map((key, i) => {
      const text = str(params[key], '').trim();
      const font = fontOf(params.titleFont);
      const game = font.family === 'embedded:default' || font.family === 'minecraft:default';
      const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text), (part) => part.segment);
      const pitch = Math.min(75.2, 300.8 / Math.max(1, chars.length));
      // 游戏字体的粗体平移会填死 M、N 等字的内角。只扩展两侧的竖笔，保留原来的字腔。
      const strokes: [number, number, number, number][] = [];
      chars.forEach((ch, index) => {
        if (!ch.trim()) return;
        const size = 9.4;
        const widen = game && font.bold && /^[A-Z]$/.test(ch);
        const bmp = ctx.text.rasterize({ text: ch, cells: 2, font: { ...font, bold: widen ? false : font.bold, shadow: false }, size, align: 'left' });
        const ink = (x: number, y: number) => !!bmp.data[y * bmp.width + x];
        let l = bmp.width, r = -1, t = bmp.height, b = -1;
        for (let y = 0; y < bmp.height; y++) for (let x = 0; x < bmp.width; x++) {
          if (!ink(x, y)) continue;
          l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
        }
        if (r < l) return;
        const extra = widen ? 2 : 0;
        const w = r + 1 - l, h = b + 1 - t;
        const sx = Math.min(size / 2, pitch * 0.875 / (w + 2 * extra));
        const sy = Math.min(size / 2, 65.8 / h);
        const cx = (index + 0.5) * pitch - 4.7;
        const cy = 176.65 + i * 77.125;
        // 标准七行字身的斜笔加重时，同时下移横梁并留出笔画之间的空隙。
        // 只调游戏字的标准格距，其他字宽、用户字体和非粗体沿用实际墨迹。
        if (widen && w === 10 && h === 14 && /^[AMNEF]$/.test(ch)) {
          const bar = (row: number, left: number, right: number) => {
            strokes.push([cx + (left - 3.5) * 2 * sx, cy + (row - 3.5) * 2 * sy, (right - left) * 2 * sx, 2 * sy]);
          };
          for (let row = 0; row < 7; row++) {
            if (ch === 'M') {
              const stem = row === 1 ? 3 : 2;
              if (row === 2 || row === 3) bar(row, 0, 7);
              else {
                bar(row, 0, stem);
                bar(row, 7 - stem, 7);
                if (row === 4) bar(row, 3, 4);
              }
            } else if (ch === 'N') {
              if (row === 3) bar(row, 0, 7);
              else {
                bar(row, 0, row < 3 ? 2 + row : 3);
                bar(row, row < 3 ? 5 : Math.min(5, row), 7);
              }
            } else if (ch === 'A') {
              if (row < 2) bar(row, 2 - row, 5 + row);
              else if (row === 4) bar(row, 0, 7);
              else { bar(row, 0, 3); bar(row, 5, 7); }
            } else {
              bar(row, 0, row === 0 || (row === 6 && ch === 'E') ? 7 : row === 3 ? 6 : 3);
            }
          }
          return;
        }
        for (let y = t; y <= b; y++) {
          let x = l;
          while (x <= r) {
            if (!ink(x, y)) { x++; continue; }
            const start = x;
            while (x <= r && ink(x, y)) x++;
            // 两边都有空白的单竖笔居中增厚，单边竖笔向外加粗。
            const both = widen && /^[EFLIT]$/.test(ch);
            const left = start - l - (both || start === l ? extra : 0);
            const right = x - l + (both || x > r ? extra : 0);
            strokes.push([cx + (left - w / 2) * sx, cy + (y - t - h / 2) * sy, (right - left) * sx, sy]);
          }
        }
      });
      const layers = ['#030105', '#FFFFFF'].map((color, layer) => {
        const batch = keep(gui.quads(strokes.length, null, layer ? 1 : -1));
        strokes.forEach(([x, y, w, h], k) => {
          batch.rect(k, x, y + (layer ? 0 : 6.3), w, h);
          batch.color(k, color);
        });
        batch.commit();
        return batch;
      });
      return (x: number, alpha: number) => {
        for (const batch of layers) {
          batch.object.position.x = x;
          batch.setOpacity(alpha);
        }
      };
    });

    // 只对这次显示使用独立的透明度，防止同一物品在两个格子或说明行之间相互影响。
    const icon = async (key: string, size: number, fallback: string) => {
      const handle = await fetchItem(key);
      const mark = !handle && str(params[key], '').trim() ? ctx.text.create({ text: fallback, align: 'center', color: '#FFFFFF', size: size / 12 }) : null;
      const obj = handle?.single({ view: 'gui', glint: false }) ?? mark?.object ?? new THREE.Group();
      const inks: Material[] = [];
      if (handle) {
        obj.scale.setScalar(size);
        const copy = (m: Material) => {
          if (!(m instanceof THREE.MeshBasicMaterial)) return m;
          const ink = keep(new THREE.MeshBasicMaterial({ map: m.map, color: m.color, side: m.side, vertexColors: m.vertexColors, transparent: true, alphaTest: 0.001, depthWrite: false }));
          inks.push(ink);
          return ink;
        };
        obj.traverse((part) => {
          if (part instanceof THREE.Mesh) part.material = Array.isArray(part.material) ? part.material.map(copy) : copy(part.material);
        });
      }
      gui.put(obj, 0, 0, 25);
      return (x: number, y: number, alpha: number) => {
        obj.visible = alpha > 0;
        obj.position.set(x, -y, 25);
        for (const ink of inks) ink.opacity = alpha;
        mark?.setOpacity(alpha);
      };
    };
    const plate = keep(gui.quads(56, null, -10));
    const { rect, slot } = recipeInk(plate);
    rect(2, 2, 184, 185, '#000000');
    rect(-2, 1, 186, 180, '#000000');
    rect(1, -2, 179, 188, '#000000');
    rect(0, 0, 180, 180, '#C6C6C6');
    rect(0, 3, 6, 175, '#FFFFFF');
    rect(3, 0, 175, 6, '#FFFFFF');
    rect(3, 178, 178, 6, '#595959');
    rect(179, 3, 6, 178, '#595959');
    const seats = await Promise.all(INSERT.map(async (_, i) => {
      const x = 42 + i % 3 * 50, y = 42 + Math.floor(i / 3) * 50;
      slot(x, y, 50, 2.8, '#8B8B8B');
      const draw = await icon(`part${i + 1}`, 39, String(i + 1));
      return (left: number, alpha: number) => draw(left + x, 317 + y, alpha);
    }));
    plate.commit();
    const values = [num(params.value1, 60), num(params.value2, 60)];
    const readings = showReadings(str(params.readings, 'auto'), values[0]!, values[1]!);
    const descriptions = await Promise.all(ROWS.map(async (_, i) => {
      const draw = await icon(`icon${i + 1}`, 38, i ? 'B' : 'A');
      const text = rowText(str(params[`label${i + 1}`], ''), values[i]!, readings);
      const font = fontOf(params[`labelFont${i + 1}`]);
      // 游戏字尾数和正文之间约六格。按实际字宽定位，用户字体保留整行的字距和基线。
      const content = text.replace(/[\r\n]+/gu, ' ');
      const game = font.family === 'embedded:default' || font.family === 'minecraft:default';
      const suffix = game && !readings && /^(.+\S) (\d+)$/u.exec(content);
      const size = 3.83;
      let width = 0;
      const parts = (suffix ? [suffix[1]!, suffix[2]!] : [content]).map((part, j) => {
        const glyphs = keep(notePart(ctx, part, font, size));
        const offset = width + (j ? 5 * size : 0);
        width = offset + glyphs.width;
        gui.put(glyphs.object, offset, 0, 2);
        return { glyphs, offset };
      });
      const scale = Math.min(1, (wide ? 326 : 307) / Math.max(1, width));
      for (const { glyphs } of parts) glyphs.object.scale.set(scale, 0.98, 1);
      return (f: number, frame: number) => {
        const { x, y, alpha } = rowAt(f, frame, i);
        draw(x + 11, y + 3, alpha);
        for (const { glyphs, offset } of parts) {
          glyphs.object.position.set(x + 41.5 + i * 0.75 + offset * scale, -y - 2, 2);
          glyphs.setOpacity(alpha);
        }
      };
    }));
    clock.cue(CUES.enter, 'moveSound', 'moveVolume');
    clock.cue(CUES.report);
    clock.cue(CUES.exit, 'moveSound', 'moveVolume');
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const edge = wipeAt(f);
        wipe.middle.value = edge.middle;
        wipe.bend.value = edge.bend;
        wipe.direction.value = edge.direction;
        wipe.zoom.value = backgroundZoom(f);
        gui.root.visible = bg.visible = mask.visible = shadow.visible = visible;
        const pose = exhibitAt(f);
        const x = (pose.x - itemX) * fit;
        const y = (itemY - pose.y) * fit;
        exhibit?.update({ ...pose, x, y, scale: visible ? pose.scale : 0 });
        if (missing) {
          missing.object.visible = visible;
          missing.object.position.set(x, y, 0);
          missing.object.scale.setScalar(fit);
        }
        shadow.position.set(x, (shadowY + (wide ? pose.shadowLift : 0)) * fit, -180);
        const title = titleAt(f);
        badge.object.visible = caption.object.visible = !!tag;
        badge.object.position.x = title.x - 476;
        caption.object.position.x = title.x + 84.25;
        badge.setOpacity(title.alpha);
        caption.setOpacity(title.alpha);
        for (const draw of headings) draw(title.x, title.alpha);
        const p = plateAt(f, frame);
        plate.object.position.set(p.x, -317, -10);
        plate.setOpacity(p.alpha);
        seats.forEach((draw, i) => draw(p.x, i < p.count ? p.alpha : 0));
        for (const draw of descriptions) draw(f, frame);
      },
      dispose() { for (const resource of own) resource.dispose(); },
    };
  },
};
export default template;
