// 动画文档交给外部客户端之前，把只在这台电脑上有意义的编号换成占位；写回时再换回来，用户原来的值不丢。
// 哪些位置是引用、哪些是普通文字从 schema 里看：能写任意文字的字段（图层名、文字内容、标记名……）原样进出，
// 只能写编号的字段才换。不按图层类型写死，新的图层类型加进 schema 就生效；schema 不认识的位置按引用处理。
import { FILE_REF_RE, USER_FONT_RE, USER_TEXTURE_RE } from '@allay/template-sdk';
import { TemplateParamStringSchema } from './template-layer';
import { z } from 'zod';

/** 本机图片、模板包图片、导入的字体和音效、皮肤库、视频库（内容的 SHA-256）和模型库的编号。用户的结构和字体写法相同，见 refKind */
const KINDS: readonly [kind: string, match: (v: string) => boolean][] = [
  ['image', (v) => FILE_REF_RE.test(v) || v.startsWith('asset:')],
  ['texture', (v) => USER_TEXTURE_RE.test(v)],
  ['font', (v) => USER_FONT_RE.test(v)],
  ['sound', (v) => v.startsWith('allay_user:')],
  ['media', (v) => /^[0-9a-f]{64}$/.test(v)],
];
const PLACEHOLDER = /^local:[a-z]+-[1-9][0-9]*$/;
/** 用户原来的编号恰好长得像占位（命名空间叫 local 的资源包）：也换掉，写回时才分得清 */
const kindOf = (v: string) => KINDS.find(([, match]) => match(v))?.[0] ?? (PLACEHOLDER.test(v) ? 'id' : undefined);

export interface RefIssue {
  path: string;
  message: string;
}

/** 拆掉可选、缺省值、联合这些包装，得到这个位置可能的几种 schema */
function unwrap(schema: z.core.$ZodType): z.core.$ZodType[] {
  const { def } = (schema as z.core.$ZodTypes)._zod;
  switch (def.type) {
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'nonoptional':
    case 'readonly':
    case 'catch':
      return unwrap(def.innerType);
    case 'union':
      return def.options.flatMap(unwrap);
    case 'lazy':
      return unwrap(def.getter());
    case 'pipe':
      return [def.in, def.out].flatMap(unwrap);
    default:
      return [schema];
  }
}

/** 值里写着的字面量（type、source……）和这个对象 schema 对得上；没写的不管，局部修改也能用 */
function matches(shape: Readonly<Record<string, z.core.$ZodType>>, value: Readonly<Record<string, unknown>>): boolean {
  return Object.entries(shape).every(([k, s]) => {
    const { def } = (s as z.core.$ZodTypes)._zod;
    return def.type !== 'literal' || value[k] === undefined || def.values.includes(value[k] as never);
  });
}

function childSchemas(schemas: readonly z.core.$ZodType[], key: string | number, value: object): z.core.$ZodType[] {
  return schemas.flatMap((schema) => {
    const { def } = (schema as z.core.$ZodTypes)._zod;
    if (def.type === 'array') return Array.isArray(value) ? unwrap(def.element) : [];
    if (def.type === 'tuple') return Array.isArray(value) ? [def.items[Number(key)] ?? def.rest].flatMap((s) => (s ? unwrap(s) : [])) : [];
    if (Array.isArray(value)) return [];
    if (def.type === 'record') return unwrap(def.valueType);
    if (def.type !== 'object' || !Object.hasOwn(def.shape, key) || !matches(def.shape, value as Record<string, unknown>)) return [];
    return unwrap(def.shape[key]!);
  });
}

const accepts = (schemas: readonly z.core.$ZodType[], v: string) => schemas.some((s) => (s as z.core.$ZodTypes)._zod.def.type === 'string' && z.safeParse(s, v).success);
/** 任何编号都不会是这一个字符，收得下它的就是普通文字 */
// 模板参数既能写普通文字，又能写贴图、声音等本机引用。即使外部客户端省略或伪造类型，也必须遮住引用。
const isText = (schemas: readonly z.core.$ZodType[]) => !schemas.includes(TemplateParamStringSchema) && accepts(schemas, '?');

/** 导入的字体和用户的结构都是 user:<哈希>，看这个位置收什么：游戏里的结构只有 minecraft 命名空间，字体哪个都行 */
const refKind = (kind: string, schemas: readonly z.core.$ZodType[]) => (kind === 'font' && accepts(schemas, 'minecraft:a/b') && !accepts(schemas, 'pack:a/b') ? 'structure' : kind);

/** 对每个只能写编号的位置上的字符串调用 fn；kind 是占位里写的种类 */
function walk(value: unknown, schemas: readonly z.core.$ZodType[], path: string, fn: (v: string, path: string, kind: string) => string): unknown {
  if (typeof value === 'string') {
    const kind = kindOf(value);
    return kind && !isText(schemas) ? fn(value, path, refKind(kind, schemas)) : value;
  }
  if (typeof value !== 'object' || value === null) return value;
  const at = (k: string | number) => (path ? `${path}.${k}` : String(k));
  if (Array.isArray(value)) return value.map((v, i) => walk(v, childSchemas(schemas, i, value), at(i), fn));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, childSchemas(schemas, k, value), at(k), fn)]));
}

/** 一条动画的占位表。同一个值总是同一个占位 */
export class LocalRefs {
  private readonly names = new Map<string, string>();
  private readonly values = new Map<string, string>();
  private readonly counts = new Map<string, number>();

  /** schema 是 value 的格式（整份文档或其中一块） */
  hide<T>(value: T, schema: z.core.$ZodType): T {
    return walk(value, unwrap(schema), '', (v, _path, kind) => {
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
  restore<T>(value: T, schema: z.core.$ZodType, base = ''): { value: T; issues: RefIssue[] } {
    const issues: RefIssue[] = [];
    const out = walk(value, unwrap(schema), base, (v, path) => {
      if (PLACEHOLDER.test(v)) {
        const original = this.values.get(v);
        if (original === undefined) issues.push({ path, message: `unknown placeholder "${v}"` });
        return original ?? v;
      }
      issues.push({ path, message: 'local files, imported fonts, sounds, skins, models and structures can only be chosen by the user in the app' });
      return v;
    }) as T;
    return { value: out, issues };
  }
}
