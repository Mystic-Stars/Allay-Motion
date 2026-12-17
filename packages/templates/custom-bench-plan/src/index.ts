import type { TemplateModule } from '@allay/template-sdk';
import { containSize, loadImage } from '../../_lib/src/channel-image';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock, recipeInk, recipePiece } from '../../_lib/src/recipe-grid';
import { benchAt, benchPlan, benchSample, buttonColor, COLUMN, CUES, ingredientTrack, insertAt, letterAt, resultLight, SEG } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const clock = recipeClock(ctx, SEG);
    const gui = createGui(ctx, 1);
    const vertical = stage.height > stage.width;
    const fit = Math.min(3 * num(params.scale, 1), stage.width / (vertical ? 278 : 460), stage.height / (vertical ? 502 : 282));
    const w = vertical ? 110 : 194, h = vertical ? 204 : 104;
    const panel = gui.quads(10, null, -60);
    const { rect } = recipeInk(panel);
    // 下沿按参考片第 200 帧量：浅面与深边的交界比旧版高 4 个界面单位，上沿不动
    rect(-w - 2, -h + 3, 2 * w + 4, 2 * h + 1, '#101010');
    rect(-w + 3, -h - 2, 2 * w - 6, 2 * h + 3, '#101010');
    rect(-w + 1, -h + 2, 2 * w - 3, 2 * h - 8, '#FFFFFF');
    rect(-w + 7, -h + 8, 2 * w - 9, 2 * h - 10, '#545454');
    rect(-w + 7, -h + 8, 2 * w - 16, 2 * h - 17, '#CCCCCC');
    const headingY = -h + 11;
    // 标题牌是内凹框（参考片第 200 帧放大实量）：黑框 3、浅环 3，内框左上深边、右下白边各 3.4，里面是浅灰底
    rect(-95, headingY - 21, 190, 44, '#060606');
    rect(-92, headingY - 18, 184, 37, '#CCCCCC');
    rect(-89, headingY - 15, 178, 31, '#444444');
    rect(-85.6, headingY - 11.6, 174.6, 27.6, '#FFFFFF');
    rect(-85.6, headingY - 11.6, 171.2, 24.2, '#B7B7B7');
    const badge = await loadImage(ctx, params.badge);
    const stamp = badge ? gui.quads(1, badge.texture, 1) : null;
    if (stamp && badge) {
      const size = containSize(badge.aspect, 22, 22);
      stamp.rect(0, -71 - size.width / 2, headingY - size.height / 2, size.width, size.height);
      stamp.commit();
    }
    const title = str(params.bench, '').normalize('NFC').trim();
    const titleX = badge ? 13 : 0;
    // 逐字排：每个字单独一个文字对象，放在整行排好时它的位置上，按 letterAt 各自放大
    const letters: { object: InstanceType<typeof THREE.Group>; sx: number; sy: number }[] = [];
    // 游戏字开启粗体时字距也增加。第 200 帧标题墨迹 x=258–378，按整行的实际宽度限宽。
    const WIDE = 1.055;
    if (title) {
      const style = { size: 1.55, font: fontOf(params.benchFont), color: '#393939' };
      const whole = ctx.text.create({ text: title, ...style, align: 'center' });
      const scale = Math.min(1, (badge ? 118 : 142) / Math.max(1, whole.width * WIDE));
      whole.object.visible = false;
      const glyphs = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(title), ({ segment: ch }) => ch === ' ' ? null : ctx.text.create({ text: ch, ...style, align: 'center' }));
      // 空格的宽度取整行宽减去各字宽后平分；没有空格时按整行宽度等比摆放，保证逐字排和整行排一样宽
      const inked = glyphs.reduce((a, g) => a + (g?.width ?? 0), 0);
      const spaces = glyphs.filter((g) => !g).length;
      const space = spaces ? Math.max(0, whole.width - inked) / spaces : 0;
      const advance = glyphs.map((g) => g?.width ?? space);
      const k = spaces ? 1 : whole.width / Math.max(1, inked);
      let cursor = -whole.width / 2;
      glyphs.forEach((glyph, i) => {
        const w = advance[i]! * k;
        if (glyph) {
          const ink = new THREE.Group();
          ink.add(glyph.object);
          // 参考片移动时横笔更厚，保持原来的字距和字腔。
          if (style.font.bold) {
            const weight = glyph.object.clone();
            weight.position.y -= .48;
            ink.add(weight);
          }
          gui.put(ink, titleX + (cursor + w / 2) * scale * WIDE, headingY - 0.5, 2);
          letters.push({ object: ink, sx: scale * WIDE, sy: scale });
        }
        cursor += w;
      });
    }
    // 数量、闪光和物品与格子共用变换，缩放时保持相对位置。
    const controls = createGui(ctx, 1);
    gui.root.add(controls.root);
    const grid = controls.quads(45, null, -59);
    const { slot } = recipeInk(grid);
    const positions = Array.from({ length: 9 }, (_, i) => ({ x: (vertical ? 0 : -71) + (i % 3 - 1) * 44.5, y: (vertical ? -80 : 11) + (Math.floor(i / 3) - 1) * 44.5 }));
    for (const p of positions) slot(p.x, p.y, 44.5, 2.6, '#8B8B8B');
    const x = vertical ? 0 : 91, y = vertical ? 74 : -6;
    const arrow = controls.quads(10, null, -58);
    const output = recipeInk(arrow);
    output.slot(x, y, 71, 2.8, '#8B8B8B');
    const bar = (a: number, b: number, u: number, v: number) => {
      if (vertical) output.rect(b, 14 + a, v, u, '#8B8B8B');
      // 640 宽时第 200 帧箭杆从 x=326 开始，与最右一列白边之间留 11 px。
      else output.rect(23 + a, -8 + b, u, v, '#8B8B8B');
    };
    bar(-16, -6, 20, 12);
    for (let j = 0; j < 4; j++) bar(4 + j * 3, -14 + 3 * j, 3, 28 - j * 6);
    panel.commit();
    grid.commit();
    arrow.commit();
    const button = controls.quads(4, null, 2);
    const btn = recipeInk(button);
    btn.rect(-47, -15, 94, 30, '#070707');
    btn.rect(-44, -18, 88, 36, '#070707');
    btn.rect(-45, -13, 90, 26, '#6E6E6E');
    btn.rect(-42, -16, 84, 32, '#6E6E6E');
    button.commit();
    const buttonText = str(params.action, '').normalize('NFC').trim();
    // 字体本身已有粗体字距，纵向补足按钮笔画，横向留出内边距。
    const label = buttonText ? ctx.text.create({ text: buttonText, font: fontOf(params.actionFont), color: '#000000', align: 'center', size: 1.88 }) : null;
    const BOLD = fontOf(params.actionFont).bold ? 1.2 : 0;
    const buttonRoot = new THREE.Group();
    controls.put(buttonRoot, x, y + 63, 3);
    buttonRoot.add(button.object);
    if (label) {
      const sx = Math.min(1.08, (74 - BOLD) / Math.max(1, label.width)), sy = Math.min(1.08, sx * 1.1);
      const ink = new THREE.Group();
      for (const [dx, dy] of [[0, 0], [0, -BOLD]] as const) {
        if (!BOLD && ink.children.length) break;
        const copy = dx || dy ? label.object.clone() : label.object;
        copy.scale.set(sx, sy, 1);
        copy.position.set(dx + 1, dy + BOLD / 2 + 0.2, 0);
        ink.add(copy);
      }
      // 按钮底板在 z=2，文字要在它前面
      ink.position.z = 3;
      buttonRoot.add(ink);
    }
    const disc = new THREE.CircleGeometry(16, 32);
    const pattern = str(params.pattern, COLUMN);
    const pieces = await Promise.all(benchPlan(pattern).map(async ({ slot, start, cue, key, count }) => {
      const p = positions[slot]!;
      const track = ingredientTrack(pattern, slot);
      // 默认钻石和星形图标的透明外沿宽度不同，补足图标宽度，数量字仍按槽口定位。
      const size = track === 'top' && params[key] === 'minecraft:diamond' ? 37.5
        : track === 'middle' && params[key] === 'minecraft:nether_star' ? 42 : 35;
      const item = await recipePiece(ctx, controls, key, p.x, p.y, size, count, 38);
      const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
      const flash = new THREE.Mesh(disc, material);
      controls.put(flash, p.x, p.y, -48);
      return { start, cue, item, material, flash, track };
    }));
    const product = await recipePiece(ctx, controls, 'result', x, y, 38);
    // 成品背光先于成品出现，单独控制扩张和衰减。
    const productFlash = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
    // 参考片第 163 帧成品背光直径约 40 个界面单位，比放料的光圈大
    const productGeometry = new THREE.CircleGeometry(20, 40);
    const productDisc = new THREE.Mesh(productGeometry, productFlash);
    controls.put(productDisc, x, y, -48);
    clock.cue(CUES.enter, 'moveSound', 'moveVolume');
    for (const part of pieces) if (part.item.present) clock.cue(part.cue, 'fillSound', 'fillVolume');
    clock.cue(CUES.press, 'fillSound', 'fillVolume');
    if (product.present) clock.cue(CUES.result);
    clock.cue(CUES.exit, 'moveSound', 'moveVolume');
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = benchAt(benchSample(f, frame, params.motionBlur !== false), frame);
        const scale = p.scale * fit;
        const dy = (p.top - 180 + 111 * p.scale) * stage.height / 360;
        const travel = Math.min(1, Math.max(0, (p.top - 76) / 283));
        gui.root.visible = visible && p.visible;
        gui.root.scale.setScalar(scale);
        gui.root.position.set(p.x * fit, -dy - travel * ((h + 7) * scale - 111 * p.scale * stage.height / 360), 0);
        letters.forEach(({ object, sx, sy }, i) => {
          const g = letterAt(f, i);
          object.visible = g > 0;
          object.scale.set(sx * g, sy * g, 1);
        });
        // 竖屏上下堆叠，保留标题和首行之间的间隔。
        // 格盘在 z=-59，面板在 z=-60。只放大宽高，避免格盘在推近时被面板遮住。
        const zoom = vertical ? 1 : p.controls;
        controls.root.scale.set(zoom, zoom, 1);
        controls.root.position.y = vertical ? 0 : p.rise;
        arrow.setOpacity(p.arrow);
        const color = buttonColor(f);
        button.color(2, color);
        button.color(3, color);
        button.commit();
        buttonRoot.scale.setScalar(p.button);
        for (const { item, material, start, flash, track } of pieces) {
          const state = insertAt(f, frame, start, track);
          // 回弹时仍让数字留在内框，避免底格的两位数越过白边。
          item.pose(state.scale, state.scale, Math.min(1.1, state.scale));
          flash.visible = state.radius > 0 && state.flash > 0 && item.present;
          flash.scale.setScalar(state.radius / 16);
          material.opacity = state.flash;
        }
        product.pose(p.result);
        const light = resultLight(f);
        productDisc.visible = light.alpha > 0 && product.present;
        productDisc.scale.setScalar(light.radius / 20);
        productFlash.opacity = light.alpha;
      },
      dispose() {
        panel.dispose(); grid.dispose(); arrow.dispose(); button.dispose(); stamp?.dispose(); disc.dispose();
        for (const p of pieces) p.material.dispose();
        productFlash.dispose(); productGeometry.dispose();
      },
    };
  },
};
export default template;
