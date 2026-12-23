// Molang 数值表达式的受限求值（docs/model-editor.md 3.4）：模型动作的关键帧里能写表达式。
// 自己解析成语法树再求值，不用 eval / Function。只认数字、运算符、math.* 和动画时间；没有变量、赋值、循环。
// 结果只由动画时间决定：随机函数、游戏里的状态（query.*、variable.*）都不支持，按 0 算并记进 unsupported。

export const MAX_MOLANG_LENGTH = 1024;
const MAX_DEPTH = 32;
const MAX_NODES = 512;

export interface MolangExpression {
  /** time 是动画时间（秒）。结果总是有限数 */
  evaluate(time: number): number;
  /** 不随时间变时的值 */
  readonly constant: number | null;
  /** 没法支持、当成 0 的名字 */
  readonly unsupported: readonly string[];
}

export class MolangError extends Error {}

type Node = (time: number) => number;

const RAD = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const wrap180 = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180;

/** 参数个数固定；三角函数用角度 */
const FUNCTIONS: Readonly<Record<string, readonly [arity: number, fn: (...a: number[]) => number]>> = {
  abs: [1, (a) => Math.abs(a!)],
  acos: [1, (a) => Math.acos(a!) / RAD],
  asin: [1, (a) => Math.asin(a!) / RAD],
  atan: [1, (a) => Math.atan(a!) / RAD],
  atan2: [2, (a, b) => Math.atan2(a!, b!) / RAD],
  ceil: [1, (a) => Math.ceil(a!)],
  clamp: [3, (v, a, b) => clamp(v!, a!, b!)],
  cos: [1, (a) => Math.cos(a! * RAD)],
  exp: [1, (a) => Math.exp(a!)],
  floor: [1, (a) => Math.floor(a!)],
  hermite_blend: [1, (a) => a! * a! * (3 - 2 * a!)],
  lerp: [3, (a, b, k) => a! + (b! - a!) * k!],
  lerprotate: [3, (a, b, k) => a! + wrap180(b! - a!) * k!],
  ln: [1, (a) => Math.log(a!)],
  max: [2, (a, b) => Math.max(a!, b!)],
  min: [2, (a, b) => Math.min(a!, b!)],
  min_angle: [1, (a) => wrap180(a!)],
  mod: [2, (a, b) => a! % b!],
  pow: [2, (a, b) => a! ** b!],
  round: [1, (a) => Math.round(a!)],
  sin: [1, (a) => Math.sin(a! * RAD)],
  sqrt: [1, (a) => Math.sqrt(a!)],
  trunc: [1, (a) => Math.trunc(a!)],
};

const TIME_NAMES = new Set(['query.anim_time', 'q.anim_time', 'query.life_time', 'q.life_time']);
const TOKEN = /\s*(?:(\d+(?:\.\d*)?|\.\d+)f?|([a-z_][a-z0-9_.]*)|(\?\?|&&|\|\||[=!<>]=|[-+*/!<>?:(),]))/iy;

type Token = { kind: 'number'; value: number } | { kind: 'name' | 'op'; value: string };

function tokenize(source: string): Token[] {
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  const end = source.trimEnd().length;
  while (TOKEN.lastIndex < end) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(source);
    if (!m) throw new MolangError(`unexpected "${source.slice(at).trim().slice(0, 12)}"`);
    if (m[1] !== undefined) out.push({ kind: 'number', value: Number(m[1]) });
    else if (m[2] !== undefined) out.push({ kind: 'name', value: m[2].toLowerCase() });
    else out.push({ kind: 'op', value: m[3]! });
  }
  return out;
}

const BINARY: readonly (readonly [op: string, fn: (a: number, b: number) => number][])[] = [
  [['||', (a, b) => Number(a !== 0 || b !== 0)]],
  [['&&', (a, b) => Number(a !== 0 && b !== 0)]],
  [['==', (a, b) => Number(a === b)], ['!=', (a, b) => Number(a !== b)]],
  [['<', (a, b) => Number(a < b)], ['<=', (a, b) => Number(a <= b)], ['>', (a, b) => Number(a > b)], ['>=', (a, b) => Number(a >= b)]],
  [['+', (a, b) => a + b], ['-', (a, b) => a - b]],
  [['*', (a, b) => a * b], ['/', (a, b) => (b === 0 ? 0 : a / b)]],
];

class Parser {
  private at = 0;
  private nodes = 0;
  timed = false;
  readonly unsupported = new Set<string>();

  constructor(private readonly tokens: readonly Token[]) {}

  parse(): Node {
    const node = this.ternary(0);
    if (this.at < this.tokens.length) throw new MolangError(`unexpected "${this.tokens[this.at]!.value}"`);
    return node;
  }

  private take(op: string): boolean {
    const t = this.tokens[this.at];
    if (t?.kind !== 'op' || t.value !== op) return false;
    this.at++;
    return true;
  }

  private expect(op: string): void {
    if (!this.take(op)) throw new MolangError(`expected "${op}"`);
  }

  private enter(depth: number): void {
    if (depth > MAX_DEPTH || ++this.nodes > MAX_NODES) throw new MolangError('expression is too complex');
  }

  private ternary(depth: number): Node {
    this.enter(depth);
    const test = this.binary(0, depth + 1);
    if (!this.take('?')) return test;
    const yes = this.ternary(depth + 1);
    const no = this.take(':') ? this.ternary(depth + 1) : () => 0;
    return (t) => (test(t) !== 0 ? yes(t) : no(t));
  }

  private binary(level: number, depth: number): Node {
    const ops = BINARY[level];
    if (!ops) return this.unary(depth);
    let left = this.binary(level + 1, depth);
    for (;;) {
      const op = ops.find(([name]) => this.take(name));
      if (!op) return left;
      this.enter(depth);
      const a = left;
      const b = this.binary(level + 1, depth);
      const fn = op[1];
      left = (t) => fn(a(t), b(t));
    }
  }

  private unary(depth: number): Node {
    this.enter(depth);
    if (this.take('-')) {
      const a = this.unary(depth + 1);
      return (t) => -a(t);
    }
    if (this.take('+')) return this.unary(depth + 1);
    if (this.take('!')) {
      const a = this.unary(depth + 1);
      return (t) => Number(a(t) === 0);
    }
    if (this.take('(')) {
      const inner = this.ternary(depth + 1);
      this.expect(')');
      return inner;
    }
    const token = this.tokens[this.at++];
    if (!token || token.kind === 'op') throw new MolangError(token ? `unexpected "${token.value}"` : 'unexpected end');
    if (token.kind === 'number') return () => token.value;
    return this.name(token.value, depth);
  }

  private name(name: string, depth: number): Node {
    const args: Node[] = [];
    const call = this.take('(');
    if (call && !this.take(')')) {
      do args.push(this.ternary(depth + 1));
      while (this.take(','));
      this.expect(')');
    }
    if (!call && TIME_NAMES.has(name)) {
      this.timed = true;
      return (t) => t;
    }
    if (name === 'math.pi') return () => Math.PI;
    if (!call && name === 'true') return () => 1;
    if (!call && name === 'false') return () => 0;
    const key = name.startsWith('math.') ? name.slice(5) : '';
    const entry = Object.hasOwn(FUNCTIONS, key) ? FUNCTIONS[key]! : null;
    if (!call || !entry) {
      this.unsupported.add(name.slice(0, 64));
      return () => 0;
    }
    const [arity, fn] = entry;
    if (args.length !== arity) throw new MolangError(`${name} needs ${arity} argument(s)`);
    return (t) => fn(...args.map((a) => a(t)));
  }
}

const finite = (v: number) => (Number.isFinite(v) ? v : 0);

/** 解析一条表达式。写法不对时抛 MolangError；空的是 0；可以写成 `return …;` */
export function compileMolang(source: string | number): MolangExpression {
  if (typeof source === 'number') {
    const value = finite(source);
    return { evaluate: () => value, constant: value, unsupported: [] };
  }
  if (source.length > MAX_MOLANG_LENGTH) throw new MolangError('expression is too long');
  const text = source.trim().replace(/;+$/, '').replace(/^return\s+/i, '');
  if (text === '') return { evaluate: () => 0, constant: 0, unsupported: [] };
  const parser = new Parser(tokenize(text));
  const root = parser.parse();
  const constant = parser.timed ? null : finite(root(0));
  return { evaluate: constant === null ? (t) => finite(root(t)) : () => constant, constant, unsupported: [...parser.unsupported] };
}
