import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { ARRIVALS, BLOCK_SIZE, blockAt, cellCenter, GRID, HEADING, paperAt, paperLight } from '../../packages/templates/cache-recipe/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/cache-recipe/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C328-1 成品最后出现，快门不会提前一帧露出', () => {
  expect(ARRIVALS).toEqual([4, 8, 13, 15, 17, 19, 22, 25, 28]);
  expect(blockAt(27.49, 27, 28)).toBe(0);
  expect(blockAt(27.8, 28, 28)).toBeCloseTo(0.29);
  expect(blockAt(28, 28, 25)).toBeGreaterThan(0.8);
});

it('T-TPL-C328-2 原片先露出纸和空格，方块与纸面分别放大', () => {
  expect(paperAt(2, 2).visible).toBe(false);
  expect(paperAt(3, 3).visible).toBe(true);
  expect(paperAt(3, 3).scale * 190).toBeCloseTo(63);
  expect(blockAt(3, 3, 4)).toBe(0);
  expect(paperAt(13, 13).scale).toBeGreaterThan(1);
  expect(paperAt(110, 110).scale).toBeLessThan(1);
});

it('T-TPL-C328-3 标准和冷色纸边预设仅颜色不同，保留快门开关', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [warm, slate] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(warm).toMatchObject({ box: '#856C52', motionBlur: true });
    expect(slate).toEqual({ ...warm, box: '#526D80' });
    expect(sanitizeParams(manifest.params!, { ...slate, motionBlur: false }, { locale })).toEqual({ ...slate, motionBlur: false });
  }
});

it('T-TPL-C328-4 九次弹入的前后帧、退出与重入', () => {
  const p = paperAt(70, 70);
  for (const start of ARRIVALS) {
    expect(blockAt(start - 1, start - 1, start)).toBe(0);
    expect(blockAt(start, start, start)).toBeCloseTo(0.29);
    expect(blockAt(start + 1, start + 1, start)).toBeCloseTo(0.55);
  }
  expect(paperAt(186, 186).scale * 190).toBeCloseTo(65);
  expect(paperAt(187, 187).visible).toBe(false);
  expect(paperAt(70, 70)).toEqual(p);
});

it('T-TPL-C328-5 停留时标题比格线靠左，九个物品分别落在槽心', () => {
  const pose = paperAt(90, 90);
  const x = (v: number) => 320 + pose.x + v * pose.scale;
  expect(Math.abs(x(HEADING.x) - 242)).toBeLessThan(1);
  expect(Math.abs(x(GRID.left) - 259)).toBeLessThan(1);
  expect(Math.abs(x(GRID.left + GRID.pitch * 3) - 382)).toBeLessThan(1);
  for (let i = 0; i < 9; i++) {
    const p = cellCenter(i);
    expect(Math.abs(x(p.x) - (279 + 41 * (i % 3)))).toBeLessThan(1);
    expect(Math.abs(180 + pose.y + p.y * pose.scale - (143 + 41 * Math.floor(i / 3)))).toBeLessThan(1);
  }
});

it('T-TPL-C328-6 停留段方块放大后仍在格内，纸面反光提亮侧面而不漂白顶面', () => {
  for (const f of [40, 90, 155]) {
    const { scale } = paperAt(f, f);
    expect(BLOCK_SIZE * scale).toBeGreaterThan(35);
    expect((GRID.pitch - BLOCK_SIZE) * scale).toBeGreaterThan(4);
  }
  expect(paperLight(.21)).toBeCloseTo(.405, 2);
  expect(paperLight(.38)).toBeCloseTo(.571, 2);
  expect(paperLight(0)).toBe(0);
  expect(paperLight(1)).toBe(1);
});
