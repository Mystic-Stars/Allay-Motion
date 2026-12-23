import { describe, expect, it } from 'vitest';
import tool from './model-tool';

describe('T-MDL-80 外部建模软件的说明', () => {
  it('只指向官方 Release 里的同一个版本；文件是最后一个参数', () => {
    for (const d of Object.values(tool.downloads)) {
      expect(d.url.startsWith(`${tool.homepage}/releases/download/v${tool.version}/`)).toBe(true);
      expect(d.url).toContain(`_${tool.version}_`);
    }
    expect(tool.args('C:/a b.bbmodel', null)).toEqual(['C:/a b.bbmodel']);
    expect(tool.args('C:/a b.bbmodel', 'C:/profile')).toEqual(['--userData', 'C:/profile', 'C:/a b.bbmodel']);
  });
});
