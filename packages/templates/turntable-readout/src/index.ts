// C114。舞台、检视框和说明各自定位，只有展品绕长轴旋转。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { bladeModel } from './blade';
import { letter } from './letter';
import { trackedItem } from '../../_lib/src/item-track';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { lerpKeys } from '../../_lib/src/ref-track';
import { barAt, clamp, CONFIRM, copyAt, copyScale, LABELS, letterAt, meters, poseAt, runeSlot, SEG, TRACK, wipeAt } from './layout';
import { MASK, ROOM, VERTEX } from './stage';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage, scene } = ctx;
    const owned: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(resource: T) => (owned.push(resource), resource);
    const clock = recipeClock(ctx, SEG);
    const wide = stage.width / stage.height > 1.25;
    const fit = wide ? Math.min(stage.width / 960, stage.height / 540) : Math.min(stage.width / 540, stage.height / 950);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);
    gui.root.position.set(-480 * fit, 270 * fit, 0);
    const uniforms = {
      canvas: { value: new THREE.Vector2(stage.width / fit, stage.height / fit) },
      front: { value: 0 }, leave: { value: 0 }, centerHole: { value: 65 }, spread: { value: 0 },
      horizon: { value: 445 }, progress: { value: 0 }, clockFrame: { value: 0 },
      origin: { value: new THREE.Vector2() }, exhibit: { value: new THREE.Vector2() }, copyOrigin: { value: new THREE.Vector2() }, frameScale: { value: 1 },
    };
    const sheet = keep(new THREE.PlaneGeometry(stage.width, stage.height));
    const room = new THREE.Mesh(sheet, keep(new THREE.ShaderMaterial({
      uniforms, vertexShader: VERTEX, fragmentShader: ROOM, transparent: true, depthWrite: false, depthTest: false,
    })));
    room.renderOrder = -200;
    room.position.z = -2000;
    const mask = new THREE.Mesh(sheet, keep(new THREE.ShaderMaterial({
      uniforms, vertexShader: VERTEX, fragmentShader: MASK, colorWrite: false, depthWrite: true,
    })));
    mask.renderOrder = -100;
    mask.position.z = 1500;
    scene.add(room, mask);
    const fetch = async (key: string) => {
      const id = str(params[key], '').trim();
      return id ? ctx.resources.item(id, { optional: true }) : null;
    };
    const handle = await fetch('item');
    const blade = handle && wide && params.item === 'minecraft:iron_sword' ? bladeModel(ctx, handle) : null;
    const item = handle && !blade ? keep(trackedItem(ctx, handle, {
      unit: 360 * fit, spriteTilt: 45, thickness: 1.4, shadow: .45, shadowOffset: .022, restYaw: 0, sheen: true,
    })) : null;
    const missing = handle ? null : ctx.text.create({ text: '?', size: 19, align: 'center', color: '#FFE5EA' });
    if (missing) gui.put(missing.object, 0, 0, 0);
    const yaw = num(params.yaw, 24);

    // 每条边从两处缺口向前描出。外折角、白框、红框各自收笔。
    const border = keep(gui.quads(16, null, -360));
    const drawBorder = (f: number) => {
      for (let i = 0; i < 4; i++) {
        const left = i % 2 === 0, top = i < 2;
        const x = left ? -198.5 : 198.5, y = top ? -197 : 197;
        const len = 34 * clamp((f - 36) / 9);
        const opacity = clamp((f - 39) / 20);
        border.color(2 * i, '#FFF9F6', opacity);
        border.color(2 * i + 1, '#FFF9F6', opacity);
        border.rect(2 * i, left ? x : x - len, y - 1, len, 2);
        border.rect(2 * i + 1, x - 1, top ? y : y - len, 2, len);
      }
      for (let i = 0; i < 2; i++) {
        const base = 8 + i * 4;
        const half = i ? 134 + 10 * clamp((42 - f) / 20) : 179 + 5 * clamp((60 - f) / 18);
        const end = half * 2, stroke = i ? 2 : 1.65;
        const across = lerpKeys([[30, 0], [35, .045], [42, .19], [56, .49], [70, .71], [85, .82], [107, .93], [134, 1]], f);
        const down = i ? lerpKeys([[17, 0], [23, .39], [30, .7], [40, 1]], f) : clamp((f - 21) / 12);
        const bottom = i ? lerpKeys([[40, 0], [42, .05], [60, .54], [85, .82], [112, 1]], f) : clamp((f - 30) / 12);
        const up = i ? lerpKeys([[38, 0], [42, .19], [60, .5], [85, .81], [107, .93], [134, 1]], f) : lerpKeys([[38, 0], [42, .2], [60, .54], [85, .81], [107, .93], [134, 1]], f);
        const top = i ? down : across;
        border.rect(base, i ? half - end * top : -half, -half - stroke / 2, end * top, stroke);
        border.rect(base + 1, half - stroke / 2, i ? -half : half - end * up, stroke, end * (i ? down : up));
        border.rect(base + 2, i ? half - end * bottom : -half, half - stroke / 2, end * bottom, stroke);
        border.rect(base + 3, -half - stroke / 2, -half, stroke, end * (i ? up : down));
      }
      border.commit();
    };
    for (let i = 0; i < 16; i++) border.color(i, i < 12 ? '#FFF9F6' : '#FF3657');
    const runeStyle = fontOf(params.runeFont);
    const alt = runeStyle.family === 'minecraft:alt';
    const atlas = alt ? await ctx.resources.texture('minecraft:font/ascii_sga', { optional: true }) : null;
    const img: unknown = atlas?.image;
    const usable = img && typeof img === 'object' && 'width' in img && 'height' in img && typeof img.width === 'number' && typeof img.height === 'number'
      && img.width >= 128 && img.height >= 128 && img.width % 16 === 0 && img.height % 16 === 0;
    const runeFont = alt && !usable ? { ...runeStyle, family: 'embedded:default' } : runeStyle;
    const split = (text: string) => Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text), v => v.segment);
    const runes = split(str(params.runes, '')).map((ch, i, chars) => {
      const slot = runeSlot(i, chars.length);
      const t = ctx.text.create({ text: ch, align: 'center', size: 2.7, font: runeFont, color: ['#FF1225', '#FF243C', '#FF6479', '#FF889A'][i] ?? '#FFEFEB' });
      border.object.add(t.object);
      return (f: number) => {
        const k = clamp((f - slot.start) / 24);
        const s = Math.min(1, slot.size / Math.max(1, t.width, t.height));
        t.object.scale.setScalar(s * k);
        t.object.rotation.z = (i < 8 ? -Math.PI / 2 : 0) + (1 - k) * 1.1 + .14 * Math.sin(f * .039 + i);
        t.object.position.set(slot.x, -slot.y, 1);
        t.setOpacity(k);
      };
    });
    const copy = new THREE.Group();
    gui.put(copy, 0, 0, 0);
    const values = LABELS.map((_, i) => num(params[`value${i + 1}`], 65));
    const stats = meters(str(params.readings, 'auto'), values);
    const line = (key: string, fontKey: string, x: number, y: number, start: number, title: boolean) => {
      const text = split(str(params[key], '').normalize('NFC').trim().replace(/\s+/gu, ' '));
      const font = fontOf(params[fontKey]);
      const group = new THREE.Group();
      group.position.set(x, -y - (title ? 3.65 : stats.show ? 0 : 1.35), 0);
      if (title) group.rotation.z = .005;
      copy.add(group);
      let width = 0;
      const letters = text.map((ch, i) => {
        if (!ch.trim()) { width += title ? 25.5 : 19.2; return null; }
        const glyph = keep(letter(ctx, ch, font, title));
        const cx = width + glyph.width / 2;
        width += glyph.width;
        group.add(glyph.object);
        return (f: number) => {
          const s = letterAt(f, start, i, text.length, title);
          glyph.object.visible = s.alpha > 0;
          glyph.object.position.set(cx, -s.rise, 0);
          glyph.object.scale.setScalar(s.size);
          glyph.setOpacity(s.alpha);
        };
      });
      const cap = title ? 362 : stats.show ? 224 : 263;
      const scale = Math.min(title ? 1.28 : 1.04, cap / Math.max(1, width));
      group.scale.set(scale, Math.min(1, scale * 1.3), 1);
      return (f: number) => { for (const animate of letters) animate?.(f); };
    };
    const heading = line('title', 'titleFont', 0, 0, 103, true);
    const rows = await Promise.all(LABELS.map(async (start, i) => {
      const y = 74 + i * 78.5;
      const draw = line(`label${i + 1}`, `labelFont${i + 1}`, 86, y, start, false);
      const badge = new THREE.Group();
      copy.add(badge);
      // 逐行铺出阶梯菱形。暖色两侧发亮，绿色上方有折边，蓝色向右留亮纹。
      const tile = keep(gui.quads(96, null));
      badge.add(tile.object);
      const colors = [
        ['#54080B', '#9C1812', '#DD3712', '#FF8026', '#FFEF90'],
        ['#0A3107', '#195A04', '#2F8D0B', '#64D222', '#F3FFD3'],
        ['#071E48', '#073575', '#07549D', '#009CD9', '#6BF5FF'],
      ][i]!;
      let quad = 0;
      const stripe = (x: number, y: number, width: number, height: number, shade: number) => {
        tile.rect(quad, x, y, width, height);
        tile.color(quad++, colors[shade]!);
      };
      for (let row = -10; row <= 10; row++) {
        const half = 26.25 - Math.abs(row) * 2.5;
        const y = row * 2.5 - 1.25;
        stripe(-half, y, 2 * half, 2.5, row > 0 ? 0 : 1);
        if (half < 4) continue;
        const highlight = i === 0 ? Math.abs(row) < 3 : i === 1 ? row > 0 : row % 3 === 0;
        stripe(2.5 - half, y, 2 * half - 5, 2.5, highlight ? 3 : 2);
        if (half > 7) stripe(6 - half, y, 2 * half - 12, 2.5, row < 0 ? 1 : 0);
        if (i === 0 && Math.abs(row) <= 2) {
          stripe(3 - half, y, 6, 2.5, 4);
          stripe(half - 9, y, 6, 2.5, 4);
        }
        if (i === 2 && highlight) stripe(3, y, half - 3, 2.5, row === 0 ? 4 : 3);
      }
      if (i === 1) {
        stripe(-17, -20, 34, 2.5, 4);
        for (const x of [-17, 14.5]) {
          stripe(x, -17.5, 2.5, 11, 4);
          stripe(x, -6.5, 2.5, 9, 3);
        }
      }
      tile.commit();
      const handle = await fetch(`icon${i + 1}`);
      const icon = handle?.single({ view: 'gui', glint: false }) ?? ctx.text.create({ text: String(i + 1), size: .12, color: '#FFFFFF', align: 'center' }).object;
      badge.add(icon);
      icon.position.z = 30;
      icon.scale.setScalar(34);
      const bars = stats.show ? keep(gui.quads(3, null)) : null;
      const label = bars ? ctx.text.create({ text: String(values[i]), size: 3, align: 'right', font: fontOf(params.valueFont), color: '#FFFFFF' }) : null;
      if (bars && label) {
        copy.add(bars.object, label.object);
        bars.color(0, '#42131B'); bars.color(1, '#FF5263'); bars.color(2, '#FFF0CD');
        label.object.scale.setScalar(Math.min(1, 55 / Math.max(1, label.width), 26 / Math.max(1, label.height)));
        label.object.position.set(385, -y, 2);
      }
      return (f: number) => {
        draw(f);
        badge.position.set(43, -y, 0);
        badge.scale.setScalar(lerpKeys([[-4, 0], [3, 1.12], [10, 1]], f - start));
        if (!bars || !label) return;
        const state = barAt(f, i, values[i]!, stats.shortest);
        bars.rect(0, 86, y + 22, TRACK, 5);
        bars.rect(1, 86, y + 22, state.width, 5);
        if (state.lit) bars.rect(2, 82 + state.width, y + 20, 8, 9);
        else bars.hide(2);
        bars.commit();
        const alpha = clamp((f - start) / 6) * clamp((358 - f) / 4);
        label.setOpacity(alpha);
        bars.setOpacity(alpha);
      };
    }));
    clock.cue(CONFIRM);
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const on = visible && frame >= 16.999 && frame < 364.999;
        room.visible = mask.visible = gui.root.visible = on;
        const p = poseAt(f, yaw), words = copyAt(f), wipe = wipeAt(frame);
        const x = wide ? p.x : 480, y = wide ? p.y : 68;
        const left = wide ? words.left : 294, top = wide ? words.y : 386;
        uniforms.front.value = wipe.front; uniforms.leave.value = wipe.leave ? 1 : 0;
        uniforms.centerHole.value = wipe.radius; uniforms.spread.value = wipe.spread;
        uniforms.horizon.value = wide ? p.horizon : 670;
        uniforms.clockFrame.value = f; uniforms.progress.value = clamp((f - 100) / 38);
        uniforms.origin.value.set(x, y); uniforms.exhibit.value.set(x, y + p.lift);
        uniforms.frameScale.value = p.scale; uniforms.copyOrigin.value.set(left, top);
        border.object.position.set(x, -y, -360);
        border.object.rotation.z = -.005 * Math.sin(f / 19);
        border.object.scale.setScalar(p.scale);
        drawBorder(f);
        for (const animate of runes) animate(f);
        copy.position.set(left, -top, 0);
        copy.scale.setScalar(copyScale(left, words.scale, wide, stats.show));
        heading(f);
        for (const render of rows) render(f);
        blade?.(f, on && frame >= 29.999, fit, p.yaw);
        item?.update({ x: (x - 480) * fit, y: (270 - y - p.lift) * fit, tilt: p.tilt, width: Math.cos(p.yaw * Math.PI / 180), scale: on && f >= 30 ? p.scale : 0, sheen: (f - 255) / 15 });
        if (missing) {
          missing.object.position.set(x, -y - p.lift, 0);
          missing.object.visible = f >= 30;
        }
      },
      dispose() { for (const v of owned) v.dispose(); },
    };
  },
};
export default template;
