// Minecraft Java 光影包（Iris / OptiFine 格式）的 GLSL 预处理：#include、宏展开、条件编译、光影选项改写。
// 输出是完全展开的源码：第一行是原文件的 #version（没有时补 #version 120），随后是 #extension 行，再往后不再有任何预处理指令。
// 注释原样保留，DRAWBUFFERS / RENDERTARGETS 指令注释和写在块注释里的 const 格式声明都还在，只留下生效分支里的那些。
// 只做文本处理，不碰 GPU，Worker 和 Node 里都能跑。

/** 预处理与转译的错误。code 是稳定的英文键，界面按它挑中英文文案；detail 给出具体位置或名字。 */
export class GlslError extends Error {
  constructor(
    readonly code: GlslErrorCode,
    readonly detail: string,
    readonly file?: string,
    readonly line?: number,
  ) {
    super(`${code}: ${detail}${file === undefined ? '' : ` (${file}${line === undefined ? '' : `:${line}`})`}`);
    this.name = 'GlslError';
  }
}

export type GlslErrorCode =
  | 'include-missing'
  | 'include-escape'
  | 'include-depth'
  | 'too-large'
  | 'unbalanced'
  | 'error-directive'
  | 'bad-directive'
  | 'macro-limit'
  | 'unsupported'
  | 'syntax';

/** 单个程序展开后的上限（字符）。超过就当作 include 炸弹或宏炸弹处理。 */
export const MAX_PREPROCESSED_CHARS = 8 * 1024 * 1024;
export const MAX_INCLUDE_DEPTH = 32;
const MAX_INCLUDES = 4096;
const MAX_EXPANDED_TOKENS = 4_000_000;

// ---------------------------------------------------------------------------
// 词法

export type TokKind = 'id' | 'num' | 'punct' | 'ws' | 'nl' | 'comment' | 'dir' | 'other';
export interface Tok {
  k: TokKind;
  v: string;
  /** 宏展开时的隐藏集（Prosser 算法），防止宏递归展开。 */
  hide?: ReadonlySet<string>;
}

const PUNCT3 = new Set(['<<=', '>>=', '...']);
const PUNCT2 = new Set(['++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '^^', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '##']);

/**
 * 把 GLSL 源码切成记号。`directives` 为真时，行首（只隔空白）的 `#` 一直到行尾整体是一个 `dir` 记号，转译阶段用它跳过残留的预处理行。
 */
export function tokenize(src: string, directives = false): Tok[] {
  const out: Tok[] = [];
  const n = src.length;
  let i = 0;
  let lineStart = true;
  while (i < n) {
    const c = src[i] as string;
    if (c === '\n') {
      out.push({ k: 'nl', v: '\n' });
      i++;
      lineStart = true;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') {
      let j = i + 1;
      while (j < n && /[ \t\r\f\v]/.test(src[j] as string)) j++;
      out.push({ k: 'ws', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (directives && lineStart && c === '#') {
      let j = src.indexOf('\n', i);
      if (j < 0) j = n;
      out.push({ k: 'dir', v: src.slice(i, j) });
      i = j;
      continue;
    }
    lineStart = false;
    if (c === '/' && src[i + 1] === '/') {
      let j = src.indexOf('\n', i);
      if (j < 0) j = n;
      out.push({ k: 'comment', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      let j = src.indexOf('*/', i + 2);
      j = j < 0 ? n : j + 2;
      out.push({ k: 'comment', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /\w/.test(src[j] as string)) j++;
      out.push({ k: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] ?? ''))) {
      let j = i + 1;
      while (j < n) {
        const d = src[j] as string;
        if ((d === '+' || d === '-') && /[eE]/.test(src[j - 1] as string) && !/^0[xX]/.test(src.slice(i, j))) {
          j++;
          continue;
        }
        if (/[\w.]/.test(d)) {
          j++;
          continue;
        }
        break;
      }
      out.push({ k: 'num', v: src.slice(i, j) });
      i = j;
      continue;
    }
    const three = src.slice(i, i + 3);
    if (PUNCT3.has(three)) {
      out.push({ k: 'punct', v: three });
      i += 3;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (PUNCT2.has(two)) {
      out.push({ k: 'punct', v: two });
      i += 2;
      continue;
    }
    out.push({ k: /[{}()[\];,.<>=+\-*/%!~&|^?:#]/.test(c) ? 'punct' : 'other', v: c });
    i++;
  }
  return out;
}

const isSpace = (t: Tok): boolean => t.k === 'ws' || t.k === 'nl' || t.k === 'comment';

// ---------------------------------------------------------------------------
// 标准宏

/**
 * Iris 的渲染阶段编号（WorldRenderingPhase 的顺序），`MC_RENDER_STAGE_*` 宏和 `renderStage` uniform 用同一组数。
 */
export const RENDER_STAGES = [
  'NONE',
  'SKY',
  'SUNSET',
  'CUSTOM_SKY',
  'SUN',
  'MOON',
  'STARS',
  'VOID',
  'TERRAIN_SOLID',
  'TERRAIN_CUTOUT_MIPPED',
  'TERRAIN_CUTOUT',
  'ENTITIES',
  'BLOCK_ENTITIES',
  'DESTROY',
  'OUTLINE',
  'DEBUG',
  'HAND_SOLID',
  'TERRAIN_TRANSLUCENT',
  'TRIPWIRE',
  'PARTICLES',
  'CLOUDS',
  'RAIN_SNOW',
  'WORLD_BORDER',
  'HAND_TRANSLUCENT',
] as const;

/**
 * 光影包能看到的标准宏（对照 Iris 的 StandardMacros）。显卡厂商、操作系统一律报“其他 / Windows”，
 * 同一工程在任何机器上走同一条分支，画面才是确定的。不定义 IRIS_FEATURE_*：那些分支要用 compute、自定义 image 等 WebGL2 没有的能力。
 */
export function standardMacros(mcVersion: number): Record<string, string> {
  const m: Record<string, string> = {
    MC_VERSION: String(Math.trunc(mcVersion)),
    MC_GL_VERSION: '330',
    MC_GLSL_VERSION: '330',
    MC_OS_WINDOWS: '',
    MC_GL_VENDOR_OTHER: '',
    MC_GL_RENDERER_OTHER: '',
    MC_RENDER_QUALITY: '1.0',
    MC_SHADOW_QUALITY: '1.0',
    MC_HAND_DEPTH: '0.125',
    MC_NORMAL_MAP: '',
    MC_SPECULAR_MAP: '',
    MC_MIPMAP_LEVEL: '4',
    IS_IRIS: '',
    IRIS_VERSION: '10800',
  };
  RENDER_STAGES.forEach((s, i) => {
    m[`MC_RENDER_STAGE_${s}`] = String(i);
  });
  return m;
}

// ---------------------------------------------------------------------------
// 光影选项改写

const has = (o: Record<string, string>, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

// 子帧没有可供 TAA 收敛的历史。只处理明确的开关和偏移量，保留其余抗锯齿、噪声和帧号。
export const TEMPORAL_OPTIONS: ReadonlySet<string> = new Set([
  'TAA', 'TAA_ENABLED', 'ENABLE_TAA', 'USE_TAA', 'TAA_ON', 'TAA_MODE', 'TAA_TYPE',
  'TAAU', 'TAA_UPSCALING', 'TEMPORAL_AA', 'TEMPORAL_ANTIALIASING', 'TEMPORAL_ANTI_ALIASING', 'TEMPORAL_UPSCALING',
  'JITTER', 'TAA_JITTER', 'TAA_JITTERING', 'TEMPORAL_JITTER', 'CAMERA_JITTER', 'JITTER_ENABLED',
  'ENABLE_JITTER', 'USE_JITTER', 'TAA_JITTER_STRENGTH', 'TAA_JITTER_SCALE', 'TAA_OFFSET', 'TAA_JITTER_OFFSET',
]);

/**
 * 照 Iris 的做法把选项值写回源码：布尔选项是有无 `#define NAME`（关掉就注释掉，打开就去掉 `//`）；
 * 数值选项替换 `#define NAME 值` 的值；`const int|float|bool NAME = 值;` 形式的选项替换等号右边。
 * 选项值约定：布尔选项是 'true' / 'false'，其余原样作为文本。
 */
export function applyOptions(text: string, options: Record<string, string>): string {
  if (Object.keys(options).length === 0 && !text.includes('const')) return text;
  return text
    .split('\n')
    .map((line) => {
      const d = /^(\s*)(\/\/+\s*)?#\s*define\s+([A-Za-z_]\w*)(.*)$/.exec(line);
      if (d) {
        const [, indent = '', commented, name = '', after = ''] = d;
        if (after.startsWith('(') || TEMPORAL_OPTIONS.has(name) || !has(options, name)) return line;
        const cut = after.indexOf('//');
        const value = (cut >= 0 ? after.slice(0, cut) : after).trim();
        const comment = cut >= 0 ? ` ${after.slice(cut)}` : '';
        const opt = options[name] as string;
        if (value === '') {
          if (commented) return opt === 'true' ? `${indent}#define ${name}${comment}` : line;
          return opt === 'false' ? `${indent}//#define ${name}${comment}` : line;
        }
        // 只改声明选项的那一行（带可选值列表）。包会在预设里 #undef 后重新 #define 同名的值，不能动。
        if (commented || !/\[.*\]/.test(comment)) return line;
        return `${indent}#define ${name} ${opt}${comment}`;
      }
      const c = /^(\s*const\s+(?:int|float|bool)\s+)([A-Za-z_]\w*)(\s*=\s*)([^;]*)(;.*)$/.exec(line);
      if (c) {
        const [, head = '', name = '', eq = '', , tail = ''] = c;
        if (TEMPORAL_OPTIONS.has(name)) {
          const off = head.includes('bool') ? 'false' : head.includes('float') ? '0.0' : '0';
          return `${head}${name}${eq}${off}${tail}`;
        }
        if (has(options, name) && (head.includes('bool') || /\[.*\]/.test(tail))) return `${head}${name}${eq}${options[name] as string}${tail}`;
      }
      return line;
    })
    .join('\n');
}

// ---------------------------------------------------------------------------
// 宏

interface Macro {
  /** 函数式宏的形参；对象式宏没有。 */
  params?: string[];
  body: Tok[];
}
type Macros = Map<string, Macro>;

// 数值宏在 GLSL 正文里保留类型正确的零值，而 #ifdef 和 defined() 也必须视为关闭。
function isDefined(macros: Macros, name: string): boolean {
  const macro = macros.get(name);
  return macro !== undefined && (macro.params !== undefined || !TEMPORAL_OPTIONS.has(name));
}

function setMacro(macros: Macros, name: string, macro: Macro): void {
  if (macro.params !== undefined || !TEMPORAL_OPTIONS.has(name)) {
    macros.set(name, macro);
    return;
  }
  const value = macro.body[0]?.v;
  if (!value) macros.delete(name);
  else if (value === 'true' || value === 'false') macros.set(name, macroFromValue('false'));
  else if (/^[iub]?vec[234]$/.test(value)) macros.set(name, macroFromValue(`${value}(0)`));
  else macros.set(name, macroFromValue(macro.body[0]?.k === 'num' && /[.eEfF]/.test(value) ? '0.0' : '0'));
}

function macroFromValue(value: string): Macro {
  return { body: tokenize(value).filter((t) => t.k !== 'comment') };
}

function withHide(hide: ReadonlySet<string> | undefined, name: string): ReadonlySet<string> {
  const s = new Set(hide);
  s.add(name);
  return s;
}

function trimSpace(toks: Tok[]): Tok[] {
  let a = 0;
  let b = toks.length;
  while (a < b && isSpace(toks[a] as Tok)) a++;
  while (b > a && isSpace(toks[b - 1] as Tok)) b--;
  return toks.slice(a, b);
}

class Expander {
  budget = 0;
  constructor(private readonly macros: Macros) {}

  private spend(n: number): void {
    this.budget += n;
    if (this.budget > MAX_EXPANDED_TOKENS) throw new GlslError('macro-limit', `macro expansion exceeded ${MAX_EXPANDED_TOKENS} tokens`);
  }

  expand(tokens: Tok[]): Tok[] {
    const out: Tok[] = [];
    const stack = tokens.slice().reverse();
    while (stack.length > 0) {
      const t = stack.pop() as Tok;
      if (t.k !== 'id') {
        out.push(t);
        continue;
      }
      const m = this.macros.get(t.v);
      if (!m || t.hide?.has(t.v)) {
        out.push(t);
        continue;
      }
      const hide = withHide(t.hide, t.v);
      if (!m.params) {
        const body = this.substitute(m, [], hide);
        this.spend(body.length);
        for (let i = body.length - 1; i >= 0; i--) stack.push(body[i] as Tok);
        continue;
      }
      let j = stack.length - 1;
      while (j >= 0 && isSpace(stack[j] as Tok)) j--;
      if (j < 0 || (stack[j] as Tok).v !== '(') {
        out.push(t);
        continue;
      }
      stack.length = j;
      const args: Tok[][] = [[]];
      let depth = 0;
      for (;;) {
        const a = stack.pop();
        if (!a) throw new GlslError('syntax', `unterminated arguments of macro ${t.v}`);
        if (a.k === 'punct' && a.v === '(') depth++;
        else if (a.k === 'punct' && a.v === ')') {
          if (depth === 0) break;
          depth--;
        } else if (a.k === 'punct' && a.v === ',' && depth === 0) {
          args.push([]);
          continue;
        }
        (args[args.length - 1] as Tok[]).push(a.k === 'comment' ? { k: 'ws', v: ' ' } : a);
      }
      const trimmed = args.map(trimSpace);
      const actual = m.params.length === 0 && trimmed.length === 1 && (trimmed[0] as Tok[]).length === 0 ? [] : trimmed;
      if (actual.length !== m.params.length) {
        throw new GlslError('syntax', `macro ${t.v} expects ${m.params.length} arguments, got ${actual.length}`);
      }
      const body = this.substitute(m, actual, hide);
      this.spend(body.length);
      for (let i = body.length - 1; i >= 0; i--) stack.push(body[i] as Tok);
    }
    return out;
  }

  private substitute(m: Macro, args: Tok[][], hide: ReadonlySet<string>): Tok[] {
    const body = m.body;
    const params = m.params ?? [];
    const neighbour = (i: number, dir: 1 | -1): Tok | undefined => {
      for (let j = i + dir; j >= 0 && j < body.length; j += dir) if (!isSpace(body[j] as Tok)) return body[j];
      return undefined;
    };
    const res: Tok[] = [];
    for (let i = 0; i < body.length; i++) {
      const t = body[i] as Tok;
      const p = t.k === 'id' ? params.indexOf(t.v) : -1;
      if (p < 0) {
        res.push({ ...t });
        continue;
      }
      const pasted = neighbour(i, -1)?.v === '##' || neighbour(i, 1)?.v === '##';
      const arg = args[p] as Tok[];
      res.push(...(pasted ? arg.map((a) => ({ ...a })) : this.expand(arg)));
    }
    // ## 拼接
    const pasted: Tok[] = [];
    for (let i = 0; i < res.length; i++) {
      const t = res[i] as Tok;
      if (t.k === 'punct' && t.v === '##') {
        while (pasted.length > 0 && isSpace(pasted[pasted.length - 1] as Tok)) pasted.pop();
        let j = i + 1;
        while (j < res.length && isSpace(res[j] as Tok)) j++;
        const left = pasted.pop();
        const right = res[j];
        const joined = tokenize(`${left?.v ?? ''}${right?.v ?? ''}`);
        pasted.push(...joined);
        i = j;
        continue;
      }
      pasted.push(t);
    }
    for (const t of pasted) t.hide = t.hide ? new Set([...t.hide, ...hide]) : hide;
    return pasted;
  }
}

// ---------------------------------------------------------------------------
// #if 表达式求值（C 预处理器语义：整数除法、位运算、三目；也接受浮点数，光影包常写 MC_RENDER_QUALITY > 0.5）

function parseNumber(s: string): number {
  if (/^0[xX]/.test(s)) return parseInt(s.replace(/[uUlL]+$/, ''), 16);
  const t = s.replace(/(?:[uU]|[lL][fF]?|[fF])$/, '');
  if (/^0[0-7]+$/.test(t)) return parseInt(t, 8);
  const v = Number(t);
  if (Number.isNaN(v)) throw new GlslError('bad-directive', `bad number ${s} in #if`);
  return v;
}

const BINARY_PREC: Record<string, number> = {
  '||': 1,
  '^^': 2,
  '&&': 3,
  '|': 4,
  '^': 5,
  '&': 6,
  '==': 7,
  '!=': 7,
  '<': 8,
  '>': 8,
  '<=': 8,
  '>=': 8,
  '<<': 9,
  '>>': 9,
  '+': 10,
  '-': 10,
  '*': 11,
  '/': 11,
  '%': 11,
};

function evalCondTokens(toks: Tok[], source: string): number {
  let i = 0;
  const peek = (): Tok | undefined => toks[i];
  const fail = (): never => {
    throw new GlslError('bad-directive', `cannot evaluate #if ${source}`);
  };
  const isInt = (v: number): boolean => Number.isInteger(v);
  const binary = (op: string, a: number, b: number): number => {
    switch (op) {
      case '||':
        return a || b ? 1 : 0;
      case '^^':
        return !a !== !b ? 1 : 0;
      case '&&':
        return a && b ? 1 : 0;
      case '|':
        return a | b;
      case '^':
        return a ^ b;
      case '&':
        return a & b;
      case '==':
        return a === b ? 1 : 0;
      case '!=':
        return a !== b ? 1 : 0;
      case '<':
        return a < b ? 1 : 0;
      case '>':
        return a > b ? 1 : 0;
      case '<=':
        return a <= b ? 1 : 0;
      case '>=':
        return a >= b ? 1 : 0;
      case '<<':
        return a << b;
      case '>>':
        return a >> b;
      case '+':
        return a + b;
      case '-':
        return a - b;
      case '*':
        return a * b;
      case '/':
        if (b === 0) return 0;
        return isInt(a) && isInt(b) ? Math.trunc(a / b) : a / b;
      case '%':
        if (b === 0) return 0;
        return a % b;
      default:
        return fail();
    }
  };
  const primary = (): number => {
    const t = toks[i++];
    // 展开后是空的宏（IS_IRIS 这类只有名字的）当 0
    if (!t) return 0;
    if (t.k === 'num') return parseNumber(t.v);
    if (t.k === 'id') {
      // 属性表达式的函数（in(biome, …)）写进了 #if：当成不成立
      if (peek()?.v === '(') {
        let depth = 0;
        do {
          const v = toks[i++]?.v;
          if (v === '(') depth++;
          else if (v === ')') depth--;
        } while (depth > 0 && i < toks.length);
        return 0;
      }
      return t.v === 'true' ? 1 : 0;
    }
    if (t.v === '(') {
      const v = ternary();
      if (toks[i++]?.v !== ')') fail();
      return v;
    }
    if (t.v === '!') return primary() ? 0 : 1;
    if (t.v === '~') return ~primary();
    if (t.v === '-') return -primary();
    if (t.v === '+') return primary();
    return fail();
  };
  const bin = (min: number): number => {
    let left = primary();
    for (;;) {
      const op = peek();
      const prec = op && op.k === 'punct' ? BINARY_PREC[op.v] : undefined;
      if (prec === undefined || prec < min) return left;
      i++;
      const right = bin(prec + 1);
      left = binary((op as Tok).v, left, right);
    }
  };
  const ternary = (): number => {
    const c = bin(1);
    if (peek()?.v !== '?') return c;
    i++;
    const a = ternary();
    if (toks[i++]?.v !== ':') fail();
    const b = ternary();
    return c ? a : b;
  };
  // 游戏的预处理器遇到多余的记号（`#if A = 200`）只警告，用已经算出的值
  return ternary();
}

function evalCondition(expr: string, macros: Macros, expander: Expander): boolean {
  const raw = tokenize(expr).filter((t) => !isSpace(t));
  const replaced: Tok[] = [];
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i] as Tok;
    if (t.k === 'id' && t.v === 'defined') {
      let name = raw[i + 1];
      let skip = 1;
      if (name?.v === '(') {
        name = raw[i + 2];
        if (raw[i + 3]?.v !== ')') throw new GlslError('bad-directive', `bad defined() in #if ${expr}`);
        skip = 3;
      }
      if (!name || name.k !== 'id') throw new GlslError('bad-directive', `bad defined in #if ${expr}`);
      replaced.push({ k: 'num', v: isDefined(macros, name.v) ? '1' : '0' });
      i += skip;
      continue;
    }
    // GLSL 正文中替换成零向量的偏移宏，在 #if 中也要能当作整数开关。
    if (t.k === 'id' && TEMPORAL_OPTIONS.has(t.v) && !isDefined(macros, t.v)) replaced.push({ k: 'num', v: '0' });
    else replaced.push(t);
  }
  const expanded = expander.expand(replaced).filter((t) => !isSpace(t));
  if (expanded.length === 0) throw new GlslError('bad-directive', `empty #if expression`);
  return evalCondTokens(expanded, expr) !== 0;
}

// ---------------------------------------------------------------------------
// 路径

function normalizePath(p: string): string | undefined {
  const parts: string[] = [];
  for (const seg of p.replace(/\\/g, '/').split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (parts.length === 0) return undefined;
      parts.pop();
      continue;
    }
    parts.push(seg);
  }
  return parts.join('/');
}

function dirname(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

// ---------------------------------------------------------------------------
// 主流程

export interface PreprocessOptions {
  /** 额外的对象式宏（名字 → 值）。处理 shaders.properties 时用它传入已开启的布尔选项和数值选项。 */
  extraDefines?: Record<string, string>;
  /** 是否展开宏，默认 true。处理 shaders.properties 时设为 false：只求值条件、拼接 include，正文原样输出。 */
  expandMacros?: boolean;
}

interface Cond {
  /** 当前分支是否生效。 */
  active: boolean;
  /** 是否已有分支生效过。 */
  taken: boolean;
  /** 外层是否生效。 */
  parent: boolean;
  sawElse: boolean;
}

interface State {
  files: Record<string, string>;
  options: Record<string, string>;
  macros: Macros;
  expander: Expander;
  expand: boolean;
  out: string[];
  outLen: number;
  version?: string;
  extensions: string[];
  includes: number;
  cond: Cond[];
}

const active = (st: State): boolean => st.cond.length === 0 || (st.cond[st.cond.length - 1] as Cond).active;

function emit(st: State, text: string): void {
  st.outLen += text.length;
  if (st.outLen > MAX_PREPROCESSED_CHARS) throw new GlslError('too-large', `preprocessed source exceeds ${MAX_PREPROCESSED_CHARS} characters`);
  st.out.push(text);
}

function flush(st: State, pending: string[]): void {
  if (pending.length === 0) return;
  const text = `${pending.join('\n')}\n`;
  pending.length = 0;
  if (!st.expand) {
    emit(st, text);
    return;
  }
  const toks = st.expander.expand(tokenize(text));
  let s = '';
  for (const t of toks) s += t.v;
  emit(st, s);
}

/** 把一行里的注释换成空格，同时跟踪跨行的块注释。 */
function stripComments(line: string, inBlock: boolean): { code: string; inBlock: boolean } {
  let code = '';
  let i = 0;
  let block = inBlock;
  while (i < line.length) {
    if (block) {
      const e = line.indexOf('*/', i);
      if (e < 0) return { code, inBlock: true };
      block = false;
      i = e + 2;
      code += ' ';
      continue;
    }
    if (line.startsWith('//', i)) break;
    if (line.startsWith('/*', i)) {
      block = true;
      i += 2;
      continue;
    }
    code += line[i];
    i++;
  }
  return { code, inBlock: block };
}

function parseDefine(rest: string, file: string, line: number): [string, Macro] {
  const m = /^([A-Za-z_]\w*)(\([^)]*\))?(.*)$/s.exec(rest);
  if (!m) throw new GlslError('bad-directive', `bad #define ${rest}`, file, line);
  const [, name = '', params, body = ''] = m;
  const bodyToks = trimSpace(tokenize(body));
  if (params === undefined) return [name, { body: bodyToks }];
  const list = params
    .slice(1, -1)
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p !== '');
  if (list.some((p) => !/^[A-Za-z_]\w*$/.test(p))) throw new GlslError('bad-directive', `bad macro parameters ${params}`, file, line);
  return [name, { params: list, body: bodyToks }];
}

function processFile(st: State, path: string, depth: number): void {
  const raw = st.files[path];
  if (raw === undefined) throw new GlslError('include-missing', path);
  const text = applyOptions(raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\\+\n/g, ''), st.options);
  const lines = text.split('\n');
  const condBase = st.cond.length;
  const pending: string[] = [];
  let inBlock = false;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li] as string;
    const startBlock = inBlock;
    const scanned = stripComments(line, inBlock);
    inBlock = scanned.inBlock;
    if (startBlock || !/^\s*#/.test(scanned.code)) {
      if (active(st)) pending.push(line);
      continue;
    }
    // 指令行。指令后面开头的块注释一直吃到闭合为止，连同注释一起丢掉。
    while (inBlock && li + 1 < lines.length) {
      li++;
      inBlock = stripComments(lines[li] as string, true).inBlock;
    }
    flush(st, pending);
    const dm = /^\s*#\s*(\w*)\s*(.*)$/s.exec(scanned.code);
    const name = dm?.[1] ?? '';
    const rest = (dm?.[2] ?? '').trim();
    const lineNo = li + 1;
    const top = st.cond[st.cond.length - 1];
    switch (name) {
      case 'if':
      case 'ifdef':
      case 'ifndef': {
        const parent = active(st);
        let value = false;
        if (parent) {
          if (name === 'if') value = evalCondition(rest, st.macros, st.expander);
          else {
            const id = /^[A-Za-z_]\w*/.exec(rest)?.[0];
            if (!id) throw new GlslError('bad-directive', `#${name} without a name`, path, lineNo);
            value = isDefined(st.macros, id) === (name === 'ifdef');
          }
        }
        st.cond.push({ active: parent && value, taken: parent && value, parent, sawElse: false });
        continue;
      }
      case 'elif': {
        if (!top || st.cond.length <= condBase || top.sawElse) throw new GlslError('unbalanced', '#elif without #if', path, lineNo);
        if (top.parent && !top.taken) {
          top.active = evalCondition(rest, st.macros, st.expander);
          top.taken = top.active;
        } else top.active = false;
        continue;
      }
      case 'else': {
        if (!top || st.cond.length <= condBase || top.sawElse) throw new GlslError('unbalanced', '#else without #if', path, lineNo);
        top.sawElse = true;
        top.active = top.parent && !top.taken;
        top.taken = true;
        continue;
      }
      case 'endif': {
        if (!top || st.cond.length <= condBase) throw new GlslError('unbalanced', '#endif without #if', path, lineNo);
        st.cond.pop();
        continue;
      }
      default:
        break;
    }
    if (!active(st)) continue;
    switch (name) {
      case '':
        break;
      case 'define': {
        const [mname, macro] = parseDefine(rest, path, lineNo);
        setMacro(st.macros, mname, macro);
        break;
      }
      case 'undef': {
        const id = /^[A-Za-z_]\w*/.exec(rest)?.[0];
        if (id) st.macros.delete(id);
        break;
      }
      case 'include': {
        const im = /^["<]([^">]+)[">]/.exec(rest);
        if (!im) throw new GlslError('bad-directive', `bad #include ${rest}`, path, lineNo);
        const target = im[1] as string;
        const resolved = normalizePath(target.startsWith('/') ? target : `${dirname(path)}/${target}`);
        if (resolved === undefined) throw new GlslError('include-escape', target, path, lineNo);
        if (depth + 1 > MAX_INCLUDE_DEPTH) throw new GlslError('include-depth', `${resolved} (depth > ${MAX_INCLUDE_DEPTH})`, path, lineNo);
        if (++st.includes > MAX_INCLUDES) throw new GlslError('too-large', `more than ${MAX_INCLUDES} #include`, path, lineNo);
        if (st.files[resolved] === undefined) throw new GlslError('include-missing', resolved, path, lineNo);
        processFile(st, resolved, depth + 1);
        break;
      }
      case 'version': {
        if (st.version === undefined) {
          st.version = rest;
          const vm = /^(\d+)\s*(\w*)/.exec(rest);
          const v = Number(vm?.[1] ?? 110);
          st.macros.set('__VERSION__', macroFromValue(String(v)));
          const profile = vm?.[2] ?? '';
          if (profile === 'compatibility') st.macros.set('GL_compatibility_profile', macroFromValue('1'));
          else if (v >= 150) st.macros.set('GL_core_profile', macroFromValue('1'));
        }
        break;
      }
      case 'extension':
        if (!st.extensions.includes(rest)) st.extensions.push(rest);
        break;
      case 'error':
        throw new GlslError('error-directive', rest, path, lineNo);
      default:
        // #pragma、#line、#warning 和不认识的指令一律丢掉。
        break;
    }
  }
  flush(st, pending);
  if (st.cond.length !== condBase) throw new GlslError('unbalanced', 'missing #endif', path, lines.length);
}

/**
 * 预处理一个程序文件。
 * @param files 光影包里的文本文件，键是相对 `shaders/` 的路径（正斜杠）。
 * @param path 要处理的程序文件，例如 `gbuffers_terrain.fsh` 或 `world-1/composite.fsh`。
 * @param options 光影选项（名字 → 值，布尔选项用 'true' / 'false'），写回源码里对应的 `#define` 和 `const`。
 * @param mcVersion 游戏版本号，形如 12001（1.20.1），作为 MC_VERSION。
 */
export function preprocess(
  files: Record<string, string>,
  path: string,
  options: Record<string, string>,
  mcVersion: number,
  opts: PreprocessOptions = {},
): string {
  const macros: Macros = new Map();
  macros.set('__LINE__', macroFromValue('0'));
  macros.set('__FILE__', macroFromValue('0'));
  macros.set('__VERSION__', macroFromValue('110'));
  for (const [k, v] of Object.entries(standardMacros(mcVersion))) macros.set(k, macroFromValue(v));
  for (const [k, v] of Object.entries(opts.extraDefines ?? {})) setMacro(macros, k, macroFromValue(v));
  const st: State = {
    files,
    options,
    macros,
    expander: new Expander(macros),
    expand: opts.expandMacros !== false,
    out: [],
    outLen: 0,
    extensions: [],
    includes: 0,
    cond: [],
  };
  const start = normalizePath(path);
  if (start === undefined || files[start] === undefined) throw new GlslError('include-missing', path);
  processFile(st, start, 0);
  const head = [`#version ${st.version ?? '120'}`, ...st.extensions.map((e) => `#extension ${e}`)].join('\n');
  return `${head}\n${st.out.join('')}`;
}

// ---------------------------------------------------------------------------
// 不支援的光影包

export type UnsupportedKind = 'compute' | 'geometry' | 'tessellation';

export interface UnsupportedReason {
  kind: UnsupportedKind;
  /** 触发这一条的文件（相对 `shaders/`）。 */
  files: string[];
}

const KIND_BY_EXT: Record<string, UnsupportedKind> = {
  csh: 'compute',
  gsh: 'geometry',
  tcs: 'tessellation',
  tes: 'tessellation',
};

const KIND_TEXT: Record<UnsupportedKind, string> = {
  compute: '用到计算着色器（compute shader），WebGL2 没有',
  geometry: '用到几何着色器（geometry shader），WebGL2 没有',
  tessellation: '用到细分着色器（tessellation shader），WebGL2 没有',
};

/**
 * 按文件种类归类 WebGL2 跑不了的阶段：.csh 是计算、.gsh 是几何、.tcs / .tes 是细分。
 * 传入哪些文件由调用方决定：装载时 programs.ts 只传主世界实际生效的程序（文件夹优先级、program.*.enabled 都算过），
 * 其他维度、被关掉或被同名覆盖的程序不影响。
 * 源码里的 SSBO、image load/store 等写在条件分支里的用法要预处理后才知道，由 translate 在装载程序时报 `unsupported`。
 */
export function unsupportedReasons(files: Record<string, string> | readonly string[]): UnsupportedReason[] {
  const byKind = new Map<UnsupportedKind, string[]>();
  const names = (Array.isArray(files) ? files : Object.keys(files)) as readonly string[];
  for (const name of [...names].sort()) {
    const ext = /\.([A-Za-z]+)$/.exec(name)?.[1]?.toLowerCase();
    const kind = ext === undefined ? undefined : KIND_BY_EXT[ext];
    if (!kind) continue;
    const list = byKind.get(kind) ?? [];
    list.push(name);
    byKind.set(kind, list);
  }
  const order: UnsupportedKind[] = ['compute', 'geometry', 'tessellation'];
  return order.flatMap((kind) => {
    const list = byKind.get(kind);
    return list ? [{ kind, files: list }] : [];
  });
}

function describeReasons(reasons: UnsupportedReason[]): string | undefined {
  if (reasons.length === 0) return undefined;
  return reasons
    .map((r) => {
      const shown = r.files.slice(0, 3).join('、');
      return `${KIND_TEXT[r.kind]}：${shown}${r.files.length > 3 ? ` 等 ${r.files.length} 个文件` : ''}`;
    })
    .join('；');
}

/** unsupportedReasons 的文字版（中文，界面另按 kind 出英文）；能跑时是 undefined。 */
export function unsupported(files: Record<string, string> | readonly string[]): string | undefined {
  return describeReasons(unsupportedReasons(files));
}

/**
 * 装载时报告不支持的阶段。消息是给诊断区的中文说明；shaderIssue 是结构化字段（shaderIssueOf 解析），
 * code 取第一类原因（依次是 compute、geometry、tessellation），detail 按类列出全部文件。
 */
export function unsupportedError(reasons: UnsupportedReason[]): Error & { shaderIssue: { code: UnsupportedKind; detail: string } } {
  const first = reasons[0];
  if (!first) throw new Error('unsupportedError needs at least one reason');
  const detail = reasons.map((r) => `${r.kind}: ${r.files.join(', ')}`).join('; ').slice(0, 2048);
  return Object.assign(new Error(describeReasons(reasons)), { shaderIssue: { code: first.kind, detail } });
}
