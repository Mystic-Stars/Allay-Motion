// C173 滚动配方册 allay.builtin.rolling-recipe-index 的验收测试（docs/templates/rolling-recipe-index.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测按参考片 292 量的事件帧、两组预设和纯函数性质。
// 任务卡原写的“竖向工单卷、选第几张”与参考片不符，按计划以参考片为准，四条验收按参考片里的事件改写（见文档第 3 节）。
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import recipe from '../../packages/templates/rolling-recipe-index/src/index';
import { titleGlyph } from '../../packages/templates/rolling-recipe-index/src/title-glyph';
import { CARD_FROM, cardAt, cardBottomBiasAt, cardVisible, gridPose, gridTravel, ingredientScale, lagAt, nameTrail, PAGE, resultPose, popAt, POP_START, rarityAt, rollAt, SEG, slotAlphaAt, swapAt, SWAP, TITLE_Y, titleDropAt, titleLetterAt, titleOpacity, titleXAt } from '../../packages/templates/rolling-recipe-index/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/rolling-recipe-index/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C173-1 九格按参考片的先后弹出：起跳前不画，冲到 1.38 倍再回到原大', () => {
  // 正中和中左最先（第 17 帧），下中最晚（第 38 帧）
  expect(Math.min(...POP_START)).toBe(17);
  expect(POP_START[4]).toBe(17);
  expect(POP_START[7]).toBe(38);
  for (const start of POP_START) {
    expect(popAt(start - 1, start - 1, start)).toBe(0);
    expect(popAt(start, start, start)).toBeGreaterThan(0);
    expect(popAt(start + 12, start + 12, start)).toBeCloseTo(1.38, 2);
    expect(popAt(start + 20, start + 20, start)).toBe(1);
    expect(popAt(start + 200, start + 200, start)).toBe(1);
  }
  // 格子底色在卡片刚展开时还看不到
  expect(slotAlphaAt(10)).toBe(0);
  expect(slotAlphaAt(26)).toBe(1);
});

it('T-TPL-C173-2 换物之后正中是成品；翻页停住时第二页正好居中', () => {
  expect(swapAt(SWAP - 1, SWAP - 1).swapped).toBe(false);
  expect(swapAt(SWAP, SWAP).swapped).toBe(true);
  // 两道弧先后扫过，白弧尾部在翻页期间仍可见
  expect(swapAt(158, 158).dark).toBe(1);
  expect(swapAt(170, 170).white).toBe(1);
  expect(swapAt(190, 190).white).toBe(1);
  expect(swapAt(216, 216).white).toBe(0);
  expect(swapAt(126, 126).lead).toBeGreaterThan(0);
  expect(swapAt(126, 126).head).toBe(0);
  expect(swapAt(148, 148).head).toBeLessThan(swapAt(148, 148).lead);
  expect(swapAt(204, 204).tail).toBeLessThan(swapAt(204, 204).head);
  expect(swapAt(216, 216).tail).toBe(swapAt(216, 216).head);
  expect(rollAt(190)).toBe(0);
  expect(rollAt(240)).toBe(PAGE);
  expect(rollAt(400)).toBe(PAGE);
  for (let f = 190; f < 240; f++) expect(rollAt(f + 1)).toBeGreaterThanOrEqual(rollAt(f));
});

it('T-TPL-C173-3 两组预设：标准演示和史诗成品，第二组实际改了稀有度和配色', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, epic] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(standard!.title).toBe(locale === 'en' ? 'Lazer Eyes' : '激光眼');
    expect(standard!.name).toBe(locale === 'en' ? 'skyprism' : '天光棱镜');
    expect(standard!.part).toBe('minecraft:ender_eye');
    expect(standard!.core).toBe('minecraft:iron_sword');
    expect(standard!.result).toBe('minecraft:diamond_sword');
    expect(standard!.rarity).toBe(locale === 'en' ? 'LEGENDARY' : '传说');
    expect(epic!.rarity).toBe(locale === 'en' ? 'EPIC' : '史诗');
    expect(epic!.discColor).toBe('#4B1A8C');
    expect(epic!.result).toBe(standard!.result);
    for (const p of [standard!, epic!]) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
});

it('T-TPL-C173-5 收起先从中心下凹，原片 720 高下的肩部和中心同时对齐', () => {
  expect(cardAt(315).bite).toBe(0);
  for (const [f, shoulder, middle] of [[317, 176, 181], [320, 177, 191], [324, 178, 208], [328, 180, 227], [340, 266, 317], [348, 374, 423], [352, 434, 480]] as const) {
    const { top, bite } = cardAt(f);
    expect(Math.abs(360 + 2 * top - shoulder)).toBeLessThan(2);
    expect(Math.abs(360 + 2 * (top + bite) - middle)).toBeLessThan(2);
  }
});

it('T-TPL-C173-9 渲染下沿的光学补偿只作用于卡片边缘，并在收起时归零', () => {
  expect(cardBottomBiasAt(5)).toBe(0);
  expect(cardBottomBiasAt(100)).toBe(1);
  expect(cardBottomBiasAt(328)).toBe(1);
  expect(cardBottomBiasAt(344)).toBe(.75);
  expect(cardBottomBiasAt(348)).toBe(.5);
  expect(cardBottomBiasAt(352)).toBe(0);
  for (let f = 5; f <= 352; f++) {
    expect(cardBottomBiasAt(f)).toBeGreaterThanOrEqual(0);
    expect(cardBottomBiasAt(f)).toBeLessThanOrEqual(1);
  }
});

it('T-TPL-C173-10 第二页稀有度逐字下垂后回到基线，只有名称末尾向上反冲', () => {
  // 720p 黄色笔画上下沿的中点，首字和末字分开量。较暗的 Y 也计入。
  const center = (f: number, i: number) => 471 + 2 * (rollAt(f) - PAGE + rarityAt(f, i, 9).dy);
  for (const [f, first, last] of [[216, 359.5, 398.5], [220, 425.5, 451], [224, 454, 470.5], [230, 469, 478], [234, 472.5, 478.5], [250, 471.5, 472.5]] as const) {
    expect(center(f, 0)).toBeCloseTo(first);
    expect(center(f, 8)).toBeCloseTo(last);
  }
  expect(lagAt(224, 7, 8)).toBeLessThan(0);
  expect(rarityAt(212, 8, 9).opacity).toBeLessThan(rarityAt(212, 0, 9).opacity);
  expect(rarityAt(212, 0, 9).scale).toBeGreaterThan(1);
  expect(titleDropAt(125)).toBe(0);
  for (const n of [1, 2, 4, 9, 24]) {
    const snapshot = (f: number) => Array.from({ length: n }, (_, i) => rarityAt(f, i, n));
    const frames = [202, 209, 212.25, 220, 231.75, 259, 352];
    expect(frames.map(snapshot)).toEqual([...frames].reverse().map(snapshot).reverse());
    for (let f = 206; f < 260; f += .5) {
      const row = snapshot(f);
      expect(row.every(p => p.dy >= row[0]!.dy && p.opacity >= 0 && p.opacity <= 1)).toBe(true);
    }
    for (const p of snapshot(259)) expect(p).toEqual({ dy: 0, opacity: 1, scale: 1 });
  }
});

it('T-TPL-C173-4 事件前、当、后一帧可复现，乱序回取结果一样；标题起升前藏在卡片下沿之下', () => {
  const events = [CARD_FROM, ...POP_START, 55, SWAP, 212, SEG.outStart, SEG.outEnd - 1];
  const snap = (f: number) => JSON.stringify([cardAt(f), rollAt(f), swapAt(f, f), POP_START.map((s) => popAt(f, f, s)), titleLetterAt(f, 3)]);
  const frames = events.flatMap((e) => [e - 1, e, e + 1]);
  const forward = frames.map(snap);
  // 倒着取一遍（先取后面的事件），每一帧都和正着取的相同
  const backward = [...frames].reverse().map(snap).reverse();
  expect(backward).toEqual(forward);
  expect(snap(SWAP - 1)).not.toBe(snap(SWAP));
  // 卡片停留时 222 × 217；收起时上沿往下吃
  expect(cardAt(100).w).toBe(222);
  expect(cardAt(100).bottom - cardAt(100).top).toBe(217);
  expect(cardAt(354).top).toBeGreaterThan(cardAt(328).top + 100);
  // 第一页标题：起升前字的中心比卡片下沿还低 10 以上（字高约 22），被卡片裁掉
  expect(TITLE_Y + titleLetterAt(54, 0) - 11).toBeGreaterThan(cardAt(54).bottom);
  expect(titleLetterAt(62, 0)).toBe(2);
  expect(titleLetterAt(64, 0)).toBe(0);
});

it('T-TPL-C173-7 首页逐字上升时淡入，停稳后保持全亮，倒放按相同轨迹恢复', () => {
  const first = (f: number) => titleOpacity(titleLetterAt(f, 0, 9));
  for (const [f, blue] of [[56, 164], [58, 204], [60, 224], [62, 241]] as const) {
    const linear = (v: number) => ((v / 255 + .055) / 1.055) ** 2.4;
    const b = linear(244) * first(f) + linear(40) * (1 - first(f));
    expect(Math.abs(255 * (1.055 * b ** (1 / 2.4) - .055) - blue)).toBeLessThan(5);
  }
  for (const i of [0, 4, 8]) {
    const alpha = (f: number) => titleOpacity(titleLetterAt(f, i));
    expect(alpha(125)).toBe(1);
    expect(alpha(55)).toBe(0);
    for (let f = 55; f < 111; f += .25) expect(alpha(f + .25)).toBeGreaterThanOrEqual(alpha(f));
    expect(alpha(111)).toBe(1);
  }
});

it('T-TPL-C173-8 标题沿上边和左边分别计算斜面，右侧空格保留描边位置', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const url = new URL('./three.module.js', pathToFileURL(resolve('three')));
  const THREE = (await import(url.href)) as SetupContext['THREE'];
  const pixels = Uint8Array.from([1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1]);
  const ctx = { THREE, text: { rasterize: () => ({ width: 5, height: 4, data: pixels }) } } as unknown as SetupContext;
  const glyph = titleGlyph(ctx, 'L', { family: 'embedded:default' }, 3, '#E900F4');
  const uniforms = glyph.object.material.uniforms;
  const tex: unknown = uniforms.ink!.value;
  if (!(tex instanceof THREE.DataTexture)) throw new Error('标题缺少距离贴图');
  const { data, width, height } = tex.image;
  if (!(data instanceof Uint8Array)) throw new Error('标题缺少像素');
  const sample = (x: number, y: number) => {
    const i = ((height - 4 - y) * width + x + 3) * 4;
    return Array.from(data.subarray(i, i + 4));
  };
  expect([width, height, glyph.width]).toEqual([11, 11, 7.5]);
  expect(sample(0, 0)).toEqual([0, 0, 0, 255]);
  expect(sample(1, 2)).toEqual([1, 2, 0, 255]);
  expect(sample(4, 3)).toEqual([3, 0, 0, 255]);
  expect(sample(4, 4)).toEqual([3, 1, 0, 255]);
  expect(sample(3, 2)).toEqual([0, 1, 1, 0]);
  const light: unknown = uniforms.bevelLight!.value;
  if (!(light instanceof THREE.DataTexture)) throw new Error('标题缺少高光贴图');
  const map = light.image;
  expect([map.width, map.height]).toEqual([22, 22]);
  const lightData = map.data;
  if (!(lightData instanceof Uint8Array)) throw new Error('高光贴图缺少像素');
  const gloss = (x: number, y: number, channel: number) => lightData[((map.height - 7 - y) * map.width + 6 + x) * 4 + channel]!;
  expect(gloss(0, 3, 0)).toBeGreaterThan(gloss(3, 3, 0));
  expect(gloss(2, 0, 1)).toBeGreaterThan(gloss(2, 3, 1));
  expect(gloss(2, 3, 1)).toBeGreaterThan(gloss(2, 8, 1));
  expect(light.minFilter).toBe(THREE.LinearFilter);
  glyph.setOpacity(.39);
  expect(uniforms.uOpacity!.value).toBe(.39);
  glyph.dispose();
});

it('T-TPL-C173-6 标题首字向左滑开，后半行依次升起，短句和长句都能停稳', () => {
  // 720p 下首字停稳时的左沿约 447，顶边约 506。实拍字心相对画面中心为 -90 个参考单位。
  for (const [f, left, top] of [[58, 532, 530], [62, 508, 510], [66, 486, 506], [70, 472, 506], [80, 453, 506], [100, 447, 506]] as const) {
    expect(444 + 2 * (titleXAt(f, -90) + 90)).toBeCloseTo(left);
    expect(506 + 2 * titleLetterAt(f, 0, 9)).toBeCloseTo(top);
  }
  expect([5, 6, 7, 8].map(i => titleLetterAt(80, i, 9))).toEqual([2, 5, 12, 21]);
  for (const count of [1, 2, 3, 9, 17, 40]) {
    for (let i = 0; i < count; i++) {
      expect(titleLetterAt(54, i, count)).toBeGreaterThan(30);
      expect(titleLetterAt(111, i, count)).toBe(0);
      for (let f = 55; f <= 111; f++) {
        expect(titleLetterAt(f, i, count)).toBeLessThanOrEqual(titleLetterAt(f - 1, i, count));
      }
    }
    if (count > 1) {
      expect(titleLetterAt(100, count - 1, count)).toBe(2);
      expect(titleLetterAt(110, count - 1, count)).toBe(.5);
    }
  }
});

it('T-TPL-C173-11 第 354 帧仍可见两肩，紧接着只有一个透明尾帧', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const d = refDurations(SEG);
  expect(p).toMatchObject(d);
  const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
  expect(Math.round(win.duration * 60) + 1).toBe(356);
  for (let i = 0; i <= 355; i++) {
    const frame = refFrameAt(i / 60, win, SEG);
    expect(frame).toBeCloseTo(i, 8);
    expect(cardVisible(frame, frame, i > 0 && i < 355)).toBe(i >= 5 && i <= 354);
  }
  const end = cardAt(354);
  expect(end.top + end.bite).toBeGreaterThan(end.bottom);
  expect(end.bottom - end.top).toBe(17);
  expect(cardVisible(354.23, 354, true)).toBe(true);
  expect(cardVisible(354.77, 355, true)).toBe(false);
});

it('T-TPL-C173-12 九格不同拍起跳，末影之眼回落后再弹起，翻页加速时与圆盘分离', () => {
  expect(POP_START).toEqual([29, 23, 19, 17, 17, 29, 34, 38, 34]);
  for (const [i, start] of POP_START.entries()) {
    expect(ingredientScale(start - 1, start - 1, i)).toBe(0);
    expect(ingredientScale(start, start, i)).toBeGreaterThan(0);
    expect(ingredientScale(125, 125, i)).toBeCloseTo(1.082, 5);
  }
  for (const [f, i] of [[29, 3], [31, 2], [37, 1], [47, 6], [51, 7]] as const) {
    expect(ingredientScale(f, f, i)).toBeCloseTo(1.38, 4);
  }
  expect(ingredientScale(39, 39, 3)).toBeCloseTo(.977);
  expect(ingredientScale(49, 49, 3)).toBeCloseTo(1.123);
  expect(gridPose(24).slotHeight).toBeLessThan(gridPose(24).slotWidth);
  expect(gridPose(125)).toMatchObject({ slotHeight: 1, slotWidth: 1, scale: 1, dy: 0 });
  expect(gridTravel(186)).toBeGreaterThan(0);
  expect(gridTravel(216) - rollAt(216)).toBeCloseTo(14.2);
  expect(nameTrail(228, 7, 8)).toBeLessThan(-14);
  expect(nameTrail(228, 0, 8)).toBe(0);
  expect(resultPose(216).disc).toBeCloseTo(1.14);
  expect(resultPose(240).item).toBeLessThan(resultPose(290).item);
  expect(resultPose(290).disc).toBe(1);
});

it('T-TPL-C173-13 铁剑始终随首页滚出，第二页先见红盘再见成品，回跳恢复遮挡', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href)) as SetupContext['THREE'];
  const layers: { scene: InstanceType<typeof THREE.Scene>; object: InstanceType<typeof THREE.Group> }[] = [];
  const scene = new THREE.Scene();
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const instance = await recipe.setup({
    THREE, scene, params: { ...params, name: '', title: '', rarity: '' },
    stage: { width: 640, height: 360, pixelScale: 1, fps: 60, aspect: 16 / 9 },
    audio: { cue() {} },
    resources: { item: (id: string) => ({ single() { const item = new THREE.Group(); item.name = id; return item; } }) },
    compositions: { create() {
      const layer = { scene: new THREE.Scene(), object: new THREE.Group(), setEffects() {}, dispose() {} };
      layers.push(layer);
      return layer;
    } },
  } as unknown as SetupContext);
  const [grid, result] = layers;
  const core = grid!.scene.getObjectByName('minecraft:iron_sword')!;
  const disc = result!.object.parent!.children[0]!;
  expect(grid!.scene.getObjectByName('minecraft:diamond_sword')).toBeUndefined();
  expect(result!.scene.getObjectByName('minecraft:diamond_sword')).toBeDefined();
  for (const f of [173, 174, 190, 209, 210, 211, 212, 214, 250, 174, 211]) {
    instance.update(f / 60);
    expect(core.parent!.visible).toBe(true);
    expect(disc.visible).toBe(f >= 210);
    expect(result!.object.visible).toBe(f >= 212);
    if (f === 212) {
      const bottom = 180 - disc.parent!.position.y - disc.position.y + 40 * disc.scale.y;
      expect(Math.abs(bottom - 96)).toBeLessThan(1);
    }
  }
  instance.update(354 / 60);
  expect(scene.children[0]!.visible).toBe(true);
  instance.update(355 / 60);
  expect(scene.children[0]!.visible).toBe(false);
  instance.dispose?.();
});
