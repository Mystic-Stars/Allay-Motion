// 光影包的属性文件与选项：shaders.properties、block / item / entity.properties，
// 源码里的选项声明（#define、const），以及各 program 的 DRAWBUFFERS / RENDERTARGETS 和 const 常量。
//
// 约定：
// - files 的键是相对 shaders/ 的路径（用 /），值是文本。
// - 属性文件先按 OptiFine / Iris 的做法预处理（#if / #ifdef / #ifndef / #elif / #else / #endif / #define / #undef），
//   宏环境 = MC_VERSION + 调用方给的宏 + 选项的当前值（布尔选项开着才定义；数值选项定义成它的值）。
// - 其他以 # 或 ! 开头的行是注释。值可以用行尾的 \ 续行。
// - 方块 / 物品 / 实体 ID：同一个名字出现多次时取第一次（OptiFine 先到先得）。数字形式的旧 ID、标签（# / % 开头）跳过。
// - 自定义 uniform：variable.* 只在内部用，uniform.* 才输出；按依赖排序求值，循环依赖的项丢弃并写进 diagnostics。

import type { ShaderDimension } from '@allay/template-sdk';
import { compileExpression, evaluateCondition, type CompiledExpression, type ExpressionEnv, type ExpressionValue } from './expression';
import { TEMPORAL_OPTIONS } from './preprocess';

export interface ShaderOption {
  name: string;
  /** 可选值。布尔选项是 ['true', 'false'] */
  values: string[];
  defaultValue: string;
  description?: string;
  /** 来源：#define 布尔开关、#define 数值、const 声明 */
  kind?: 'toggle' | 'define' | 'const';
  /** 声明所在文件（相对 shaders/） */
  file?: string;
}

export interface ShaderIds {
  block: Map<string, number>;
  item: Map<string, number>;
  entity: Map<string, number>;
}

export interface ParsedShaderProperties {
  options: ShaderOption[];
  profiles: Record<string, Record<string, string>>;
  sliders: string[];
  /** 选项界面：键 '' 是主界面（screen = …），其余是 screen.<名字> */
  screens: Record<string, string[]>;
  /** 处理过条件后的 shaders.properties 键值（原样字符串） */
  properties: Record<string, string>;
  ids: ShaderIds;
  /** program.<名字>.enabled 的判定，没写就是 true。名字可带世界前缀（world-1/composite） */
  enabled: (program: string) => boolean;
  /** 按输入的内建 uniform 算出 uniform.* 的值 */
  uniforms: (input: ExpressionEnv) => ExpressionEnv;
  /** 当前选项的有效值（用户值不合法时回到默认值） */
  optionValues: Record<string, string>;
  /** 选项与版本组成的宏，GLSL 预处理可以直接用 */
  macros: ExpressionEnv;
  diagnostics: string[];
}

/** 上限：防止恶意属性文件拖垮主线程 */
export const PROPERTIES_LIMITS = {
  maxFileChars: 4 * 1024 * 1024,
  maxLines: 200_000,
  maxIfDepth: 64,
  maxProfileDepth: 16,
  maxCustomUniforms: 1024,
  maxOptions: 4096,
} as const;

const SOURCE_EXT = /\.(fsh|vsh|gsh|csh|tcs|tes|glsl|inc)$/i;

/** 没有原型的字典：属性文件里的 __proto__、constructor 之类的键不会碰到原型链 */
function dict<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

// ── 属性文本 ──────────────────────────────────────────

function logicalLines(text: string): string[] {
  if (text.length > PROPERTIES_LIMITS.maxFileChars) throw new Error('属性文件过大');
  const physical = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  if (physical.length > PROPERTIES_LIMITS.maxLines) throw new Error('属性文件行数过多');
  const out: string[] = [];
  let pending: string | null = null;
  for (const raw of physical) {
    const line: string = pending === null ? raw : pending + raw.replace(/^\s+/, '');
    const trailing = /(\\+)$/.exec(line);
    if (trailing && trailing[1]!.length % 2 === 1) {
      pending = line.slice(0, -1);
      continue;
    }
    pending = null;
    out.push(line);
  }
  if (pending !== null) out.push(pending);
  return out;
}

function macroValue(text: string | undefined): ExpressionValue {
  if (text === undefined || text.trim() === '') return 1;
  const t = text.trim();
  if (t === 'true') return true;
  if (t === 'false') return false;
  const n = Number(t.replace(/[fF]$/, ''));
  return Number.isFinite(n) ? n : 0;
}

function stripLineComment(s: string): string {
  const i = s.indexOf('//');
  return (i >= 0 ? s.slice(0, i) : s).replace(/\/\*.*?\*\//g, '').trim();
}

function safeCondition(expr: string, env: ExpressionEnv, where: string, diagnostics: string[]): boolean {
  try {
    return evaluateCondition(expr, env);
  } catch (e) {
    diagnostics.push(`${where}：条件“${expr}”无法求值（${(e as Error).message}），按假处理`);
    return false;
  }
}

/** 预处理并切成键值。env 会被 #define / #undef 修改 */
function parsePropertiesText(text: string, env: ExpressionEnv, file: string, diagnostics: string[]): [string, string][] {
  const entries: [string, string][] = [];
  // 每层：parentActive、当前分支是否生效、本组是否已有分支生效过
  const stack: { parent: boolean; active: boolean; taken: boolean }[] = [];
  const active = (): boolean => stack.length === 0 || stack[stack.length - 1]!.active;
  for (const line of logicalLines(text)) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    if (trimmed.startsWith('#')) {
      const m = /^#\s*(ifdef|ifndef|if|elif|else|endif|define|undef)\b(.*)$/.exec(trimmed);
      if (!m) continue;
      const directive = m[1]!;
      const rest = stripLineComment(m[2]!);
      if (directive === 'if' || directive === 'ifdef' || directive === 'ifndef') {
        if (stack.length >= PROPERTIES_LIMITS.maxIfDepth) throw new Error(`${file}：#if 嵌套过深`);
        const parent = active();
        let cond = false;
        if (parent) {
          if (directive === 'if') cond = safeCondition(rest, env, file, diagnostics);
          else {
            const name = rest.split(/\s+/)[0] ?? '';
            cond = Object.hasOwn(env, name) === (directive === 'ifdef');
          }
        }
        stack.push({ parent, active: parent && cond, taken: cond });
      } else if (directive === 'elif') {
        const top = stack[stack.length - 1];
        if (!top) {
          diagnostics.push(`${file}：多余的 #elif`);
          continue;
        }
        if (top.taken || !top.parent) top.active = false;
        else {
          const cond = safeCondition(rest, env, file, diagnostics);
          top.active = cond;
          top.taken = cond;
        }
      } else if (directive === 'else') {
        const top = stack[stack.length - 1];
        if (!top) {
          diagnostics.push(`${file}：多余的 #else`);
          continue;
        }
        top.active = top.parent && !top.taken;
        top.taken = true;
      } else if (directive === 'endif') {
        if (!stack.pop()) diagnostics.push(`${file}：多余的 #endif`);
      } else if (active()) {
        const dm = /^([A-Za-z_]\w*)\s*(.*)$/.exec(rest);
        if (!dm) continue;
        if (directive === 'define' && !TEMPORAL_OPTIONS.has(dm[1]!)) env[dm[1]!] = macroValue(dm[2]);
        else delete env[dm[1]!];
      }
      continue;
    }
    if (trimmed.startsWith('!') || !active()) continue;
    const eq = trimmed.indexOf('=');
    const colon = trimmed.indexOf(':');
    let sep = eq >= 0 ? eq : colon;
    let key: string;
    let value: string;
    if (sep >= 0) {
      key = trimmed.slice(0, sep).trim();
      value = trimmed.slice(sep + 1).trim();
    } else {
      sep = trimmed.search(/\s/);
      if (sep < 0) {
        key = trimmed;
        value = '';
      } else {
        key = trimmed.slice(0, sep);
        value = trimmed.slice(sep).trim();
      }
    }
    if (key) entries.push([key, value]);
  }
  if (stack.length > 0) diagnostics.push(`${file}：缺少 ${stack.length} 个 #endif`);
  return entries;
}

// ── 选项声明 ──────────────────────────────────────────

function parseValueList(comment: string): { values: string[]; description?: string } | null {
  const m = /\[([^\]]*)\]/.exec(comment);
  if (!m) return null;
  const values = m[1]!.trim().split(/\s+/).filter(Boolean);
  if (values.length === 0) return null;
  const description = (comment.slice(0, m.index) + comment.slice(m.index + m[0].length)).trim();
  return description ? { values, description } : { values };
}

/** 被 #ifdef / #ifndef / defined 引用过的名字（布尔开关只有被引用时才算选项） */
function referencedMacros(sources: [string, string][]): Set<string> {
  const out = new Set<string>();
  for (const [, text] of sources) {
    for (const m of text.matchAll(/#\s*if(?:n?def)\s+([A-Za-z_]\w*)/g)) out.add(m[1]!);
    for (const m of text.matchAll(/\bdefined\s*\(?\s*([A-Za-z_]\w*)/g)) out.add(m[1]!);
  }
  return out;
}

export function scanOptions(files: Record<string, string>): ShaderOption[] {
  const sources = Object.keys(files)
    .filter((k) => SOURCE_EXT.test(k))
    .sort()
    .map((k) => [k, files[k]!] as [string, string]);
  const referenced = referencedMacros(sources);
  // 有些布尔开关只在属性里选择程序，GLSL 内没有 #ifdef。
  const properties = files['shaders.properties'];
  if (properties) {
    for (const line of properties.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
      const expr = /^\s*(?:#\s*(?:ifn?def|if|elif)\b|program\.\S+?\.enabled\s*[=:])(.*)$/.exec(line)?.[1];
      if (expr) for (const name of stripLineComment(expr).match(/[A-Za-z_]\w*/g) ?? []) referenced.add(name);
    }
  }
  const seen = new Map<string, ShaderOption>();
  const ambiguous = new Set<string>();
  const add = (o: ShaderOption): void => {
    // 各处默认值不同的不是选项，是文件自己的开关（同一个名字，这个文件写了 #define，那个文件注释掉）
    if (seen.has(o.name) && seen.get(o.name)!.defaultValue !== o.defaultValue) { seen.delete(o.name); ambiguous.add(o.name); return; }
    if (ambiguous.has(o.name) || TEMPORAL_OPTIONS.has(o.name) || seen.has(o.name) || seen.size >= PROPERTIES_LIMITS.maxOptions) return;
    seen.set(o.name, o);
  };
  for (const [file, text] of sources) {
    const lines = text.split(/\r\n|\r|\n/);
    let previousIfndef: string | null = null;
    for (const line of lines) {
      const guard = /^\s*#\s*ifndef\s+([A-Za-z_]\w*)\s*$/.exec(line);
      const toggle = /^\s*(\/\/)?\s*#\s*define\s+([A-Za-z_]\w*)\s*(?:\/\/(.*))?$/.exec(line);
      const valued = /^\s*#\s*define\s+([A-Za-z_]\w*)\s+([^\s/]+)\s*\/\/(.*)$/.exec(line);
      const constValue = /^\s*const\s+(int|float)\s+([A-Za-z_]\w*)\s*=\s*([^;]+?)\s*;\s*\/\/(.*)$/.exec(line);
      const constBool = /^\s*const\s+bool\s+([A-Za-z_]\w*)\s*=\s*(true|false)\s*;\s*\/\/(.*)$/.exec(line);
      if (toggle) {
        const name = toggle[2]!;
        // 头文件保护（#ifndef X 紧跟 #define X）不是选项
        if (previousIfndef !== name && referenced.has(name)) {
          const description = toggle[3]?.trim();
          add({ name, values: ['true', 'false'], defaultValue: toggle[1] ? 'false' : 'true', kind: 'toggle', file, ...(description ? { description } : {}) });
        }
      } else if (valued) {
        const list = parseValueList(valued[3]!);
        if (list) {
          const defaultValue = valued[2]!;
          const values = list.values.includes(defaultValue) ? list.values : [defaultValue, ...list.values];
          add({ name: valued[1]!, values, defaultValue, kind: 'define', file, ...(list.description ? { description: list.description } : {}) });
        }
      } else if (constValue) {
        const list = parseValueList(constValue[4]!);
        if (list) {
          const defaultValue = constValue[3]!.trim();
          const values = list.values.includes(defaultValue) ? list.values : [defaultValue, ...list.values];
          add({ name: constValue[2]!, values, defaultValue, kind: 'const', file, ...(list.description ? { description: list.description } : {}) });
        }
      } else if (constBool) {
        const description = constBool[3]!.trim();
        add({ name: constBool[1]!, values: ['true', 'false'], defaultValue: constBool[2]!, kind: 'const', file, ...(description ? { description } : {}) });
      }
      previousIfndef = guard ? guard[1]! : line.trim() === '' ? previousIfndef : null;
    }
  }
  return [...seen.values()];
}

function effectiveValues(options: ShaderOption[], user: Record<string, string>): Record<string, string> {
  const out = dict<string>();
  for (const o of options) {
    const v = Object.hasOwn(user, o.name) ? user[o.name]! : undefined;
    out[o.name] = v !== undefined && o.values.includes(v) ? v : o.defaultValue;
  }
  return out;
}

function optionMacros(options: ShaderOption[], values: Record<string, string>): ExpressionEnv {
  const env = dict<ExpressionValue>();
  for (const o of options) {
    const v = values[o.name]!;
    if (o.kind === 'toggle') {
      if (v === 'true') env[o.name] = 1;
    } else if (o.kind === 'define') {
      env[o.name] = macroValue(v);
    }
  }
  return env;
}

// ── profile / screen ─────────────────────────────────

function resolveProfiles(properties: Record<string, string>, diagnostics: string[]): Record<string, Record<string, string>> {
  const raw = dict<string>();
  for (const [k, v] of Object.entries(properties)) {
    if (k.startsWith('profile.')) raw[k.slice('profile.'.length)] = v;
  }
  const resolved = dict<Record<string, string>>();
  const resolve = (name: string, depth: number, visiting: Set<string>): Record<string, string> => {
    if (resolved[name]) return resolved[name];
    const out = dict<string>();
    if (depth > PROPERTIES_LIMITS.maxProfileDepth || visiting.has(name)) {
      diagnostics.push(`profile.${name}：引用形成循环或过深，已忽略`);
      return out;
    }
    visiting.add(name);
    for (const token of (raw[name] ?? '').split(/\s+/).filter(Boolean)) {
      if (token.startsWith('profile:')) {
        Object.assign(out, resolve(token.slice('profile:'.length), depth + 1, visiting));
      } else if (token.startsWith('!')) {
        out[token.slice(1)] = 'false';
      } else {
        const m = /^([^:=]+)[:=](.*)$/.exec(token);
        if (m) out[m[1]!] = m[2]!;
        else out[token] = 'true';
      }
    }
    visiting.delete(name);
    for (const option of TEMPORAL_OPTIONS) delete out[option];
    resolved[name] = out;
    return out;
  };
  for (const name of Object.keys(raw)) resolve(name, 0, new Set());
  return resolved;
}

function parseScreens(properties: Record<string, string>): Record<string, string[]> {
  const screens = dict<string[]>();
  for (const [k, v] of Object.entries(properties)) {
    if (k !== 'screen' && !k.startsWith('screen.')) continue;
    if (k.endsWith('.columns')) continue;
    screens[k === 'screen' ? '' : k.slice('screen.'.length)] = v.split(/\s+/).filter((name) => name && !TEMPORAL_OPTIONS.has(name));
  }
  return screens;
}

// ── 语言文件 ─────────────────────────────────────────

const LANG_LIMITS = { maxLocales: 256, maxEntries: 20_000 } as const;

function unescapeLang(s: string): string {
  return s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, e: string) => {
    if (e.length === 5) return String.fromCharCode(parseInt(e.slice(1), 16));
    return e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e === 'f' ? '\f' : e;
  });
}

/**
 * lang/*.lang（OptiFine / Iris 的选项界面文字，Java properties 写法）。外层键是小写的语言代码（en_US.lang → en_us），
 * 内层是原样的键（option.X、option.X.comment、value.X.Y、screen.X、profile.X、prefix.X、suffix.X 等）。
 * # 和 ! 开头是注释；分隔符取第一个 = 或 :；支持行尾 \ 续行和 \uXXXX 等转义。同一语言有几个文件时按文件名排序后合并，后面的覆盖前面的。
 * 不在 lang/ 直接下层、语言代码不像样的文件不收；读不了的文件跳过。
 */
export function parseLang(files: Record<string, string>): Record<string, Record<string, string>> {
  const byLocale = new Map<string, Map<string, string>>();
  for (const path of Object.keys(files).sort()) {
    const m = /^lang\/([A-Za-z]{2,3}(?:_[A-Za-z0-9]{2,8})?)\.lang$/i.exec(path);
    if (!m) continue;
    const locale = m[1]!.toLowerCase();
    let entries = byLocale.get(locale);
    if (!entries) {
      if (byLocale.size >= LANG_LIMITS.maxLocales) continue;
      entries = new Map();
      byLocale.set(locale, entries);
    }
    let lines: string[];
    try {
      lines = logicalLines(files[path]!);
    } catch {
      continue;
    }
    for (const line of lines) {
      const text = line.replace(/^\s+/, '');
      if (text === '' || text.startsWith('#') || text.startsWith('!')) continue;
      const sep = text.search(/[=:]/);
      const key = unescapeLang((sep < 0 ? text : text.slice(0, sep)).trim());
      const value = sep < 0 ? '' : unescapeLang(text.slice(sep + 1).trim());
      if (key === '' || (!entries.has(key) && entries.size >= LANG_LIMITS.maxEntries)) continue;
      entries.set(key, value);
    }
  }
  // fromEntries 按数据属性写入，__proto__ 之类的键不会碰到原型链；结果能直接结构化克隆
  return Object.fromEntries([...byLocale].map(([locale, entries]) => [locale, Object.fromEntries(entries)]));
}

// ── ID 映射 ──────────────────────────────────────────

/** minecraft:wheat:age=7 / wheat:age=7 / stone → 规范化的键 */
export function normalizeIdEntry(entry: string): string | null {
  if (/^\d+(:\d+)?$/.test(entry) || entry.startsWith('#') || entry.startsWith('%')) return null;
  const parts = entry.split(':');
  const names = parts.filter((p) => !p.includes('='));
  const props = parts.filter((p) => p.includes('=')).sort();
  if (names.length === 0 || names.length > 2 || names.some((n) => n === '')) return null;
  const id = names.length === 1 ? `minecraft:${names[0]}` : `${names[0]}:${names[1]}`;
  return props.length ? `${id}:${props.join(':')}` : id;
}

function parseIdFile(text: string | undefined, prefix: string, env: ExpressionEnv, file: string, diagnostics: string[]): Map<string, number> {
  const map = new Map<string, number>();
  if (text === undefined) return map;
  for (const [key, value] of parsePropertiesText(text, Object.assign(dict<ExpressionValue>(), env), file, diagnostics)) {
    if (!key.startsWith(`${prefix}.`)) continue;
    const idText = key.slice(prefix.length + 1);
    if (!/^\d+$/.test(idText)) continue;
    const id = Number(idText);
    for (const token of value.split(/\s+/).filter(Boolean)) {
      const normalized = normalizeIdEntry(token);
      if (normalized && !map.has(normalized)) map.set(normalized, id);
    }
  }
  return map;
}

// ── 自定义 uniform ───────────────────────────────────

type UniformType = 'float' | 'int' | 'bool' | 'vec2' | 'vec3' | 'vec4';
interface CustomUniform {
  name: string;
  type: UniformType;
  output: boolean;
  expr: CompiledExpression;
}

function zeroOf(type: UniformType): ExpressionValue {
  if (type === 'bool') return false;
  if (type === 'vec2' || type === 'vec3' || type === 'vec4') return new Array<number>(Number(type[3])).fill(0);
  return 0;
}

function castTo(type: UniformType, v: ExpressionValue): ExpressionValue {
  if (type === 'bool') {
    if (Array.isArray(v)) throw new Error('bool 不能取向量');
    return typeof v === 'boolean' ? v : v !== 0;
  }
  if (type === 'float' || type === 'int') {
    if (Array.isArray(v)) throw new Error(`${type} 不能取向量`);
    const n = typeof v === 'boolean' ? (v ? 1 : 0) : v;
    return type === 'int' ? Math.trunc(n) : n;
  }
  const size = Number(type[3]);
  if (Array.isArray(v)) {
    if (v.length !== size) throw new Error(`${type} 需要 ${size} 个分量`);
    return v;
  }
  return new Array<number>(size).fill(typeof v === 'boolean' ? (v ? 1 : 0) : v);
}

function parseCustomUniforms(entries: [string, string][], diagnostics: string[]): CustomUniform[] {
  const declared: CustomUniform[] = [];
  for (const [key, value] of entries) {
    const m = /^(uniform|variable)\.(float|int|bool|vec2|vec3|vec4)\.([A-Za-z_]\w*)$/.exec(key);
    if (!m) continue;
    if (declared.length >= PROPERTIES_LIMITS.maxCustomUniforms) {
      diagnostics.push('自定义 uniform 过多，后面的已忽略');
      break;
    }
    try {
      // 光影常用自定义变量按 frameCounter 生成相机偏移，给依赖它的表达式和 GPU 都传零。
      const jitter = /^(?:previous|prev)?(?:taa_?(?:offset|jitter)|(?:camera|temporal)?_?jitter)(?:_?offset|_?[xy])?$/i.test(m[3]!);
      const expr = compileExpression(jitter ? '0' : value);
      const existing = declared.findIndex((u) => u.name === m[3]);
      const item: CustomUniform = { name: m[3]!, type: m[2] as UniformType, output: m[1] === 'uniform', expr };
      if (existing >= 0) declared[existing] = item;
      else declared.push(item);
    } catch (e) {
      diagnostics.push(`${key}：${(e as Error).message}`);
    }
  }
  // 按依赖排序（深度优先），循环依赖的项丢弃
  const byName = new Map(declared.map((u) => [u.name, u]));
  const state = new Map<string, 'visiting' | 'done' | 'bad'>();
  const ordered: CustomUniform[] = [];
  const visit = (u: CustomUniform): boolean => {
    const s = state.get(u.name);
    if (s === 'done') return true;
    if (s === 'bad' || s === 'visiting') return false;
    state.set(u.name, 'visiting');
    const label = `${u.output ? 'uniform' : 'variable'}.${u.type}.${u.name}`;
    for (const dep of u.expr.identifiers) {
      const d = byName.get(dep);
      if (!d) continue;
      if (d === u || !visit(d)) {
        state.set(u.name, 'bad');
        diagnostics.push(d === u ? `${label}：引用了自己，已丢弃` : `${label}：依赖形成循环或依赖无效，已丢弃`);
        return false;
      }
    }
    state.set(u.name, 'done');
    ordered.push(u);
    return true;
  };
  for (const u of declared) visit(u);
  return ordered;
}

// ── 入口 ─────────────────────────────────────────────

/**
 * 解析光影包的属性与选项。
 * @param files 相对 shaders/ 的文件文本
 * @param options 用户设定的选项值（不合法或没给的回到默认值）
 * @param mcVersion 例如 12001
 * @param macros 额外的宏（IS_IRIS、MC_GL_VERSION 等，由调用方和 GLSL 预处理保持一致）
 */
export function parseProperties(
  files: Record<string, string>,
  options: Record<string, string>,
  mcVersion: number,
  macros: ExpressionEnv = {},
): ParsedShaderProperties {
  const diagnostics: string[] = [];
  const declared = scanOptions(files);
  const optionValues = effectiveValues(declared, options);
  const env: ExpressionEnv = Object.assign(dict<ExpressionValue>(), macros, { MC_VERSION: mcVersion }, optionMacros(declared, optionValues));
  for (const name of TEMPORAL_OPTIONS) delete env[name];
  const baseEnv: ExpressionEnv = Object.assign(dict<ExpressionValue>(), env);

  const entries = files['shaders.properties'] === undefined ? [] : parsePropertiesText(files['shaders.properties'], env, 'shaders.properties', diagnostics);
  const properties = dict<string>();
  // 尺寸里可以写选项名（size.buffer.colortex1 = REFLECTION_RES REFLECTION_RES）
  const sized = /^(?:size\.buffer|image|bufferObject|scale)\./;
  for (const [k, v] of entries) properties[k] = sized.test(k) ? v.replace(/(?<![\w.])[A-Za-z_]\w*/g, (name) => typeof env[name] === 'number' ? String(optionValues[name] ?? env[name]) : name) : v;

  const ids: ShaderIds = {
    block: parseIdFile(files['block.properties'], 'block', baseEnv, 'block.properties', diagnostics),
    item: parseIdFile(files['item.properties'], 'item', baseEnv, 'item.properties', diagnostics),
    entity: parseIdFile(files['entity.properties'], 'entity', baseEnv, 'entity.properties', diagnostics),
  };

  const enabledCache = new Map<string, boolean>();
  const enabled = (program: string): boolean => {
    const cached = enabledCache.get(program);
    if (cached !== undefined) return cached;
    const keys = [`program.${program}.enabled`];
    const slash = program.lastIndexOf('/');
    if (slash >= 0) keys.push(`program.${program.slice(slash + 1)}.enabled`);
    const key = keys.find((k) => Object.hasOwn(properties, k));
    const result = key === undefined ? true : safeCondition(properties[key]!, env, key, diagnostics);
    enabledCache.set(program, result);
    return result;
  };

  const custom = parseCustomUniforms(entries, diagnostics);
  const broken = new Set<string>();
  const uniforms = (input: ExpressionEnv): ExpressionEnv => {
    const scope: ExpressionEnv = Object.assign(dict<ExpressionValue>(), input);
    const out = dict<ExpressionValue>();
    for (const u of custom) {
      let value: ExpressionValue;
      try {
        value = castTo(u.type, u.expr.evaluate(scope));
      } catch (error) {
        value = zeroOf(u.type);
        if (!broken.has(u.name)) diagnostics.push(`自定义变量 ${u.name} 算不出来，当作 0：${error instanceof Error ? error.message : String(error)}`);
        broken.add(u.name);
      }
      scope[u.name] = value;
      if (u.output) out[u.name] = value;
    }
    return out;
  };

  return {
    options: declared,
    profiles: resolveProfiles(properties, diagnostics),
    sliders: (properties['sliders'] ?? '').split(/\s+/).filter((name) => name && !TEMPORAL_OPTIONS.has(name)),
    screens: parseScreens(properties),
    properties,
    ids,
    enabled,
    uniforms,
    optionValues,
    macros: env,
    diagnostics,
  };
}

// ── 程序源码里的指令 ─────────────────────────────────

/**
 * 当前维度用哪个目录，结尾带斜杠，空串是根目录。dimension.properties 指定，没写就按三个常规目录找。
 * 选中的目录自成一套，不和根目录合并。
 */
export function dimensionFolder(files: Record<string, string>, macros: ExpressionEnv, dimension: ShaderDimension): string {
  const has = (folder: string) => Object.keys(files).some((file) => file.startsWith(`${folder}/`) && /^[^/]+\.(?:fsh|csh)$/.test(file.slice(folder.length + 1)));
  const text = files['dimension.properties'];
  const entries = text === undefined ? [] : parsePropertiesText(text, Object.assign(dict<ExpressionValue>(), macros), 'dimension.properties', []);
  const folders = entries.flatMap(([key, value]) => key.startsWith('dimension.') ? [{ folder: key.slice(10), ids: value.split(/\s+/) }] : []);
  const folder = folders.length
    ? (folders.find(({ ids }) => ids.includes(`minecraft:${dimension}`) || ids.includes(dimension)) ?? folders.find(({ ids }) => ids.includes('*')))?.folder
    : { overworld: 'world0', the_nether: 'world-1', the_end: 'world1' }[dimension];
  return folder && has(folder) ? `${folder}/` : '';
}

export function overworldFolder(files: Record<string, string>, macros: ExpressionEnv): string {
  return dimensionFolder(files, macros, 'overworld');
}

/** 按不在括号里的逗号切分 */
function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    else if (c === ',' && depth === 0) {
      out.push(s.slice(start, i));
      start = i + 1;
    }
  }
  out.push(s.slice(start));
  return out;
}

/**
 * 从已预处理的源码里取输出目标和全局 const 常量。
 * RENDERTARGETS 优先于 DRAWBUFFERS；同类出现多次取最后一个。都没有时 targets 是空数组，由渲染器按默认处理。
 * DRAWBUFFERS 每个字符一个缓冲，0–9 和 A–F（10–15）。常量只取全局作用域（花括号外）的声明，值是原样字符串。
 */
export function parseDirectives(source: string): { targets: number[]; constants: Record<string, string> } {
  let render: number[] | null = null;
  let draw: number[] | null = null;
  for (const m of source.matchAll(/RENDERTARGETS\s*:\s*([0-9\s,]+)/g)) {
    render = m[1]!
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 15);
  }
  for (const m of source.matchAll(/DRAWBUFFERS\s*:\s*([0-9A-Fa-f]+)/g)) {
    draw = [...m[1]!].map((c) => parseInt(c, 16));
  }

  // 去掉注释（保留换行）后按花括号深度找全局 const
  const code = source.replace(/\/\*[\s\S]*?\*\//g, (s) => s.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, '');
  const constants = dict<string>();
  // 缓冲格式的名字（RGBA16F 等）不是 GLSL，包多半把这些声明写在块注释里。照 Iris 按行认，注释里的同样有效。
  for (const [comment] of source.matchAll(/\/\*[\s\S]*?\*\//g)) for (const m of comment.matchAll(/^[ \t]*const[ \t]+(?:int|float|bool|vec4)[ \t]+(\w+)[ \t]*=[ \t]*([^;\n]+);/gm)) constants[m[1]!] = m[2]!.trim().replace(/\s+/g, ' ');
  let depth = 0;
  let start = 0;
  const flush = (end: number): void => {
    const stmt = code.slice(start, end).trim();
    const m = /^const\s+(?:(?:lowp|mediump|highp)\s+)?([A-Za-z_]\w*)\s+([\s\S]+)$/.exec(stmt);
    if (m) {
      for (const decl of splitTopLevel(m[2]!)) {
        const d = /^\s*([A-Za-z_]\w*)\s*=\s*([\s\S]+?)\s*$/.exec(decl);
        if (d) constants[d[1]!] = d[2]!.replace(/\s+/g, ' ');
      }
    }
  };
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '{') {
      depth++;
    } else if (c === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) start = i + 1;
    } else if (c === ';' && depth === 0) {
      flush(i);
      start = i + 1;
    } else if (c === '\n' && depth === 0 && /^\s*#/.test(code.slice(start, i))) {
      start = i + 1; // 预处理行不并入下一条语句
    }
  }
  // -40.0f、1024u 这样的后缀不是数字的一部分
  for (const [name, value] of Object.entries(constants)) if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?(?:l?f|u)$/i.test(value)) constants[name] = value.replace(/(?:lf|f|u)$/i, '');
  return { targets: render ?? draw ?? [], constants };
}
