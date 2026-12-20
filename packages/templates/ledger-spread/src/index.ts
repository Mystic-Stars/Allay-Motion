import type { TemplateModule } from '@allay/template-sdk';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { bookAt, clamp, exhibitAt, exhibitLayout, fanAt, fanEdgeAt, impressionAt, letterAt, metricsMode, pageCenter, projection, rowAt, SEG, SHEETS, TITLES } from './layout';
import { PAPER, VERTEX } from './paper';

const themes = [
  ['#5D80DE', '#363D66', '#ABB0BF'],
  ['#2A273B', '#1A1414', '#B1A7A6'],
  ['#470C41', '#2A1126', '#B7A3AD'],
] as const;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const text = (key: string) => str(params[key], '').normalize('NFC').trim().replace(/\s+/gu, ' ');
    const values = TITLES.map((_, i) => num(params[`value${i + 1}`], 12));
    const labels = TITLES.map((_, i) => text(`label${i + 1}`));
    const metrics = metricsMode(text('display'), text('name'), labels, values);
    const vertical = stage.width / stage.height <= 1.25;
    const fit = vertical ? Math.min(stage.width / 460, stage.height / 944) : Math.min(stage.width / 960, stage.height / 540);
    const gui = createGui(ctx, 1);
    const root = gui.root;
    const owned: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(r: T) => (owned.push(r), r);
    const geometry = keep(new THREE.PlaneGeometry(320, 394));
    const pivots: InstanceType<typeof THREE.Group>[] = [];
    function page(side: number, index = -1, cover = 0) {
      const pivot = new THREE.Group();
      pivot.matrixAutoUpdate = false;
      pivots.push(pivot);
      root.add(pivot);
      const sheet = new THREE.Group();
      const center = pageCenter(vertical, side);
      sheet.position.set(center.x, center.y, 0);
      pivot.add(sheet);
      const theme = themes[index] ?? themes[1];
      const stain = { value: 0 };
      const ink = new Float32Array([1, 3, 5].map(k => parseInt(theme[0].slice(k, k + 2), 16)));
      const material = keep(new THREE.ShaderMaterial({
        // 透视项会让临近侧立时的仿射行列式反号。正反页由 show 选择，纸面自身不再按仿射朝向剔除。
        side: THREE.DoubleSide,
        vertexShader: VERTEX, fragmentShader: PAPER,
        uniforms: {
          cover: { value: cover }, side: { value: side }, entry: { value: index + 1 },
          vertical: { value: +vertical }, metrics: { value: +metrics }, ink: { value: ink }, stain,
        },
      }));
      sheet.add(new THREE.Mesh(geometry, material));
      // 内容原点在纸页左上角。物品保留资源栈给出的朝向，把厚度限制在页层之间。
      const content = new THREE.Group();
      content.position.set(-160, 197, 1);
      sheet.add(content);
      return { pivot, content, stain, theme };
    }
    type Page = ReturnType<typeof page>;
    const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
    const chars = (s: string) => Array.from(segmenter.segment(s), x => x.segment);
    function line(leaf: Page, key: string, s: string, size: number, x: number, y: number, max: number,
      color: string, shadow: string | null, align: 'left' | 'center' | 'right' = 'center') {
      const group = new THREE.Group();
      leaf.content.add(group);
      const font = fontOf(params[`${key}Font`]);
      const heading = /^(title|subtitle)/u.test(key);
      const game = (font.family === 'embedded:default' || font.family === 'minecraft:default') && font.bold;
      // 仅调整默认书名字形。小写字母的字腔增高一行，保留横笔原厚度和基线。
      function bookGlyph(ch: string) {
        if (!game || !shadow || font.italic || font.underline || font.strikethrough || font.outline) return null;
        if (ch !== 'm' && !(heading && /^[aceimnorsudI]$/u.test(ch))) return null;
        const bmp = ctx.text.rasterize({ text: ch, size, font: { ...font, bold: false, shadow: false }, align: 'left', cells: 1 });
        if (bmp.height !== 8 || (ch === 'm' && (bmp.width !== 6 || !bmp.data[26]))) return null;
        const advance = bmp.width + 1;
        const marks = keep(gui.quads(2 * bmp.data.length, null));
        let index = 0;
        for (const offset of [.86, 0]) {
          for (const [j, bit] of bmp.data.entries()) {
            if (!bit) continue;
            const col = j % bmp.width, row = Math.floor(j / bmp.width);
            const lift = heading && ch !== 'I' && ch !== 'i' && row >= 2 && row <= 3;
            let left = col, weight = 1.92;
            if (ch === 'm') {
              // 中竖笔从宿主字腔的分隔处向下延伸，左右各留不足半格的空隙。
              if (row === 4 && col === 2) { left = 2.22; weight = 1.56; }
              if (row >= 4 && col !== 2) { left = col === 0 ? 0 : 4.22; weight = 1.78; }
              if (row === 2 && col === 1) weight = 1.35;
            } else if (ch === 'I' && (row === 0 || row === 6)) {
              left += (col - 1) * .38;
            }
            const top = row - (lift ? 1 : 0);
            marks.rect(index, (left - advance / 2 + offset) * size, (top - 4 + offset) * size,
              weight * size, (lift && row === 3 || ch === 'm' && row === 4 && col === 2 ? 2 : 1) * size);
            marks.color(index++, offset ? shadow : color);
          }
        }
        marks.commit();
        return { object: marks.object, width: advance * size, setOpacity: marks.setOpacity };
      }
      let width = 0;
      const letters = chars(s).map(ch => {
        if (ch === ' ') {
          width += size * 4;
          return null;
        }
        const glyph = bookGlyph(ch) ?? keep(clipGlyph(ctx, { text: ch, font, size, cells: 2, top: color, bottom: color,
          shadow: shadow ? { color: shadow, offset: .86 } : null }));
        group.add(glyph.object);
        glyph.object.position.set(width + glyph.width / 2, 0, 0);
        width += glyph.width;
        return glyph;
      });
      width = Math.max(0, width - size);
      const widthScale = heading && game ? (key.startsWith('subtitle') ? 1.17 : 1.06) : 1;
      const scale = Math.min(1, max / Math.max(1, width * widthScale));
      group.scale.set(scale * widthScale, scale * (key.startsWith('note') && game ? 1.13 : 1), 1);
      group.position.set(x - width * widthScale * scale * (align === 'center' ? .5 : align === 'right' ? 1 : 0), -y, .2);
      return { group, letters, center: width / 2 };
    }
    function animated(leaf: Page, keys: string[], lines: string[], title: boolean) {
      const letters = lines.flatMap((s, row) => {
        const { letters: glyphs, center } = line(leaf, keys[row]!, s, title ? 3.59 : row ? 1.59 : 1.77, 160,
          title ? 53.6 + row * 34 : 146 + row * 17, title ? 161 : 216,
          leaf.theme[title ? 0 : 1], title ? leaf.theme[2] : null);
        return glyphs.map((g, column) => ({ g, center, column, count: glyphs.length,
          subtitle: row > 0, origin: g?.object.position.x ?? 0 }));
      });
      return (age: number) => {
        letters.forEach(({ g, center, column, count, subtitle, origin }, i) => {
          if (!g) return;
          const p = letterAt(age, title ? column : i, title ? count : letters.length, title, subtitle);
          g.object.position.x = center + (origin - center) * p.spread + p.offset;
          g.object.visible = p.alpha > 0;
          g.setOpacity(p.alpha);
          g.object.scale.setScalar(p.scale);
        });
      };
    }
    async function place(leaf: Page, key: string, x: number, y: number, size: number, entry?: number) {
      const id = text(key);
      const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
      const group = new THREE.Group();
      const item = handle?.single() ?? ctx.text.create({ text: '?', align: 'center', size: .08, color: leaf.theme[1] }).object;
      if (entry !== undefined && handle) {
        const { angle, tint } = exhibitLayout(entry, id);
        item.rotation.z = angle;
        // 只改当前展示实例的材质副本。保留原版物品完整模型、贴图、透明边和资源包替换。
        if (tint) item.traverse(part => {
          if (!(part instanceof THREE.Mesh) || !(part.material instanceof THREE.MeshBasicMaterial)) return;
          const material = keep(part.material.clone());
          material.color.r *= tint[0];
          material.color.g *= tint[1];
          material.color.b *= tint[2];
          part.material = material;
        });
      }
      group.add(item);
      group.position.set(x, -y, .7);
      group.scale.set(size, size, 1.2);
      leaf.content.add(group);
      return group;
    }
    const front = page(1, -1, 1);
    const back = page(-1, -1, 2);
    for (const i of [0, 1]) {
      const key = `cover${i + 1}`;
      line(front, key, text(key), 4.34, 160, 50 + i * 39, 263, '#FFC407', '#390905');
    }
    const leaves = Array.from({ length: SHEETS }, (_, i) => ({
      front: page(1), reverse: i === SHEETS - 1 ? null : page(-1),
    }));
    const spreads: { left: Page; right: Page; update(f: number): void }[] = [];
    for (const [i, start] of TITLES.entries()) {
      if (i && metrics) break;
      const left = page(-1, i), right = page(1, i);
      const key = i + 1;
      const itemKey = metrics ? 'item' : 'item' + key;
      const layout = metrics ? { x: 160, y: 175, width: 211, height: 211 } : exhibitLayout(i, text(itemKey));
      const main = await place(left, itemKey, layout.x, layout.y, 1, metrics ? undefined : i);
      const actions: ((f: number) => void)[] = [];
      if (metrics) {
        line(left, 'name', text('name'), 3.6, 160, 323, 235, left.theme[1], left.theme[2]);
        values.forEach((v, j) => {
          const { units, y } = rowAt(0, j, v);
          const label = line(right, `label${j + 1}`, labels[j]!, 2.7, 52, y, 144, right.theme[1], null, 'left');
          const digits = [...String(v)].reverse().map((digit, k) =>
            line(right, 'value', digit, 3, units - k * 20, y, 18, right.theme[1], null, 'right'));
          const rule = keep(gui.quads(2, null));
          right.content.add(rule.object);
          rule.rect(0, 52, y + 21, 216, 4);
          rule.color(0, '#D3BA93');
          rule.color(1, right.theme[0]);
          actions.push(f => {
            const { amount, length } = rowAt(f, j, v);
            label.group.visible = rule.object.visible = amount > 0;
            for (const digit of digits) digit.group.visible = amount >= .5;
            rule.rect(1, 52, y + 21, length, 4);
            rule.commit();
          });
        });
      } else {
        const keys = [`title${key}`, `subtitle${key}`];
        const title = animated(right, keys, keys.map(text), true);
        const note = `note${key}`;
        const body = chars(text(note));
        const split = body.length <= 18 ? body.length : Math.max(1, Math.round(body.length * .66));
        const space = body.lastIndexOf(' ', split + 1);
        const cut = body.length > 18 && space >= split - 4 ? space : split;
        const lines = [body.slice(0, cut).join('').trim(), body.slice(cut).join('').trim()];
        const description = animated(right, [note, note], lines, false);
        actions.push(f => { title(f - start); description(f - start); });
        await place(right, `first${key}`, 118, 278.5, 66);
        await place(right, `second${key}`, 203, 278.5, 66);
      }
      spreads.push({ left, right, update(f: number) {
        const p = metrics ? impressionAt(f - 78) : exhibitAt(f, i);
        const scale = 'item' in p ? p.item : p.size;
        left.stain.value = p.stain;
        main.visible = scale > 0;
        main.scale.set(layout.width * scale, layout.height * scale, 1.2);
        for (const draw of actions) draw(f);
      } });
    }
    if (typeof params.sound === 'string') {
      for (const f of metrics ? [120] : [81, 294, 472, 663]) {
        ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, .3) });
      }
    }
    // 沿书脊投影，外沿随深度放大。窄画幅绕横轴向上翻，字仍保持直立。
    function show(leaf: Page, phase: number, z: number, height = 1, shear = 0, lift = 0) {
      const { extent, depth, perspective } = projection(phase, vertical, lift);
      if (extent < .00001) return;
      leaf.pivot.visible = true;
      leaf.pivot.matrix.elements = vertical
        ? [1, 0, 0, 0, 0, extent, -depth, -perspective, 0, 0, 1, 0, 0, 0, z, 1]
        : [extent, shear * extent, depth, perspective, 0, height, 0, 0, 0, 0, 1, 0, 0, 0, z, 1];
    }
    function fanPage(leaf: Page, phase: number, z: number, edge: ReturnType<typeof fanEdgeAt>) {
      const flat = Math.cos(Math.PI * phase);
      show(leaf, phase, z, 1 + flat * (edge.height - 1), edge.drop / 320);
    }
    const first = spreads[0]!, last = spreads[spreads.length - 1]!;
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        root.visible = f < 690.5 && Math.min(t, win.duration - t) * stage.fps > .5;
        if (!root.visible) return;
        const p = bookAt(f, metrics);
        const scale = fit * p.scale;
        root.scale.setScalar(scale);
        root.rotation.z = p.tilt;
        if (vertical) {
          const hinge = -197 * (1 - clamp((f - 42) / 54)) + 197 * clamp((f - 619) / 48);
          root.position.set(0, -hinge * scale - Math.max(0, p.y - 274) * stage.height / 540, 0);
        } else root.position.set((p.x - 480) * fit, (270 - p.y) * fit, 0);
        for (const pivot of pivots) pivot.visible = false;
        for (const spread of spreads) spread.update(f);
        if (f < 138) {
          const open = fanAt(f, 0);
          if (open === 0) { show(front, 0, 0); return; }
          const leftEdge = fanEdgeAt(f, true), rightEdge = fanEdgeAt(f, false);
          fanPage(first.right, 0, 0, rightEdge);
          if (open < .5) show(front, open, 55);
          else fanPage(back, open - 1, 0, leftEdge);
          leaves.forEach((leaf, i) => {
            const phase = fanAt(f, i + 1);
            if (phase < .5) fanPage(leaf.front, phase, 48 - i * 4, rightEdge);
            else fanPage(leaf.reverse ?? first.left, phase - 1, 4 + i * 4, leftEdge);
          });
        } else if (f >= SEG.outStart) {
          if (p.close < .95) show(last.left, 0, 0);
          if (p.close < .5) show(last.right, p.close, 4, 1, 0, p.lift);
          else show(back, p.close - 1, 4, 1 + .045 * clamp((f - 642) / 8) * clamp((679 - f) / 15));
        } else if (metrics) {
          show(first.left, 0, 0);
          show(first.right, 0, 0);
        } else {
          const previous = spreads[p.turn - 1]!, next = spreads[p.turn]!;
          if (p.phase < 1) show(previous.left, 0, 0);
          if (p.phase > 0) show(next.right, 0, 0);
          if (p.phase < .5) show(previous.right, p.phase, 4, 1, 0, p.lift);
          else show(next.left, p.phase - 1, 4);
        }
      },
      dispose() { for (const r of owned) r.dispose(); },
    };
  },
};
export default template;
