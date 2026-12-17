import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { handoffAt, SEG, selectedAt } from '../../packages/templates/profile-handoff/src/layout';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/profile-handoff/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;

it('T-TPL-C235-1 第 38 帧换选，活动框单独从上行移到下行', () => {
  expect([37, 38, 39, 37].map(selectedAt)).toEqual([0, 1, 1, 0]);
  expect([38, 39, 42, 47, 56, 68].map((f) => handoffAt(f).highlight)).toEqual([0, 15, 31, 45, 57, 63]);
});
it('T-TPL-C235-2 同名和空头像仍按行号选中，不读取真实账号', () => {
  expect(sanitizeParams(params, { old: 'A', new: 'A' })).toMatchObject({ old: 'A', new: 'A', oldPortrait: '', newPortrait: '' });
  expect(handoffAt(90).highlight - handoffAt(30).highlight).toBe(63);
});
it('T-TPL-C235-3 交接与静音预设支持两种语言', () => {
  for (const locale of ['en', 'zh-CN']) {
    const presets = manifest.presets!.map((p) => applyPreset(params, p, { locale }));
    for (const preset of presets) expect(sanitizeParams(params, preset, { locale })).toEqual(preset);
    expect(presets[1]).toMatchObject(locale === 'en' ? { old: 'Night shift', new: 'Day shift' } : { old: '夜班', new: '日班' });
    expect(presets[2]).toMatchObject({ showCursor: false, sound: null, moveSound: null });
  }
});
it('T-TPL-C235-4 光标按压、下落与变速倒拖不依赖调用顺序', () => {
  const win = overlayWindows(30, 0.4, 1.9, 0.8);
  for (const f of [37, 38, 39, 67, 68, 69, 38]) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(handoffAt(38).pointer.scale).toBeLessThan(handoffAt(35).pointer.scale);
  expect(handoffAt(66).pointer.y).toBeGreaterThan(handoffAt(60).pointer.y);
  expect(handoffAt(68).pointer.alpha).toBe(0);
  expect(handoffAt(80).scale).toBe(1);
});
