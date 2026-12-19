import { describe, expect, it, vi } from 'vitest';
import { OTHER_SCREEN, screenOptions, screenPaths, screenTree, searchOptions, shaderLabels } from '../../apps/desktop/src/renderer/features/shaders/optionLabels';
import { throttleLatest } from '../../apps/desktop/src/renderer/features/shaders/throttle';

const defs = ['GAIN', 'DETAIL', 'LEVEL', 'TINT'].map((name) => ({ name, values: ['0', '1'], defaultValue: '0' }));

describe('T-ENG-SHADER-UI 光影选项', () => {
  it('按 screen 顺序和层级分组，* 只收其余选项，预设和占位不重复显示', () => {
    const tree = screenTree(defs, { '': ['<profile>', 'TINT', '[LIGHT]', '<empty>', '*'], LIGHT: ['[FINE]', 'GAIN'], FINE: ['LEVEL'] });
    expect(screenOptions(tree!).map((d) => d.name)).toEqual(['TINT', 'LEVEL', 'GAIN', 'DETAIL']);
    expect(Object.fromEntries(screenPaths(tree))).toEqual({ TINT: [], LEVEL: ['LIGHT', 'FINE'], GAIN: ['LIGHT'], DETAIL: [] });
    expect(screenTree(defs, {})).toBeNull();
    expect(screenPaths(screenTree(defs, { LIGHT: ['GAIN'] })).get('GAIN')).toEqual(['LIGHT']);
  });

  it('循环、重复和缺失引用不阻断其他选项，没列出的选项仍能调整', () => {
    const tree = screenTree(defs, { '': ['[A]', '[A]', '[missing]'], A: ['[B]', '[B]', 'GAIN', 'GAIN'], B: ['[A]', 'LEVEL'] });
    expect(tree).toHaveLength(2);
    expect(tree?.[0]).toMatchObject({ name: 'A', items: [{ name: 'B', items: [{ def: { name: 'LEVEL' } }] }, { def: { name: 'GAIN' } }] });
    expect(screenPaths(tree).get('TINT')).toEqual([OTHER_SCREEN]);
    expect(screenOptions(tree!)).toHaveLength(defs.length);
  });

  it('逐条回退到英文、原名或源码说明，原名和本地化文字均可搜索', () => {
    const lang = {
      zh_cn: { 'screen.A': '§6光照§r', 'option.GAIN': '曝光', 'profile.VIVID': '鲜明', 'value.GAIN.1': '强' },
      en_us: { 'option.GAIN': 'Exposure', 'option.GAIN.comment': 'Ambient response', 'suffix.TINT': '%', 'prefix.TINT': '+' },
    };
    const labels = shaderLabels(lang, 'zh-CN');
    expect(labels.screen('A')).toBe('光照');
    expect(labels.profile('VIVID')).toBe('鲜明');
    expect(labels.value(defs[0]!, '1')).toBe('强');
    expect(labels.value(defs[3]!, '1')).toBe('+1%');
    expect(labels.option('DETAIL')).toBe('DETAIL');
    expect(labels.optionComment({ ...defs[1]!, description: 'raw' })).toBe('raw');
    expect(searchOptions(defs, '曝光 gain RESPONSE', labels)).toEqual([defs[0]]);
    expect(shaderLabels(lang, 'en').option('GAIN')).toBe('Exposure');
  });

  it('拖动首值立即写、中间值合并，松手时写入末值且不再重复', () => {
    vi.useFakeTimers();
    try {
      const values: number[] = [];
      const update = throttleLatest<number>((v) => values.push(v), 120);
      update(1);
      update(2);
      update(3);
      expect(values).toEqual([1]);
      vi.advanceTimersByTime(120);
      expect(values).toEqual([1, 3]);
      update(4);
      update(5);
      update.flush();
      vi.advanceTimersByTime(500);
      expect(values).toEqual([1, 3, 5]);
      update(6);
      update(7);
      update.cancel();
      vi.advanceTimersByTime(500);
      expect(values).toEqual([1, 3, 5, 6]);
    } finally {
      vi.useRealTimers();
    }
  });
});
