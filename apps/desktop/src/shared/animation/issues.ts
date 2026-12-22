// zod 的校验问题 → 能定位到字段的清单。联合类型（属性轨、颜色或参数绑定……）默认只报一句 Invalid input，
// 这里选“走得最深”的那个分支展开，让关键帧里的错误指到具体的字段。
import type { z } from 'zod';

export interface FieldIssue {
  path: string;
  message: string;
}

const depth = (issues: readonly z.core.$ZodIssue[]) => Math.max(0, ...issues.map((i) => i.path.length));

function expand(issue: z.core.$ZodIssue, base: readonly PropertyKey[]): FieldIssue[] {
  const path = [...base, ...issue.path];
  if (issue.code === 'invalid_union' && issue.errors.length > 0) {
    const best = issue.errors.reduce((a, b) => (depth(b) > depth(a) || (depth(b) === depth(a) && b.length < a.length) ? b : a));
    if (depth(best) > 0) return best.flatMap((i) => expand(i, path));
    // 所有分支都在这一层就不对：把各分支要的东西都说出来
    const messages = [...new Set(issue.errors.flatMap((e) => e.map((i) => i.message)))];
    return [{ path: path.join('.'), message: messages.slice(0, 4).join(' / ') || issue.message }];
  }
  return [{ path: path.join('.'), message: issue.message }];
}

export function fieldIssues(error: z.ZodError, base: readonly PropertyKey[] = []): FieldIssue[] {
  return error.issues
    .flatMap((i) => expand(i, base))
    .slice(0, 20)
    .map((i) => ({ path: i.path.slice(0, 300), message: i.message.slice(0, 500) }));
}
