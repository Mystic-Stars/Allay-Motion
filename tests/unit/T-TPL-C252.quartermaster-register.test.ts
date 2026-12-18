// T-TPL-C252 十五席分配簿专测。完整的共享格子验收在 C251/C252 联合测试中，这里保留本卡的独立入口。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { DEF } from '../../packages/templates/quartermaster-register/src/layout';

describe('T-TPL-C252 十五席分配簿', () => {
  it('manifest、默认值和十五个格子可装载', () => {
    const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/quartermaster-register/manifest.json'), 'utf8')));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed));
    const defs = parsed.manifest.params ?? [];
    expect(parsed.manifest.id).toBe('allay.builtin.quartermaster-register');
    for (const locale of ['zh-CN', 'en'] as const) {
      const params = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, params)).toEqual(params);
    }
    expect(defs.filter((param) => /^item\d+$/.test(param.key))).toHaveLength(15);
    for (const locale of ['zh-CN', 'en'] as const) {
      const params = defaultParams(defs, { locale });
      DEF.defaults.forEach((id, i) => {
        expect(params[`item${i + 1}`]).toBe(id);
        expect(params[`tag${i + 1}`]).toBe(`${locale === 'en' ? 'Nametag' : '名牌'} ${i + 1}`);
      });
      const changed = { ...params, item15: params.item1!, tag15: '15' };
      expect(sanitizeParams(defs, changed)).toEqual(changed);
      expect([params.inDuration, params.hold, params.outDuration]).toEqual(DEF.durations);
    }
    expect(DEF.grid.cols * DEF.grid.rows).toBe(15);
  });
});
