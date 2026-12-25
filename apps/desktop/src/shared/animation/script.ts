// 动画脚本的编译（docs/animation-editor.md 第 15 节）：用户写的 JavaScript → 引擎 Worker 能直接装载的模块。
// 这里只分析、改写文本，从不执行。做三件事：
// 1. 挡掉不该用的：import、async、真实时间、没有列出的全局名字、函数里给顶层变量赋值（会记着上一帧）；
// 2. 在每个循环和函数开头插一次计数，死循环按次数停下，行号对得上；
// 3. 找出 param(…) 声明的参数，检查器据此画控件，不用先跑一遍脚本。
import { parse as parseAcorn, type Node as AcornNode, type Program } from 'acorn';

export const MAX_SCRIPT_CHARS = 100_000;
export const MAX_SCRIPT_PARAMS = 32;
export const SCRIPT_PARAM_KEY_RE = /^[A-Za-z_$][\w$]{0,31}$/;
export type ScriptValue = number | boolean | string;

/** 脚本里能直接用的名字（script-runtime.js 给出） */
export const SCRIPT_API = [
  'layer', 'layers', 'copies', 'onFrame', 'camera', 'param', 'params', 'random', 'randomRange', 'noise', 'ease', 'segment',
  'clamp', 'lerp', 'remap', 'smoothstep', 'duration', 'cutTime', 'stage', 'log', 'Math',
] as const;
/** JavaScript 自带的、结果只由输入决定的 */
const BUILTINS = [
  'undefined', 'NaN', 'Infinity', 'Array', 'Object', 'Map', 'Set', 'JSON', 'Number', 'String', 'Boolean', 'Symbol', 'BigInt', 'RegExp',
  'Error', 'TypeError', 'RangeError', 'Float32Array', 'Float64Array', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite',
] as const;
/** 给出专门说法的 */
const REFUSED: Record<string, string> = {
  Date: 'Date reads the real clock; use the t given to onFrame instead',
  performance: 'performance reads the real clock; use the t given to onFrame instead',
  setTimeout: 'timers are not available; compute everything from the t given to onFrame',
  setInterval: 'timers are not available; compute everything from the t given to onFrame',
  requestAnimationFrame: 'timers are not available; compute everything from the t given to onFrame',
  console: 'console is not available; use log(…) instead',
};
/** 同名变量在别处声明过时编译看不出来的全局：一律先盖成 undefined */
const SHADOWED = [
  'self', 'globalThis', 'name', 'location', 'navigator', 'postMessage', 'close', 'onmessage', 'onerror', 'addEventListener', 'removeEventListener', 'dispatchEvent',
  'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'reportError', 'structuredClone',
  'Date', 'performance', 'console', 'crypto', 'Worker', 'SharedWorker', 'Blob', 'URL', 'Function', 'Promise', 'Proxy', 'Reflect', 'WebAssembly', 'Atomics', 'SharedArrayBuffer',
  'MessageChannel', 'MessagePort', 'OffscreenCanvas', 'createImageBitmap', 'FileReader', 'FileReaderSync', 'Intl', 'WeakRef', 'FinalizationRegistry', 'origin', 'scheduler', 'fonts',
] as const;

/** 说“不能用”而不是“没有定义”的 */
const REMOVED = new Set<string>([...SHADOWED, 'window', 'document', 'fetch', 'XMLHttpRequest', 'WebSocket', 'eval', 'require', 'process', 'module', 'exports', 'alert', 'localStorage', 'indexedDB', 'caches', 'importScripts']);

/** 改写时插进去的名字；用户的脚本不能用 */
const TICK = '__allayTicks';
const STOP = '__allayStop';
const API = '__allayApi';

export interface ScriptIssue {
  message: string;
  line?: number;
  column?: number;
}

export interface ScriptParam {
  key: string;
  default: ScriptValue;
  label?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
}

export interface CompiledScript {
  ok: true;
  /** 一个函数表达式：转为模板时直接嵌进 template.js */
  expression: string;
  /** 交给引擎的模块：默认导出就是上面那个函数 */
  module: string;
  params: ScriptParam[];
  /** 模块里的行列 → 用户原文的行列 */
  locate(line: number, column: number): { line: number; column: number };
}
export type ScriptCompile = CompiledScript | { ok: false; issues: ScriptIssue[] };

type AnyNode = AcornNode & Record<string, unknown>;
const isNode = (v: unknown): v is AnyNode => typeof v === 'object' && v !== null && typeof (v as { type?: unknown }).type === 'string';
const at = (node: AcornNode): { line: number; column: number } => ({ line: node.loc!.start.line, column: node.loc!.start.column + 1 });
const isFunction = (n: AnyNode) => n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression';

/** 解构、默认值、剩余参数里声明的名字 */
function boundNames(pattern: unknown, out: AnyNode[] = []): AnyNode[] {
  if (!isNode(pattern)) return out;
  if (pattern.type === 'Identifier') out.push(pattern);
  else if (pattern.type === 'ObjectPattern') for (const p of pattern.properties as AnyNode[]) boundNames(p.type === 'RestElement' ? p.argument : p.value, out);
  else if (pattern.type === 'ArrayPattern') for (const p of pattern.elements as unknown[]) boundNames(p, out);
  else if (pattern.type === 'AssignmentPattern') boundNames(pattern.left, out);
  else if (pattern.type === 'RestElement') boundNames(pattern.argument, out);
  return out;
}

/** 赋值的目标里被改的变量名（成员赋值不算） */
function assignedNames(target: unknown): AnyNode[] {
  return isNode(target) && target.type !== 'MemberExpression' ? boundNames(target).filter((n) => n.type === 'Identifier') : [];
}

const children = (node: AnyNode): AnyNode[] =>
  Object.entries(node).flatMap(([k, v]) => (k === 'loc' ? [] : Array.isArray(v) ? v.filter(isNode) : isNode(v) ? [v] : []));

interface Scope {
  names: Set<string>;
  parent: Scope | null;
  /** 第几层函数；顶层是 0 */
  depth: number;
}
const find = (scope: Scope, name: string): Scope | null => {
  for (let s: Scope | null = scope; s; s = s.parent) if (s.names.has(name)) return s;
  return null;
};

/** 这个块自己声明的 let、const、class、函数 */
function lexicalNames(body: readonly AnyNode[], into: Set<string>): void {
  for (const s of body) {
    if (s.type === 'VariableDeclaration' && s.kind !== 'var') for (const d of s.declarations as AnyNode[]) for (const n of boundNames(d.id)) into.add(n.name as string);
    if ((s.type === 'FunctionDeclaration' || s.type === 'ClassDeclaration') && isNode(s.id)) into.add(s.id.name as string);
  }
}
/** 函数里（不进内层函数）的 var */
function varNames(node: AnyNode, into: Set<string>): void {
  if (node.type === 'VariableDeclaration' && node.kind === 'var') for (const d of node.declarations as AnyNode[]) for (const n of boundNames(d.id)) into.add(n.name as string);
  for (const c of children(node)) if (!isFunction(c)) varNames(c, into);
}

class Refused extends Error {
  constructor(readonly issue: ScriptIssue) {
    super(issue.message);
  }
}

/** 字面量的值：数、负数、字符串、开关、不带代入的模板字符串 */
function literal(node: unknown): ScriptValue | undefined {
  if (!isNode(node)) return undefined;
  if (node.type === 'Literal' && ['number', 'boolean', 'string'].includes(typeof node.value)) return node.value as ScriptValue;
  if (node.type === 'UnaryExpression' && node.operator === '-') {
    const v = literal(node.argument);
    return typeof v === 'number' ? -v : undefined;
  }
  if (node.type === 'TemplateLiteral' && (node.expressions as unknown[]).length === 0) return ((node.quasis as AnyNode[])[0]!.value as { cooked: string }).cooked;
  return undefined;
}

function readParam(call: AnyNode): ScriptParam {
  const refuse = (node: AcornNode, message: string) => new Refused({ message, ...at(node) });
  const [nameNode, defaultNode, optionsNode] = call.arguments as AnyNode[];
  const key = literal(nameNode);
  if (typeof key !== 'string' || !SCRIPT_PARAM_KEY_RE.test(key)) throw refuse(nameNode ?? call, 'the first argument of param() must be a name in quotes: letters, digits and _, up to 32 characters');
  const value = literal(defaultNode);
  if (value === undefined) throw refuse(defaultNode ?? call, 'the default of param() must be written as a plain number, true or false, or text in quotes');
  const out: ScriptParam = { key, default: value };
  if (optionsNode === undefined) return out;
  if (optionsNode.type !== 'ObjectExpression') throw refuse(optionsNode, 'the options of param() must be written as { min: 0, max: 10 }');
  for (const p of optionsNode.properties as AnyNode[]) {
    const name = p.type === 'Property' && !p.computed && isNode(p.key) ? String(p.key.name ?? p.key.value) : '';
    const plain = literal(p.value);
    if ((name === 'min' || name === 'max' || name === 'step') && typeof plain === 'number' && typeof value === 'number') out[name] = plain;
    else if (name === 'label' && typeof plain === 'string') out.label = plain.slice(0, 60);
    else if (name === 'options' && isNode(p.value) && p.value.type === 'ArrayExpression' && typeof value === 'string') {
      const list = (p.value.elements as unknown[]).map(literal);
      if (!list.every((v): v is string => typeof v === 'string') || !list.includes(value)) throw refuse(p.value, 'options must be a list of texts that contains the default');
      out.options = list.slice(0, 50);
    } else throw refuse(p, `param() does not take "${name}" here; numbers take min, max and step, texts take options, all take label`);
  }
  if (typeof value === 'number' && ((out.min ?? value) > value || (out.max ?? value) < value)) throw refuse(optionsNode, 'the default of param() must be within min and max');
  return out;
}

/** 每个新行开头在文本里的位置（换行的算法同 acorn） */
function lineStarts(text: string): number[] {
  const out = [0];
  for (const m of text.matchAll(/\r\n?|\n|\u2028|\u2029/g)) out.push(m.index + m[0].length);
  return out;
}

function analyze(program: Program): { edits: { at: number; close: boolean; text: string }[]; params: ScriptParam[]; top: string[] } {
  const edits: { at: number; close: boolean; text: string }[] = [];
  const params = new Map<string, ScriptParam>();
  const allowed = new Set<string>([...SCRIPT_API, ...BUILTINS]);
  const refuse = (node: AcornNode, message: string) => new Refused({ message, ...at(node) });
  const tick = (node: AcornNode) => `if(--${TICK}<0)${STOP}(${at(node).line});`;
  /** 语句前后加东西；同一处后开的先关 */
  const wrap = (node: AcornNode, open: string, close: string) => {
    edits.push({ at: node.start, close: false, text: open });
    edits.push({ at: node.end, close: true, text: close });
  };
  const guard = (body: AnyNode, owner: AcornNode) => {
    if (body.type === 'BlockStatement') edits.push({ at: body.start + 1, close: false, text: tick(owner) });
    else wrap(body, `{${tick(owner)}`, '}');
  };

  const assign = (target: unknown, scope: Scope) => {
    for (const n of assignedNames(target)) {
      const name = n.name as string;
      const home = find(scope, name);
      if (!home && allowed.has(name)) throw refuse(n, `${name} cannot be changed`);
      if (home?.depth === 0 && scope.depth > 0) {
        throw refuse(n, `"${name}" is declared outside this function, so it would remember earlier frames. Every frame must depend only on t: declare it inside, or compute it from t`);
      }
    }
  };

  const block = (body: readonly AnyNode[], scope: Scope, extra: readonly string[] = []): Scope => {
    const inner: Scope = { names: new Set(extra), parent: scope, depth: scope.depth };
    lexicalNames(body, inner.names);
    return inner;
  };

  const visit = (node: AnyNode, scope: Scope): void => {
    const each = (s: Scope) => {
      for (const c of children(node)) visit(c, s);
    };
    switch (node.type) {
      case 'ImportDeclaration':
      case 'ImportExpression':
      case 'ExportNamedDeclaration':
      case 'ExportDefaultDeclaration':
      case 'ExportAllDeclaration':
        throw refuse(node, 'a script cannot import or export anything');
      case 'MetaProperty':
        throw refuse(node, 'this is not available in a script');
      case 'AwaitExpression':
        throw refuse(node, 'a script cannot wait for anything; compute everything from t');
      case 'ForOfStatement':
        if (node.await) throw refuse(node, 'a script cannot wait for anything; compute everything from t');
        break;
      case 'Identifier': {
        const name = node.name as string;
        if (find(scope, name)) return;
        if (allowed.has(name)) return;
        if (name === 'arguments' && scope.depth > 0) return;
        throw refuse(node, REFUSED[name] ?? (REMOVED.has(name) ? `${name} is not available in a script` : `"${name}" is not defined`));
      }
      case 'MemberExpression': {
        const p = node.property as AnyNode;
        const key = node.computed ? literal(p) : p.name;
        if (key === 'random' && isNode(node.object) && node.object.type === 'Identifier' && node.object.name === 'Math' && !find(scope, 'Math')) {
          throw refuse(node, 'Math.random() gives different values on every render; use random(key) instead, for example random(c.index)');
        }
        if (key === 'constructor' || key === '__proto__') throw refuse(p, `${String(key)} is not available in a script`);
        visit(node.object as AnyNode, scope);
        if (node.computed) visit(p, scope);
        return;
      }
      case 'Property':
      case 'MethodDefinition':
      case 'PropertyDefinition':
        if (node.computed) visit(node.key as AnyNode, scope);
        if (isNode(node.value)) visit(node.value, scope);
        return;
      case 'LabeledStatement':
        visit(node.body as AnyNode, scope);
        return;
      case 'BreakStatement':
      case 'ContinueStatement':
        return;
      case 'AssignmentExpression':
        assign(node.left, scope);
        break;
      case 'UpdateExpression':
        assign(node.argument, scope);
        break;
      case 'CallExpression': {
        const callee = node.callee as AnyNode;
        if (callee.type === 'Identifier' && callee.name === 'param' && !find(scope, 'param')) {
          if (scope.depth > 0) throw refuse(node, 'param() must be called at the top of the script, not inside a function');
          const p = readParam(node);
          if (params.has(p.key)) throw refuse(node, `param "${p.key}" is declared twice`);
          if (params.size >= MAX_SCRIPT_PARAMS) throw refuse(node, `a script can declare at most ${MAX_SCRIPT_PARAMS} params`);
          params.set(p.key, p);
        }
        break;
      }
      case 'BlockStatement':
      case 'StaticBlock':
        each(block(node.body as AnyNode[], scope));
        return;
      case 'SwitchStatement': {
        visit(node.discriminant as AnyNode, scope);
        const cases = node.cases as AnyNode[];
        const inner = block(cases.flatMap((c) => c.consequent as AnyNode[]), scope);
        for (const c of cases) visit(c, inner);
        return;
      }
      case 'CatchClause': {
        const inner = block((node.body as AnyNode).body as AnyNode[], scope, boundNames(node.param).map((n) => n.name as string));
        each(inner);
        return;
      }
      case 'ClassDeclaration':
      case 'ClassExpression':
        each(isNode(node.id) ? { names: new Set([node.id.name as string]), parent: scope, depth: scope.depth } : scope);
        return;
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression': {
        if (node.async) throw refuse(node, 'a script cannot wait for anything; compute everything from t');
        const own: Scope = { names: new Set((node.params as AnyNode[]).flatMap((p) => boundNames(p)).map((n) => n.name as string)), parent: scope, depth: scope.depth + 1 };
        if (node.type === 'FunctionExpression' && isNode(node.id)) own.names.add(node.id.name as string);
        const body = node.body as AnyNode;
        varNames(body, own.names);
        for (const p of node.params as AnyNode[]) visit(p, own);
        if (body.type === 'BlockStatement') {
          // 有 "use strict" 之类的开头时插在它后面也可以：整个模块本来就是严格模式
          edits.push({ at: body.start + 1, close: false, text: tick(node) });
          const inner = block(body.body as AnyNode[], own);
          for (const s of body.body as AnyNode[]) visit(s, inner);
        } else {
          wrap(body, `(--${TICK}<0&&${STOP}(${at(node).line}),`, ')');
          visit(body, own);
        }
        return;
      }
      case 'ForStatement':
      case 'ForInStatement':
      case 'WhileStatement':
      case 'DoWhileStatement':
        break;
    }
    if (/^(For|While|DoWhile)/.test(node.type)) {
      const head = [node.init, node.left].filter(isNode).filter((n) => n.type === 'VariableDeclaration');
      if (isNode(node.left) && node.left.type !== 'VariableDeclaration') assign(node.left, scope);
      const inner = block(head, scope);
      guard(node.body as AnyNode, node);
      each(inner);
      return;
    }
    each(scope);
  };

  const body = program.body as unknown as AnyNode[];
  const root: Scope = { names: new Set(), parent: null, depth: 0 };
  lexicalNames(body, root.names);
  for (const s of body) varNames(s, root.names);
  for (const s of body) visit(s, root);
  return { edits, params: [...params.values()], top: [...root.names] };
}

const cache = new Map<string, ScriptCompile>();

/** 编译一段脚本；同样的文本只编译一次 */
export function compileScript(code: string): ScriptCompile {
  const hit = cache.get(code);
  if (hit) return hit;
  const result = compile(code);
  if (cache.size >= 8) cache.delete(cache.keys().next().value!);
  cache.set(code, result);
  return result;
}

function compile(code: string): ScriptCompile {
  if (code.length > MAX_SCRIPT_CHARS) return { ok: false, issues: [{ message: `the script is longer than ${MAX_SCRIPT_CHARS} characters` }] };
  let program: Program;
  try {
    program = parseAcorn(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true, allowAwaitOutsideFunction: false });
  } catch (error) {
    const e = error as { message?: string; loc?: { line: number; column: number } };
    return { ok: false, issues: [{ message: (e.message ?? String(error)).replace(/ \(\d+:\d+\)$/, ''), ...(e.loc && { line: e.loc.line, column: e.loc.column + 1 }) }] };
  }
  const reserved = [TICK, STOP, API].find((name) => code.includes(name));
  if (reserved) return { ok: false, issues: [{ message: `${reserved} is reserved` }] };
  let found: ReturnType<typeof analyze>;
  try {
    found = analyze(program);
  } catch (error) {
    if (error instanceof Refused) return { ok: false, issues: [error.issue] };
    if (error instanceof RangeError) return { ok: false, issues: [{ message: 'the script is nested too deeply' }] };
    throw error;
  }
  // 同一处：先关里层的，再开外层的
  const edits = found.edits
    .map((e, i) => ({ ...e, i }))
    .sort((a, b) => a.at - b.at || Number(b.close) - Number(a.close) || (a.close ? b.i - a.i : a.i - b.i));
  const pieces: string[] = [];
  /** 每段插入在原文里的位置，和到它为止一共插了多少字 */
  const shifts: { at: number; end: number; added: number }[] = [];
  const names = (list: readonly string[]) => list.join(',');
  // 前面全在一行里，用户的代码从第 2 行开始
  const head = `function(${API}){"use strict";let ${TICK}=0;const ${STOP}=${API}.stop;const {${names(SCRIPT_API)}}=${API}.names;const {${names(SHADOWED)}}=${API}.none;return {refill(n){${TICK}=n;},run(){\n`;
  let from = 0;
  let added = 0;
  let out = 0;
  for (const e of edits) {
    pieces.push(code.slice(from, e.at), e.text);
    out += e.at - from;
    added += e.text.length;
    shifts.push({ at: out, end: out + e.text.length, added });
    out += e.text.length;
    from = e.at;
  }
  pieces.push(code.slice(from));
  const body = pieces.join('');
  const expression = `${head}${body}\n;${API}.freeze([${names(found.top)}]);}};}`;
  const starts = lineStarts(body);
  const originals = lineStarts(code);
  return {
    ok: true,
    expression,
    module: `export default ${expression};\n`,
    params: found.params,
    locate(line, column) {
      const start = starts[Math.min(starts.length, Math.max(1, line - 1)) - 1]!;
      const offset = Math.min(body.length, start + column - 1);
      let k = 0;
      while (k < shifts.length && shifts[k]!.at <= offset) k++;
      const last = shifts[k - 1];
      const original = Math.max(0, Math.min(code.length, last ? Math.max(offset, last.end) - last.added : offset));
      let row = 0;
      while (row + 1 < originals.length && originals[row + 1]! <= original) row++;
      return { line: row + 1, column: original - originals[row]! + 1 };
    },
  };
}
