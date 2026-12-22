// 动画文档交给外部客户端之前，把只在这台电脑上有意义的编号换成占位；写回时再换回来，用户原来的值不丢。
// 按字符串的样子认，不按图层类型认：新的图层类型里出现同样的引用也会处理。
import { FILE_REF_RE, USER_FONT_RE } from '@allay/template-sdk';

/** 本机图片、模板包图片、导入的字体和音效、皮肤库和视频库的编号（内容的 SHA-256） */
const KINDS: readonly [kind: string, match: (v: string) => boolean][] = [
  ['image', (v) => FILE_REF_RE.test(v) || v.startsWith('asset:')],
  ['font', (v) => USER_FONT_RE.test(v)],
  ['sound', (v) => v.startsWith('allay_user:')],
  ['media', (v) => /^[0-9a-f]{64}$/.test(v)],
];
const PLACEHOLDER = /^local:[a-z]+-[1-9][0-9]*$/;

export interface RefIssue {
  path: string;
  message: string;
}

function walk(value: unknown, path: string, fn: (v: string, path: string) => string): unknown {
  if (typeof value === 'string') return fn(value, path);
  if (Array.isArray(value)) return value.map((v, i) => walk(v, path ? `${path}.${i}` : String(i), fn));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, path ? `${path}.${k}` : k, fn)]));
}

/** 一条动画的占位表。同一个值总是同一个占位 */
export class LocalRefs {
  private readonly names = new Map<string, string>();
  private readonly values = new Map<string, string>();
  private readonly counts = new Map<string, number>();

  hide<T>(value: T): T {
    return walk(value, '', (v) => {
      const kind = KINDS.find(([, match]) => match(v))?.[0];
      if (!kind) return v;
      const known = this.names.get(v);
      if (known) return known;
      const n = (this.counts.get(kind) ?? 0) + 1;
      this.counts.set(kind, n);
      const name = `local:${kind}-${n}`;
      this.names.set(v, name);
      this.values.set(name, v);
      return name;
    }) as T;
  }

  /** 占位换回原值。客户端自己写的本机引用、没见过的占位都列为问题，调用方据此拒绝写入 */
  restore<T>(value: T, base = ''): { value: T; issues: RefIssue[] } {
    const issues: RefIssue[] = [];
    const out = walk(value, base, (v, path) => {
      if (PLACEHOLDER.test(v)) {
        const original = this.values.get(v);
        if (original === undefined) issues.push({ path, message: `unknown placeholder "${v}"` });
        return original ?? v;
      }
      if (KINDS.some(([, match]) => match(v))) issues.push({ path, message: 'local files, imported fonts, sounds and skins can only be chosen by the user in the app' });
      return v;
    }) as T;
    return { value: out, issues };
  }
}
