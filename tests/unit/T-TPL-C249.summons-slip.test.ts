import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { answerAt, SEG, slipAt } from '../../packages/templates/summons-slip/src/layout';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/summons-slip/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;

it('T-TPL-C249-1 原片没有选中答复，等待状态一直保留两个按钮', () => {
  for (const f of [1, 155, 194, 209]) expect(answerAt(f, 'pending')).toBe('pending');
  expect(answerAt(170, 'other')).toBe('pending');
});
it('T-TPL-C249-2 接受和拒绝在同一帧切换为各自图形', () => {
  for (const reply of ['accept', 'decline']) expect([154, 155, 156, 154].map((f) => answerAt(f, reply))).toEqual(['pending', reply, reply, 'pending']);
});
it('T-TPL-C249-3 两种语言的四组预设和空头像均可重读', () => {
  for (const locale of ['en', 'zh-CN']) {
    const presets = manifest.presets!.map((p) => applyPreset(params, p, { locale }));
    expect(presets.map((p) => p.reply)).toEqual(['pending', 'pending', 'accept', 'decline']);
    for (const preset of presets) {
      expect(sanitizeParams(params, preset, { locale })).toEqual(preset);
      expect(preset).toMatchObject({ motionBlur: true, portrait: '' });
    }
  }
});
it('T-TPL-C249-4 进出边缘、正文揭示和变速后跳时', () => {
  expect([8, 20, 30, 182, 194, 196, 202, 204].map((f) => slipAt(f).bottom)).toEqual([61, 83, 87, 87, 53, 32, 4, -3]);
  expect([16, 31, 36].map((f) => slipAt(f).reveal)).toEqual([0, 0.75, 1]);
  const win = overlayWindows(30, 0.3, 2, 0.7);
  for (const f of [16, 17, 18, 30, 31, 32, 203, 204, 205, 17]) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
});

it('T-TPL-C249-5 黄字两段停笔及第 203 帧上缘残留，倒拖复原', async () => {
  const { faceAt, messageAt } = await import('../../packages/templates/summons-slip/src/layout');
  expect([16, 17, 18, 32, 33, 34, 37, 17].map(messageAt)).toEqual([0, 0, .045, .75, .75, .84, 1, 0]);
  expect(faceAt(187).bottom).toBeCloseTo(87.16666667);
  expect(faceAt(195).bottom).toBeCloseTo(41.5);
  expect(faceAt(203).bottom).toBeCloseTo(1.65);
  expect(faceAt(204).bottom).toBeLessThan(0);
  for (let f = 1; f <= 209; f++) expect(messageAt(f)).toBeGreaterThanOrEqual(messageAt(f - 1));
});
