// 按宿主给的名字表补全和悬停（动画脚本用）：全局名字、点号后面的成员、特定函数的字符串参数。
import { syntaxTree } from '@codemirror/language';
import type { CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import type { EditorState } from '@codemirror/state';
import type { EditorView, Tooltip } from '@codemirror/view';
import type { CodeViewName, CodeViewNames } from '@allay/host-api';

const KEYWORDS = ['const', 'let', 'for', 'of', 'if', 'else', 'return', 'function', 'true', 'false'];

/** 成员链指的是哪个名字：从全局的一路找下去，开头认不出来的（变量）按成员表找 */
export function findName(names: CodeViewNames, chain: readonly string[]): CodeViewName | null {
  const own = names.globals.find((n) => n.name === chain[0]);
  let found: CodeViewName | null = own ?? null;
  let members = own ? (own.members ?? (chain.length > 1 ? names.members : [])) : names.members;
  for (const part of chain.slice(1)) {
    found = members.find((n) => n.name === part) ?? null;
    if (!found) return null;
    members = found.members ?? [];
  }
  return chain.length === 1 ? (own ?? null) : found;
}

const option = (n: CodeViewName) => ({ label: n.name, detail: n.signature === n.name ? undefined : n.signature, info: n.doc || undefined, type: n.kind === 'function' ? 'function' : 'variable' });
const inText = (state: EditorState, pos: number) => /String|Comment|Template|RegExp/.test(syntaxTree(state).resolveInner(pos, -1).name);

export function namesCompletion(names: CodeViewNames): CompletionSource {
  const call = new RegExp(`\\b(?:${names.strings.after.join('|')})\\(\\s*(['"\`])([^'"\`]*)$`);
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    const text = call.exec(before);
    if (text) return { from: context.pos - text[2]!.length, options: names.strings.list().map((s) => ({ label: s.value, detail: s.detail, type: 'constant' })), validFor: /^[^'"`]*$/ };
    if (inText(context.state, context.pos)) return null;
    const dot = /([\w$]+(?:\.[\w$]+)*|[)\]])\.([\w$]*)$/.exec(before);
    if (dot) {
      const chain = dot[1]!.split('.');
      // 数字里的小数点不是成员
      if (/^\d/.test(chain[0]!)) return null;
      const found = /^[)\]]$/.test(chain[0]!) ? null : findName(names, chain);
      return { from: context.pos - dot[2]!.length, options: (found?.members ?? names.members).map(option), validFor: /^[\w$]*$/ };
    }
    const word = /[A-Za-z_$][\w$]*$/.exec(before);
    if (!word && !context.explicit) return null;
    const from = context.pos - (word?.[0].length ?? 0);
    const known = new Set([...names.globals.map((n) => n.name), ...KEYWORDS]);
    const locals = new Set<string>();
    for (const m of context.state.doc.toString().matchAll(/\b(?:const|let|var|function)\s+([\w$]+)|\bfor\s*\(\s*(?:const|let)\s+([\w$]+)/g)) {
      const name = m[1] ?? m[2]!;
      if (!known.has(name)) locals.add(name);
    }
    return {
      from,
      options: [...names.globals.map(option), ...[...locals].map((label) => ({ label, type: 'variable', boost: 1 })), ...KEYWORDS.map((label) => ({ label, type: 'keyword', boost: -1 }))],
      validFor: /^[\w$]*$/,
    };
  };
}

export function namesHover(names: CodeViewNames): (view: EditorView, pos: number) => Tooltip | null {
  return (view, pos) => {
    const line = view.state.doc.lineAt(pos);
    const at = pos - line.from;
    let start = at;
    let end = at;
    while (start > 0 && /[\w$.]/.test(line.text[start - 1]!)) start--;
    while (end < line.text.length && /[\w$]/.test(line.text[end]!)) end++;
    const chain = line.text.slice(start, end).split('.');
    if (chain[0] === '') chain[0] = '()';
    const found = chain.at(-1) === '' || inText(view.state, pos) ? null : findName(names, chain);
    if (!found) return null;
    return {
      pos: line.from + start,
      end: line.from + end,
      above: true,
      create: () => {
        const dom = document.createElement('div');
        dom.className = 'cm-hover-doc';
        const sig = document.createElement('code');
        sig.textContent = found.signature;
        dom.append(sig);
        if (found.doc) {
          const p = document.createElement('p');
          p.textContent = found.doc;
          dom.append(p);
        }
        return { dom };
      },
    };
  };
}
