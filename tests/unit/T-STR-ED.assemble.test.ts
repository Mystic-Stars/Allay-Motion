// 拼装原版结构的对话框（K4，docs/structures.md 第 14 节）：种子和深度的输入规则和主进程一致。
import { describe, expect, it } from 'vitest';
import { parseDepth, parseSeed } from '../../apps/desktop/src/renderer/features/structure-editor/AssembleDialog';

describe('拼装：输入', () => {
  it('种子：去掉首尾空白后 1–64 个字，不能有控制字符', () => {
    expect(parseSeed('  12345 ')).toBe('12345');
    expect(parseSeed('悦灵')).toBe('悦灵');
    expect(parseSeed('   ')).toBeNull();
    expect(parseSeed('a'.repeat(65))).toBeNull();
    expect(parseSeed('a\tb')).toBeNull();
  });
  it('深度：空着用结构自己的（null）；0–32 的整数；别的不合法（undefined）', () => {
    expect(parseDepth('')).toBeNull();
    expect(parseDepth(' 7 ')).toBe(7);
    expect(parseDepth('0')).toBe(0);
    expect(parseDepth('32')).toBe(32);
    expect(parseDepth('33')).toBeUndefined();
    expect(parseDepth('-1')).toBeUndefined();
    expect(parseDepth('1.5')).toBeUndefined();
  });
});
