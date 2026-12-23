// 改动之后没变的部分沿用原来的对象（docs/animation-editor.md 第 8 节）：界面和换算按对象身份判断“这一层变没变”，
// 改一层就只重算、重画这一层。前提是存进工程的文档不再原地修改，要改先复制（cloneJson）。
import { inlineKeys, MAX_ANIMATION_CHARS, type AnimationDoc, type Layer } from './schema';

/** 复制一份只含普通对象、数组和标量的数据；比 structuredClone 快一个数量级 */
export function cloneJson<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneJson) as T;
  if (typeof value !== 'object' || value === null) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = cloneJson(v);
  return out as T;
}

/** 内容和键的顺序都一样（顺序不同，写出来的文本就不同） */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameJson(x, b[i]));
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** next 里和 prev 一样的图层、参数表等换成 prev 的那个对象 */
export function shareWith(prev: AnimationDoc, next: AnimationDoc): AnimationDoc {
  const before = new Map(prev.layers.map((l) => [l.id, l]));
  const out: Record<string, unknown> = { ...next };
  for (const [k, v] of Object.entries(prev)) if (k !== 'layers' && sameJson(v, out[k])) out[k] = v;
  const layers = next.layers.map((l) => {
    const old = before.get(l.id);
    return old && sameJson(old, l) ? old : l;
  });
  out.layers = layers.length === prev.layers.length && layers.every((l, i) => l === prev.layers[i]) ? prev.layers : layers;
  return out as AnimationDoc;
}

const texts = new WeakMap<Layer, string>();

/** 和 serializeAnimation 逐字相同，但没变的图层沿用上次排好的文本。只给存进工程、不再原地改的文档用 */
export function serializeShared(doc: AnimationDoc): string {
  const pretty = (value: unknown, pad: string) => inlineKeys(JSON.stringify(value, null, 2)).replaceAll('\n', `\n${pad}`);
  const layer = (l: Layer) => {
    let text = texts.get(l);
    if (text === undefined) texts.set(l, (text = pretty(l, '    ')));
    return `    ${text}`;
  };
  const parts = Object.entries(doc).filter(([, v]) => v !== undefined).map(([k, v]) =>
    k === 'layers' && doc.layers.length > 0 ? `  "layers": [\n${doc.layers.map(layer).join(',\n')}\n  ]` : `  ${JSON.stringify(k)}: ${pretty(v, '  ')}`);
  const text = `{\n${parts.join(',\n')}\n}\n`;
  return text.length <= MAX_ANIMATION_CHARS ? text : JSON.stringify(doc);
}
