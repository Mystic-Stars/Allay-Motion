// 属性链接的算式（docs/animation-editor.md 6.16）：自己拆词、解析、求值，不经过 eval 或 Function。编辑器和 Worker 共用这一份。
// 能写的只有数、t、pi、输入的名字、加减乘除、括号和下面表里的函数。
export const FORMULA_MAX = { chars: 500, nodes: 200, depth: 32, inputs: 8, reads: 1000 };

/** 函数名 → [最少几个参数, 最多几个, 怎么算]。最后一个参数 bad 报告除以零 */
const FORMULA_CALLS = new Map([
  ['sin', [1, 1, (a) => Math.sin(a)]],
  ['cos', [1, 1, (a) => Math.cos(a)]],
  ['tan', [1, 1, (a) => Math.tan(a)]],
  ['abs', [1, 1, (a) => Math.abs(a)]],
  ['sign', [1, 1, (a) => Math.sign(a)]],
  ['sqrt', [1, 1, (a) => Math.sqrt(a)]],
  ['floor', [1, 1, (a) => Math.floor(a)]],
  ['ceil', [1, 1, (a) => Math.ceil(a)]],
  ['round', [1, 1, (a) => Math.round(a)]],
  ['fract', [1, 1, (a) => a - Math.floor(a)]],
  ['pow', [2, 2, (a, b, bad) => (a === 0 && b < 0 ? bad() : Math.pow(a, b))]],
  ['mod', [2, 2, (a, b, bad) => (b === 0 ? bad() : a - b * Math.floor(a / b))]],
  ['min', [2, 8, (...v) => Math.min(...v.slice(0, -1))]],
  ['max', [2, 8, (...v) => Math.max(...v.slice(0, -1))]],
  ['clamp', [3, 3, (v, a, b) => Math.min(Math.max(a, b), Math.max(Math.min(a, b), v))]],
  ['lerp', [3, 3, (a, b, k) => a + (b - a) * k]],
  // 把 a 到 b 换成 c 到 d；超出的部分照比例延伸，要停住就再套 clamp
  ['remap', [5, 5, (v, a, b, c, d, bad) => (a === b ? bad() : c + ((v - a) / (b - a)) * (d - c))]],
]);
export const FORMULA_NAMES = [...FORMULA_CALLS.keys(), 'delay'];

/** 能当输入名字的：字母开头，字母和数字，不和函数、t、pi 重名 */
export function isInputName(name) {
  return /^[a-zA-Z][a-zA-Z0-9]{0,15}$/.test(name) && !FORMULA_CALLS.has(name) && !['t', 'pi', 'delay'].includes(name);
}

/**
 * 解析。inputs 是能用的输入名字。
 * 成功给 { ok: true, root, reads }，reads 是每个输入用了几次；失败给 { ok: false, code, at, token }，at 是第几个字符（从 0 数）。
 */
export function parseFormula(text, inputs) {
  const fail = (code, at, token = '') => {
    throw { formula: { ok: false, code, at, token: token.slice(0, 32) } };
  };
  const known = new Set(inputs);
  const reads = new Map();
  let tokens = [];
  let i = 0;
  let nodes = 0;
  const node = (n) => {
    if (++nodes > FORMULA_MAX.nodes) fail('complex', 0);
    return n;
  };
  const peek = () => tokens[i];
  const eat = (v) => {
    const k = peek();
    if (k.v !== v || k.kind !== 'op') fail(k.kind === 'end' ? 'end' : 'syntax', k.at, k.v);
    i++;
  };
  /** 不含输入和 t 的部分现在就能算：除数恒为零时直接报错 */
  const still = (n) => n.still && evalFormula(n, 0, () => 0) === 0;
  function sum(depth) {
    let a = product(depth);
    while (peek().kind === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = tokens[i++].v;
      const b = product(depth);
      a = node({ k: op, a, b, still: a.still && b.still });
    }
    return a;
  }
  function product(depth) {
    let a = unary(depth);
    while (peek().kind === 'op' && (peek().v === '*' || peek().v === '/')) {
      const op = tokens[i++];
      const b = unary(depth);
      if (op.v === '/' && still(b)) fail('zero', op.at);
      a = node({ k: op.v, a, b, still: a.still && b.still });
    }
    return a;
  }
  function unary(depth) {
    let minus = false;
    while (peek().kind === 'op' && (peek().v === '-' || peek().v === '+')) if (tokens[i++].v === '-') minus = !minus;
    const a = atom(depth);
    return minus ? node({ k: 'neg', a, still: a.still }) : a;
  }
  function atom(depth) {
    const k = tokens[i];
    if (depth > FORMULA_MAX.depth) fail('complex', k.at);
    if (k.kind === 'end') fail('end', k.at);
    if (k.kind === 'number') {
      i++;
      return node({ k: 'number', v: Number(k.v), still: true });
    }
    if (k.kind === 'op') {
      eat('(');
      const inner = sum(depth + 1);
      eat(')');
      return inner;
    }
    i++;
    const call = peek().kind === 'op' && peek().v === '(';
    if (!call) {
      if (k.v === 't') return node({ k: 't', still: false });
      if (k.v === 'pi') return node({ k: 'number', v: Math.PI, still: true });
      if (!known.has(k.v)) fail(FORMULA_CALLS.has(k.v) || k.v === 'delay' ? 'args' : 'name', k.at, k.v);
      reads.set(k.v, (reads.get(k.v) ?? 0) + 1);
      return node({ k: 'input', name: k.v, still: false });
    }
    const spec = k.v === 'delay' ? [2, 2] : FORMULA_CALLS.get(k.v);
    if (!spec) fail('call', k.at, k.v);
    eat('(');
    const args = [];
    if (!(peek().kind === 'op' && peek().v === ')')) {
      args.push(sum(depth + 1));
      while (peek().kind === 'op' && peek().v === ',') {
        i++;
        args.push(sum(depth + 1));
      }
    }
    eat(')');
    if (args.length < spec[0] || args.length > spec[1]) fail('args', k.at, k.v);
    if (k.v === 'delay') {
      if (args[0].k !== 'input') fail('delay', k.at, k.v);
      return node({ k: 'delay', name: args[0].name, by: args[1], still: false });
    }
    const out = node({ k: 'call', fn: spec[2], args, still: args.every((a) => a.still) });
    if (out.still) evalFormula(out, 0, () => 0, (problem) => problem === 'zero' && fail('zero', k.at, k.v));
    return out;
  }
  try {
    if (text.length > FORMULA_MAX.chars) fail('long', FORMULA_MAX.chars);
    if (text.trim() === '') fail('empty', 0);
    tokens = formulaTokens(text, fail);
    const root = sum(0);
    if (peek().kind !== 'end') fail('syntax', peek().at, peek().v);
    return { ok: true, root, reads };
  } catch (e) {
    if (e && e.formula) return e.formula;
    throw e;
  }
}

function formulaTokens(text, fail) {
  const out = [];
  const token = /\s*(?:(\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([a-zA-Z][a-zA-Z0-9]*)|([-+*/(),]))/y;
  let at = 0;
  while (text.slice(at).trim() !== '') {
    token.lastIndex = at;
    const m = token.exec(text);
    if (!m) {
      const skip = at + (text.slice(at).length - text.slice(at).trimStart().length);
      fail('char', skip, String.fromCodePoint(text.codePointAt(skip)));
    }
    const v = m[1] ?? m[2] ?? m[3];
    out.push({ kind: m[1] ? 'number' : m[2] ? 'word' : 'op', v, at: token.lastIndex - v.length });
    at = token.lastIndex;
  }
  out.push({ kind: 'end', v: '', at: text.length });
  return out;
}

/** 求值。t 是秒；read(名字, 几秒以前) 取输入；算不出时给 NaN，并用 problem 报告 'zero'（除以零）或 'number'（没有结果，例如负数开方） */
export function evalFormula(root, t, read, problem) {
  let zero = false;
  const bad = () => {
    zero = true;
    return NaN;
  };
  const go = (n) => {
    switch (n.k) {
      case 'number':
        return n.v;
      case 't':
        return t;
      case 'input':
        return read(n.name, 0);
      case 'delay': {
        const by = go(n.by);
        return Number.isFinite(by) ? read(n.name, by) : NaN;
      }
      case 'neg':
        return -go(n.a);
      case '+':
        return go(n.a) + go(n.b);
      case '-':
        return go(n.a) - go(n.b);
      case '*':
        return go(n.a) * go(n.b);
      case '/': {
        const b = go(n.b);
        return b === 0 ? bad() : go(n.a) / b;
      }
      default:
        return n.fn(...n.args.map(go), bad);
    }
  };
  const v = go(root);
  if (Number.isFinite(v)) return v;
  if (problem) problem(zero ? 'zero' : 'number');
  return NaN;
}
