// 天气（docs/animation-editor.md 13.5，T-ANIM-WEATHER）：一键加的图层、字段放错地方时拒绝。
import { describe, expect, test } from 'vitest';
import { FX_DEFAULTS, MAX_FX_PARTICLES } from '../../apps/desktop/src/shared/animation/fx';
import { newAnimationDoc, parseAnimation, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { addWeather } from '../../apps/desktop/src/shared/animation/weather';

const NAMES = { rain: '雨', snow: '雪', lightning: '闪电' };
const doc = (layers: object[]): AnimationDoc => {
  const r = parseAnimation(JSON.stringify({ ...newAnimationDoc('t'), layers }));
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.doc;
};
const refused = (layer: object) => !parseAnimation(JSON.stringify({ ...newAnimationDoc('t'), layers: [{ id: 'a', name: 'a', type: 'fx', props: {}, ...layer }] })).ok;
const scene = { id: 's', name: 's', type: 'group', composite: true, scene3d: true, props: {} };
const land = { id: 'land', name: 'land', type: 'structure', structure: 'minecraft:igloo/top', size: 200, parent: 's', props: { y: -700 } };

describe('T-ANIM-WEATHER', () => {
  test('一键的雷暴是一层大雨加一层远处的闪电，大小和地面照场景里的结构', () => {
    const r = addWeather(doc([scene, land]), 'thunder', 's', NAMES)!;
    const [rain, bolt] = r.doc.layers.slice(2);
    expect(rain).toMatchObject({ id: r.id, type: 'fx', kind: 'rain', parent: 's', size: 200, props: { y: -700 } });
    expect(rain!.type === 'fx' && rain!.count).toBeGreaterThan(FX_DEFAULTS.rain.count);
    expect(bolt).toMatchObject({ kind: 'lightning', parent: 's', size: 200, every: 3 });
    expect(parseAnimation(JSON.stringify(r.doc)).ok).toBe(true);
  });
  test('平面上也能下雪；原来的文档不动', () => {
    const before = doc([]);
    const r = addWeather(before, 'snow', null, NAMES)!;
    expect(before.layers).toHaveLength(0);
    expect(r.doc.layers).toHaveLength(1);
    expect(r.doc.layers[0]).toMatchObject({ kind: 'snow', name: '雪' });
    expect(r.doc.layers[0]!.parent).toBeUndefined();
  });
  test('只有雨和雪能有大小、天阴和很多颗；只有闪电能闪', () => {
    expect(refused({ kind: 'rain', count: 8000, splash: 100, overcast: 1, ground: true, props: { amount: 0.5 } })).toBe(false);
    expect(refused({ kind: 'lightning', flash: 2, every: 4 })).toBe(false);
    expect(refused({ kind: 'smoke', count: MAX_FX_PARTICLES + 1 })).toBe(true);
    expect(refused({ kind: 'smoke', props: { amount: 1 } })).toBe(true);
    expect(refused({ kind: 'lightning', overcast: 1 })).toBe(true);
    expect(refused({ kind: 'rain', flash: 1 })).toBe(true);
    expect(refused({ kind: 'snow', flash: 1 })).toBe(true);
  });
});
