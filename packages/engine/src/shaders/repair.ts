// NVIDIA 的桌面驱动把 min(1, 0.5)、clamp(整数, 0.0, 1.0) 这类混用整数和小数的内建函数调用当成有歧义而拒绝，
// GLSL 规范和别的驱动都接受（整数隐式转成小数）。报错里写了行号和每个参数的类型，照着补上显式转换再编译。

const AMBIGUOUS = /\b0\((\d+)\) : error C1101: ambiguous overloaded function reference "(\w+)\(([^)"]*)\)"/g;

/** 从 open 处的左括号起，找出各个参数的起止位置 */
function argumentsAt(text: string, open: number): [number, number][] | undefined {
  const out: [number, number][] = [];
  let depth = 0, start = open + 1;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (--depth) continue;
      out.push([start, i]);
      return out;
    } else if (c === ',' && depth === 1) { out.push([start, i]); start = i + 1; }
    else if (c === ';') return undefined;
  }
  return undefined;
}

/** 返回改过的源码；报错里没有能修的就返回 undefined */
export function repairOverloads(source: string, log: string): string | undefined {
  const edits = new Map<string, { at: number; end: number; type: string }>();
  let lines: number[] | undefined;
  for (const [, line, name, list] of log.matchAll(AMBIGUOUS)) {
    if (!lines) { lines = [0]; for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1)) lines.push(i + 1); }
    const types = list!.split(',').map((v) => v.trim());
    const scalar = types.some((t) => /^(?:float|vec\d)$/.test(t)) ? 'float' : types.some((t) => /^(?:uint|uvec\d)$/.test(t)) ? 'uint' : 'float';
    const from = lines[Number(line) - 1], to = lines[Number(line)] ?? source.length;
    if (from === undefined) continue;
    const call = new RegExp(`(?<![\\w.])${name}\\s*\\(`, 'g');
    call.lastIndex = from;
    for (let m = call.exec(source); m && m.index < to; m = call.exec(source)) {
      const args = argumentsAt(source, m.index + m[0].length - 1);
      if (args?.length !== types.length) continue;
      args.forEach(([at, end], i) => {
        const size = /^(?:int|uint|[iu]vec([234]))$/.exec(types[i]!);
        if (!size || types[i] === scalar) return;
        const type = size[1] ? `${scalar === 'uint' ? 'u' : ''}vec${size[1]}` : scalar;
        if (!source.slice(at, end).trim().startsWith(`${type}(`)) edits.set(`${at}`, { at, end, type });
      });
    }
  }
  if (!edits.size) return undefined;
  // 参数可以互相嵌套，按位置把开头和结尾分别插进去
  const marks = [...edits.values()].flatMap(({ at, end, type }) => [{ at, order: 1, span: end - at, text: `${type}(` }, { at: end, order: 0, span: end - at, text: ')' }]);
  marks.sort((a, b) => a.at - b.at || a.order - b.order || (a.order ? b.span - a.span : a.span - b.span));
  let out = '', last = 0;
  for (const { at, text } of marks) { out += source.slice(last, at) + text; last = at; }
  return out + source.slice(last);
}
