// 光影包里的安全表达式求值器：shaders.properties 的 uniform.* / variable.* / program.*.enabled，
// 以及 GLSL 预处理 #if 的条件。自己做词法、语法分析和求值，不用 eval / Function。
//
// 规则：
// - 数值一律是 JS 双精度；位运算先截成 32 位整数。比较和逻辑运算得到布尔值，布尔参与算术时按 1 / 0。
// - 向量是数字数组，四则运算和逐分量函数支持标量广播；`.x`、`.xy`、`.rgb` 这类分量访问可用。
// - 未知变量取 0；`defined X` / `defined(X)` 看环境里有没有这个名字。未知函数、语法错误、超过复杂度上限都抛 ExpressionError。
// - 没有循环和递归调用，求值次数受节点数上限约束。
// - 时间相关的 smooth() 直接返回目标值（画面必须是时间的纯函数，不能依赖上一帧），random() 拒绝。

import { BIOME_CLIMATES } from '@allay/assets';

export type ExpressionValue = number | boolean | number[];
export type ExpressionEnv = Record<string, ExpressionValue>;

export class ExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExpressionError';
  }
}

/** 复杂度上限 */
export const EXPRESSION_LIMITS = {
  maxLength: 65536,
  maxTokens: 16384,
  maxDepth: 64,
  maxNodes: 16384,
  maxArgs: 256,
  maxVector: 16,
} as const;

type Node =
  | { kind: 'num'; value: number }
  | { kind: 'bool'; value: boolean }
  | { kind: 'var'; name: string }
  | { kind: 'defined'; name: string }
  | { kind: 'unary'; op: string; arg: Node }
  | { kind: 'binary'; op: string; left: Node; right: Node }
  | { kind: 'ternary'; cond: Node; then: Node; else: Node }
  | { kind: 'call'; name: string; args: Node[] }
  | { kind: 'member'; object: Node; field: string }
  | { kind: 'element'; object: Node; column: number; row: number | null };

type Token = { type: 'num' | 'index'; value: number } | { type: 'id'; value: string } | { type: 'op'; value: string };

const NUMBER_RE = /^(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)[fFuUlL]*/;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*/;
const OPERATORS = ['<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '^^', '+', '-', '*', '/', '%', '<', '>', '!', '~', '&', '|', '^', '?', ':', '(', ')', ',', '.'];

function tokenize(src: string): Token[] {
  if (src.length > EXPRESSION_LIMITS.maxLength) throw new ExpressionError(`表达式过长（超过 ${EXPRESSION_LIMITS.maxLength} 个字符）`);
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const rest = src.slice(i);
    const num = NUMBER_RE.exec(rest);
    // 矩阵元素 gbufferProjection.1.1（列、行）：跟在名字或另一个下标后面的“.数字”是下标，不是小数
    const before = tokens[tokens.length - 1];
    const index = /^\.(\d+)/.exec(rest);
    if (index && (before?.type === 'id' || (before?.type === 'index' && /[\w.]/.test(src[i - 1] ?? '')))) {
      tokens.push({ type: 'index', value: Number(index[1]) });
      i += index[0].length;
    } else if (num && !(ch === '.' && !/^\.\d/.test(rest))) {
      const hex = /^0[xX]/.test(num[0]);
      const text = num[0].replace(hex ? /[uUlL]+$/ : /[fFuUlL]+$/, '');
      const value = hex ? parseInt(text.slice(2), 16) : Number(text);
      if (!Number.isFinite(value)) throw new ExpressionError(`无效的数字：${num[0]}`);
      tokens.push({ type: 'num', value });
      i += num[0].length;
    } else {
      const id = IDENT_RE.exec(rest);
      if (id) {
        tokens.push({ type: 'id', value: id[0] });
        i += id[0].length;
      } else {
        const op = OPERATORS.find((o) => rest.startsWith(o));
        if (!op) throw new ExpressionError(`无法识别的字符“${ch}”（位置 ${i}）`);
        tokens.push({ type: 'op', value: op });
        i += op.length;
      }
    }
    if (tokens.length > EXPRESSION_LIMITS.maxTokens) throw new ExpressionError('表达式过于复杂（记号过多）');
  }
  return tokens;
}

/** 二元运算的优先级（越大越紧），都是左结合 */
const BINARY_PRECEDENCE: Record<string, number> = {
  '||': 2,
  '^^': 3,
  '&&': 4,
  '|': 5,
  '^': 6,
  '&': 7,
  '==': 8,
  '!=': 8,
  '<': 9,
  '>': 9,
  '<=': 9,
  '>=': 9,
  '<<': 10,
  '>>': 10,
  '+': 11,
  '-': 11,
  '*': 12,
  '/': 12,
  '%': 12,
};

class Parser {
  private pos = 0;
  private nodes = 0;
  constructor(private readonly tokens: Token[]) {}

  parse(): Node {
    if (this.tokens.length === 0) throw new ExpressionError('表达式为空');
    const node = this.expression(0);
    const extra = this.tokens[this.pos];
    if (extra) throw new ExpressionError(`表达式末尾有多余内容“${String(extra.value)}”`);
    return node;
  }

  private node<T extends Node>(n: T): T {
    if (++this.nodes > EXPRESSION_LIMITS.maxNodes) throw new ExpressionError('表达式过于复杂（节点过多）');
    return n;
  }

  private peekOp(value: string): boolean {
    const t = this.tokens[this.pos];
    return t?.type === 'op' && t.value === value;
  }

  private expect(value: string): void {
    if (!this.peekOp(value)) {
      const t = this.tokens[this.pos];
      throw new ExpressionError(t ? `缺少“${value}”，遇到“${String(t.value)}”` : `缺少“${value}”`);
    }
    this.pos++;
  }

  private checkDepth(depth: number): void {
    if (depth > EXPRESSION_LIMITS.maxDepth) throw new ExpressionError('表达式嵌套过深');
  }

  private expression(depth: number): Node {
    this.checkDepth(depth);
    const cond = this.binary(depth + 1, 0);
    if (this.peekOp('?')) {
      this.pos++;
      const then = this.expression(depth + 1);
      this.expect(':');
      const otherwise = this.expression(depth + 1);
      return this.node({ kind: 'ternary', cond, then, else: otherwise });
    }
    return cond;
  }

  private binary(depth: number, minPrecedence: number): Node {
    this.checkDepth(depth);
    let left = this.unary(depth + 1);
    for (;;) {
      const t = this.tokens[this.pos];
      if (t?.type !== 'op') break;
      const prec = BINARY_PRECEDENCE[t.value];
      if (prec === undefined || prec <= minPrecedence) break;
      this.pos++;
      const right = this.binary(depth + 1, prec);
      left = this.node({ kind: 'binary', op: t.value, left, right });
    }
    return left;
  }

  private unary(depth: number): Node {
    this.checkDepth(depth);
    const t = this.tokens[this.pos];
    if (t?.type === 'op' && (t.value === '!' || t.value === '-' || t.value === '+' || t.value === '~')) {
      this.pos++;
      return this.node({ kind: 'unary', op: t.value, arg: this.unary(depth + 1) });
    }
    return this.postfix(depth + 1);
  }

  private postfix(depth: number): Node {
    let node = this.primary(depth);
    for (let at = this.tokens[this.pos]; at?.type === 'index' || this.peekOp('.'); at = this.tokens[this.pos]) {
      if (at?.type === 'index') {
        const row = this.tokens[this.pos + 1];
        this.pos += row?.type === 'index' ? 2 : 1;
        node = this.node({ kind: 'element', object: node, column: at.value, row: row?.type === 'index' ? row.value : null });
        continue;
      }
      this.pos++;
      const t = this.tokens[this.pos];
      if (t?.type !== 'id') throw new ExpressionError('“.”后面需要分量名');
      this.pos++;
      node = this.node({ kind: 'member', object: node, field: t.value });
    }
    return node;
  }

  private primary(depth: number): Node {
    this.checkDepth(depth);
    const t = this.tokens[this.pos];
    if (!t) throw new ExpressionError('表达式不完整');
    this.pos++;
    if (t.type === 'num') return this.node({ kind: 'num', value: t.value });
    if (t.type === 'op') {
      if (t.value === '(') {
        const inner = this.expression(depth + 1);
        this.expect(')');
        return inner;
      }
      throw new ExpressionError(`意外的“${t.value}”`);
    }
    if (t.type !== 'id') throw new ExpressionError(`意外的“.${t.value}”`);
    const name = t.value;
    if (name === 'true' || name === 'false') return this.node({ kind: 'bool', value: name === 'true' });
    if (name === 'defined') {
      const paren = this.peekOp('(');
      if (paren) this.pos++;
      const id = this.tokens[this.pos];
      if (id?.type !== 'id') throw new ExpressionError('defined 后面需要宏名');
      this.pos++;
      if (paren) this.expect(')');
      return this.node({ kind: 'defined', name: id.value });
    }
    if (this.peekOp('(')) {
      this.pos++;
      const args: Node[] = [];
      if (!this.peekOp(')')) {
        for (;;) {
          args.push(this.expression(depth + 1));
          if (args.length > EXPRESSION_LIMITS.maxArgs) throw new ExpressionError(`函数 ${name} 的参数过多`);
          if (this.peekOp(',')) {
            this.pos++;
            continue;
          }
          break;
        }
      }
      this.expect(')');
      if (!FUNCTION_NAMES.has(name)) throw new ExpressionError(`不支援的函数：${name}`);
      return this.node({ kind: 'call', name, args });
    }
    return this.node({ kind: 'var', name });
  }
}

// ── 求值 ──────────────────────────────────────────────

function num(v: ExpressionValue): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  throw new ExpressionError('这里需要标量，得到的是向量');
}

function truthy(v: ExpressionValue): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  throw new ExpressionError('条件需要标量，得到的是向量');
}

function int32(v: ExpressionValue): number {
  return Math.trunc(num(v)) | 0;
}

/** 逐分量运算，标量广播到向量 */
function zip(values: ExpressionValue[], fn: (...xs: number[]) => number): ExpressionValue {
  let size = -1;
  for (const v of values) {
    if (Array.isArray(v)) {
      if (size >= 0 && size !== v.length) throw new ExpressionError(`向量长度不一致（${size} 和 ${v.length}）`);
      size = v.length;
    }
  }
  if (size < 0) return fn(...values.map(num));
  const out: number[] = [];
  for (let i = 0; i < size; i++) out.push(fn(...values.map((v) => (Array.isArray(v) ? v[i]! : num(v)))));
  return out;
}

function asVector(v: ExpressionValue): number[] {
  return Array.isArray(v) ? v : [num(v)];
}

const SWIZZLE: Record<string, number> = { x: 0, y: 1, z: 2, w: 3, r: 0, g: 1, b: 2, a: 3, s: 0, t: 1, p: 2, q: 3 };

function member(v: ExpressionValue, field: string): ExpressionValue {
  if (!Array.isArray(v)) throw new ExpressionError(`标量没有分量 .${field}`);
  if (field.length > 4) throw new ExpressionError(`无效的分量 .${field}`);
  const picked = [...field].map((c) => {
    const i = SWIZZLE[c];
    if (i === undefined || i >= v.length) throw new ExpressionError(`无效的分量 .${field}`);
    return v[i]!;
  });
  return picked.length === 1 ? picked[0]! : picked;
}

function equal(a: ExpressionValue, b: ExpressionValue): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    const x = asVector(a);
    const y = asVector(b);
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }
  return num(a) === num(b);
}

const glslMod = (x: number, y: number): number => x - y * Math.floor(x / y);
const clamp = (x: number, lo: number, hi: number): number => Math.min(Math.max(x, lo), hi);

type Fn = (args: ExpressionValue[]) => ExpressionValue;

function arity(name: string, args: ExpressionValue[], min: number, max = min): void {
  if (args.length < min || args.length > max) {
    throw new ExpressionError(`函数 ${name} 需要 ${min === max ? min : `${min}–${max}`} 个参数，得到 ${args.length} 个`);
  }
}

function unaryMath(name: string, fn: (x: number) => number): Fn {
  return (args) => {
    arity(name, args, 1);
    return zip(args, fn);
  };
}

function binaryMath(name: string, fn: (x: number, y: number) => number): Fn {
  return (args) => {
    arity(name, args, 2);
    return zip(args, fn);
  };
}

function variadic(name: string, fn: (x: number, y: number) => number): Fn {
  return (args) => {
    arity(name, args, 2, EXPRESSION_LIMITS.maxArgs);
    return args.reduce((acc, v) => zip([acc, v], fn));
  };
}

function vecCtor(size: number): Fn {
  return (args) => {
    const flat = args.flatMap(asVector);
    if (flat.length === 1) return new Array<number>(size).fill(flat[0]!);
    if (flat.length < size) throw new ExpressionError(`vec${size} 的分量不够`);
    return flat.slice(0, size);
  };
}

const dot = (a: number[], b: number[]): number => {
  if (a.length !== b.length) throw new ExpressionError('向量长度不一致');
  return a.reduce((s, v, i) => s + v * b[i]!, 0);
};

/** 普通函数（参数先全部求值）。if / smooth 在 evalNode 里单独处理（惰性求值或忽略参数） */
const FUNCTIONS: Record<string, Fn> = {
  sin: unaryMath('sin', Math.sin),
  cos: unaryMath('cos', Math.cos),
  tan: unaryMath('tan', Math.tan),
  asin: unaryMath('asin', Math.asin),
  acos: unaryMath('acos', Math.acos),
  atan: (args) => {
    arity('atan', args, 1, 2);
    return args.length === 2 ? zip(args, Math.atan2) : zip(args, Math.atan);
  },
  atan2: binaryMath('atan2', Math.atan2),
  sinh: unaryMath('sinh', Math.sinh),
  cosh: unaryMath('cosh', Math.cosh),
  tanh: unaryMath('tanh', Math.tanh),
  exp: unaryMath('exp', Math.exp),
  exp2: unaryMath('exp2', (x) => 2 ** x),
  log: unaryMath('log', Math.log),
  log2: unaryMath('log2', Math.log2),
  sqrt: unaryMath('sqrt', Math.sqrt),
  inversesqrt: unaryMath('inversesqrt', (x) => 1 / Math.sqrt(x)),
  abs: unaryMath('abs', Math.abs),
  sign: unaryMath('sign', Math.sign),
  signum: unaryMath('signum', Math.sign),
  floor: unaryMath('floor', Math.floor),
  ceil: unaryMath('ceil', Math.ceil),
  round: unaryMath('round', Math.round),
  trunc: unaryMath('trunc', Math.trunc),
  fract: unaryMath('fract', (x) => x - Math.floor(x)),
  frac: unaryMath('frac', (x) => x - Math.floor(x)),
  radians: unaryMath('radians', (x) => (x * Math.PI) / 180),
  torad: unaryMath('torad', (x) => (x * Math.PI) / 180),
  degrees: unaryMath('degrees', (x) => (x * 180) / Math.PI),
  todeg: unaryMath('todeg', (x) => (x * 180) / Math.PI),
  pow: binaryMath('pow', Math.pow),
  mod: binaryMath('mod', glslMod),
  fmod: binaryMath('fmod', glslMod),
  step: binaryMath('step', (edge, x) => (x < edge ? 0 : 1)),
  min: variadic('min', Math.min),
  max: variadic('max', Math.max),
  clamp: (args) => {
    arity('clamp', args, 3);
    return zip(args, clamp);
  },
  mix: (args) => {
    arity('mix', args, 3);
    return zip(args, (a, b, t) => a + (b - a) * t);
  },
  smoothstep: (args) => {
    arity('smoothstep', args, 3);
    return zip(args, (e0, e1, x) => {
      const t = clamp((x - e0) / (e1 - e0), 0, 1);
      return t * t * (3 - 2 * t);
    });
  },
  between: (args) => {
    arity('between', args, 3);
    const x = num(args[0]!);
    return x >= num(args[1]!) && x <= num(args[2]!);
  },
  equals: (args) => {
    arity('equals', args, 3);
    return Math.abs(num(args[0]!) - num(args[1]!)) <= num(args[2]!);
  },
  in: (args) => {
    arity('in', args, 2, EXPRESSION_LIMITS.maxArgs);
    return args.slice(1).some((v) => equal(args[0]!, v));
  },
  vec2: vecCtor(2),
  vec3: vecCtor(3),
  vec4: vecCtor(4),
  length: (args) => {
    arity('length', args, 1);
    const v = asVector(args[0]!);
    return Math.sqrt(dot(v, v));
  },
  distance: (args) => {
    arity('distance', args, 2);
    const d = asVector(zip(args, (a, b) => a - b));
    return Math.sqrt(dot(d, d));
  },
  dot: (args) => {
    arity('dot', args, 2);
    return dot(asVector(args[0]!), asVector(args[1]!));
  },
  normalize: (args) => {
    arity('normalize', args, 1);
    const v = asVector(args[0]!);
    const len = Math.sqrt(dot(v, v));
    return Array.isArray(args[0]) ? v.map((x) => x / len) : Math.sign(v[0]!);
  },
  cross: (args) => {
    arity('cross', args, 2);
    const a = asVector(args[0]!);
    const b = asVector(args[1]!);
    if (a.length !== 3 || b.length !== 3) throw new ExpressionError('cross 需要两个 vec3');
    return [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  },
};

const FUNCTION_NAMES = new Set([...Object.keys(FUNCTIONS), 'if', 'smooth', 'random']);

// 常量编号与 frame.ts 的气候数据共用一份表。未识别的常量仍按 0。
const CONSTANTS: Record<string, number> = { pi: Math.PI, PI: Math.PI, PPT_NONE: 0, PPT_RAIN: 1, PPT_SNOW: 2 };
for (const [name, c] of Object.entries(BIOME_CLIMATES)) {
  CONSTANTS[`BIOME_${name.toUpperCase()}`] = c.id;
  CONSTANTS[`CAT_${c.cat}`] = c.category;
}

/** smooth([id,] value, [fadeUp, [fadeDown]]) 里目标值的位置 */
function smoothValueIndex(args: Node[]): number {
  if (args.length === 4) return 1;
  if ((args.length === 2 || args.length === 3) && args[0]!.kind === 'num' && args[1]!.kind !== 'num') return 1;
  return 0;
}

function evalNode(node: Node, env: ExpressionEnv): ExpressionValue {
  switch (node.kind) {
    case 'num':
    case 'bool':
      return node.value;
    case 'var': {
      if (Object.hasOwn(env, node.name)) return env[node.name]!;
      return Object.hasOwn(CONSTANTS, node.name) ? CONSTANTS[node.name]! : 0;
    }
    case 'defined':
      return Object.hasOwn(env, node.name);
    case 'member':
      return member(evalNode(node.object, env), node.field);
    case 'element': {
      const v = evalNode(node.object, env);
      const size = Array.isArray(v) && v.length === 16 ? 4 : Array.isArray(v) && v.length === 9 ? 3 : 0;
      if (size && node.row === null && node.column < size) return (v as number[]).slice(node.column * size, (node.column + 1) * size); // 整列
      const at = node.row === null ? node.column : size && node.column < size && node.row < size ? node.column * size + node.row : -1;
      if (!Array.isArray(v) || at < 0 || at >= v.length) throw new ExpressionError('矩阵下标越界');
      return v[at]!;
    }
    case 'unary': {
      const v = evalNode(node.arg, env);
      switch (node.op) {
        case '!':
          return !truthy(v);
        case '-':
          return zip([v], (x) => -x);
        case '+':
          return zip([v], (x) => x);
        default:
          return ~int32(v);
      }
    }
    case 'ternary':
      return truthy(evalNode(node.cond, env)) ? evalNode(node.then, env) : evalNode(node.else, env);
    case 'binary': {
      const { op } = node;
      if (op === '&&') return truthy(evalNode(node.left, env)) && truthy(evalNode(node.right, env));
      if (op === '||') return truthy(evalNode(node.left, env)) || truthy(evalNode(node.right, env));
      const a = evalNode(node.left, env);
      const b = evalNode(node.right, env);
      switch (op) {
        case '^^':
          return truthy(a) !== truthy(b);
        case '+':
          return zip([a, b], (x, y) => x + y);
        case '-':
          return zip([a, b], (x, y) => x - y);
        case '*':
          return zip([a, b], (x, y) => x * y);
        case '/':
          return zip([a, b], (x, y) => x / y);
        case '%':
          return zip([a, b], (x, y) => x % y);
        case '==':
          return equal(a, b);
        case '!=':
          return !equal(a, b);
        case '<':
          return num(a) < num(b);
        case '>':
          return num(a) > num(b);
        case '<=':
          return num(a) <= num(b);
        case '>=':
          return num(a) >= num(b);
        case '<<':
          return int32(a) << (int32(b) & 31);
        case '>>':
          return int32(a) >> (int32(b) & 31);
        case '&':
          return int32(a) & int32(b);
        case '|':
          return int32(a) | int32(b);
        case '^':
          return int32(a) ^ int32(b);
        default:
          throw new ExpressionError(`未知运算符 ${op}`);
      }
    }
    case 'call': {
      const { name, args } = node;
      if (name === 'if') {
        // if(cond, value, [cond2, value2, …], else)
        if (args.length < 3 || args.length % 2 === 0) throw new ExpressionError('if 需要 cond, value, …, else 形式的奇数个参数（至少 3 个）');
        for (let i = 0; i + 1 < args.length; i += 2) {
          if (truthy(evalNode(args[i]!, env))) return evalNode(args[i + 1]!, env);
        }
        return evalNode(args[args.length - 1]!, env);
      }
      if (name === 'smooth') {
        if (args.length < 1 || args.length > 4) throw new ExpressionError('smooth 需要 1–4 个参数');
        return evalNode(args[smoothValueIndex(args)]!, env);
      }
      if (name === 'random') throw new ExpressionError('random() 不是时间的纯函数，不支援');
      const result = FUNCTIONS[name]!(args.map((a) => evalNode(a, env)));
      if (Array.isArray(result) && result.length > EXPRESSION_LIMITS.maxVector) throw new ExpressionError('向量过长');
      return result;
    }
  }
}

function collectIdentifiers(node: Node, out: Set<string>): void {
  switch (node.kind) {
    case 'var':
    case 'defined':
      out.add(node.name);
      return;
    case 'member':
    case 'element':
      collectIdentifiers(node.object, out);
      return;
    case 'unary':
      collectIdentifiers(node.arg, out);
      return;
    case 'binary':
      collectIdentifiers(node.left, out);
      collectIdentifiers(node.right, out);
      return;
    case 'ternary':
      collectIdentifiers(node.cond, out);
      collectIdentifiers(node.then, out);
      collectIdentifiers(node.else, out);
      return;
    case 'call':
      for (const a of node.args) collectIdentifiers(a, out);
      return;
    default:
      return;
  }
}

export interface CompiledExpression {
  readonly source: string;
  /** 表达式引用的变量名（不含函数名） */
  readonly identifiers: ReadonlySet<string>;
  evaluate(env: ExpressionEnv): ExpressionValue;
}

/** 编译一次、多次求值（每帧算自定义 uniform 时用这个） */
export function compileExpression(source: string): CompiledExpression {
  const ast = new Parser(tokenize(source)).parse();
  const identifiers = new Set<string>();
  collectIdentifiers(ast, identifiers);
  return {
    source,
    identifiers,
    evaluate: (env) => evalNode(ast, env),
  };
}

const CACHE_LIMIT = 512;
const cache = new Map<string, CompiledExpression>();

/** 求值一个表达式。非法表达式抛 ExpressionError，未知变量取 0 */
export function evaluate(expression: string, env: ExpressionEnv): ExpressionValue {
  let compiled = cache.get(expression);
  if (!compiled) {
    compiled = compileExpression(expression);
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(expression, compiled);
  }
  return compiled.evaluate(env);
}

/** 按条件的真假求值（#if、program.*.enabled 用） */
export function evaluateCondition(expression: string, env: ExpressionEnv): boolean {
  return truthy(evaluate(expression, env));
}
