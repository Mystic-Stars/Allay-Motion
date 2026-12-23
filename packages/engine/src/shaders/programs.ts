import type { ShaderLayer, ShaderPackData } from '@allay/template-sdk';
import { GlslError, preprocess, standardMacros, unsupportedError, unsupportedReasons } from './preprocess';
import { matchVaryings, retypeVaryings, translate, uniformDefaults } from './glsl';
import { outputs, targetNames } from './targets';
import { parseDirectives, parseLang, parseProperties, scanOptions, type ParsedShaderProperties } from './properties';

function macros(version: number) {
  return Object.fromEntries(Object.entries(standardMacros(version)).map(([name, value]) => [name, Number(value || 1)]));
}

/**
 * 选项面板用。阶段不支持、属性文件超限都不影响读出选项：不支持的原因在装载时由 prepare 报告。
 * lang 来自 lang/*.lang，外层键是小写的语言代码（en_us、zh_cn），内层是原样的键（option.X、value.X.Y、screen.X 等）。
 */
export function inspectShaderPack(data: ShaderPackData): Pick<ParsedShaderProperties, 'options' | 'profiles' | 'sliders' | 'screens'> & {
  lang: Record<string, Record<string, string>>;
} {
  const lang = parseLang(data.files);
  try {
    const { options, profiles, sliders, screens } = parseProperties(data.files, {}, data.mcVersion, macros(data.mcVersion));
    return { options, profiles, sliders, screens, lang };
  } catch {
    return { options: scanOptions(data.files), profiles: {}, sliders: [], screens: {}, lang };
  }
}

const fallback: Record<Exclude<ShaderLayer, 'overlay'>, string[]> = {
  basic: [], textured: ['basic'], skybasic: ['basic'], skytextured: ['textured', 'basic'],
  terrain: ['textured_lit', 'textured', 'basic'], entities: ['textured_lit', 'textured', 'basic'],
  block: ['terrain', 'textured_lit', 'textured', 'basic'], hand: ['textured_lit', 'textured', 'basic'],
  water: ['terrain', 'textured_lit', 'textured', 'basic'],
};
export function resolveLayer(layer: ShaderLayer, programs: Map<string, Program>) {
  if (layer !== 'overlay') for (const name of [layer, ...fallback[layer]]) {
    const pass = programs.get(`gbuffers_${name}`);
    if (pass) return pass;
  }
  return undefined;
}

export interface Program {
  name: string;
  targets: number[];
  constants: Record<string, string>;
  vertex: string;
  fragment: string;
  fullscreen: boolean;
  /** 片元程序写出的输出序号 */
  written?: ReadonlySet<number>;
  /** `uniform float x = 1.0;` 里写的默认值，包和引擎都没给值时生效。 */
  defaults?: Record<string, number[]>;
}
// 引擎的分层只会用到这些几何程序。描边线、天气、附魔光等没有对应的物体，不翻译也不编译。
const DRAWN = new Set(Object.entries(fallback).flatMap(([layer, rest]) => [layer, ...rest]).map((name) => `gbuffers_${name}`));

const DITHER = `
uniform highp float amOpacity;
const float am_bayer[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
void main(){ivec2 p=ivec2(gl_FragCoord.xy)%4; if(amOpacity<1.0&&amOpacity<(am_bayer[p.y*4+p.x]+0.5)/16.0)discard; amBody();}`;

// 光影加载器识别的格式名字不是 ES 关键字。保留常量声明给程序内的条件和引用使用。
function glslSource(source: string) {
  return source.replace(/(\bconst\s+int\s+(?:colortex\d+|shadowcolor\d+|gcolor|gdepth|gnormal|composite|gaux[1-4])Format\s*=\s*)[A-Z][A-Z0-9_]*(\s*;)/g, '$1 0$2');
}

function translateStage(source: string, file: string, stage: 'vertex' | 'fragment', fullscreen: boolean) {
  try {
    return translate(glslSource(source), stage, fullscreen);
  } catch (error) {
    // SSBO、image load/store 等只有在预处理后才知道是否用到。
    if (error instanceof GlslError && error.code === 'unsupported') {
      Object.assign(error, { shaderIssue: { code: 'unsupported', detail: `${file}: ${error.detail}`.slice(0, 2048) } });
    }
    throw error;
  }
}

// 每个通道只选一个目录，阶段诊断和实际编译共用这一选择。计算通道可以独立存在，_a…_z 跟随主通道开关。
function overworldPrograms(files: Record<string, string>, enabled: ParsedShaderProperties['enabled']) {
  const selected = new Map<string, { path: string; compute: string[] }>();
  for (const file of Object.keys(files).sort()) {
    const graphics = /^(world0\/)?(gbuffers_\w+|shadow|(?:deferred|composite|prepare|shadowcomp)\d*|final)\.fsh$/.exec(file);
    const compute = /^(world0\/)?((?:setup|begin|prepare|deferred|composite|shadowcomp)\d*|shadow|final)(_[a-z])?\.csh$/.exec(file);
    const match = graphics ?? compute;
    if (!match) continue;
    const name = match[2]!;
    const path = (match[1] ?? '') + name;
    if (!enabled(path) || (compute?.[3] && !enabled(path + compute[3]))) continue;
    // 排序后 world0/ 在根目录的同名程序后面，覆盖它的所有阶段。
    let pass = selected.get(name);
    if (pass?.path !== path) {
      pass = { path, compute: [] };
      selected.set(name, pass);
    }
    if (compute) pass.compute.push(file);
  }
  const paths = new Map<string, string>();
  const stages: string[] = [];
  for (const [name, { path, compute }] of selected) {
    stages.push(...compute);
    if (!Object.hasOwn(files, `${path}.fsh`) || (name.startsWith('gbuffers_') && !DRAWN.has(name))) continue;
    paths.set(name, `${path}.fsh`);
    for (const ext of ['gsh', 'tcs', 'tes']) {
      const file = `${path}.${ext}`;
      if (Object.hasOwn(files, file)) stages.push(file);
    }
  }
  if (stages.length) throw unsupportedError(unsupportedReasons(stages));
  return paths;
}

/** 有没有程序读到上一帧留下的内容：读一个 Clear=false 的缓冲，而这一帧里还没有写过它。 */
function readsHistory(programs: Map<string, Program>, flow: Record<'prepare' | 'deferred' | 'composite', Program[]>, constants: Record<string, string>, properties: Record<string, string>) {
  const written = new Set<number>();
  const geometry = [...programs.values()].filter((p) => p.name.startsWith('gbuffers_'));
  const final = programs.get('final');
  for (const step of [...flow.prepare.map((p) => [p]), geometry, ...flow.deferred.map((p) => [p]), ...flow.composite.map((p) => [p]), final ? [final] : []]) {
    const text = step.map((p) => p.vertex + p.fragment).join('\n');
    for (let i = 0; i < 16; i++) {
      if (written.has(i) || !targetNames(i).some((name) => constants[`${name}Clear`] === 'false')) continue;
      if (targetNames(i).some((name) => new RegExp(`\\buniform\\s[^;]*\\b${name}\\b`).test(text))) return true;
    }
    for (const p of step) {
      // 会丢弃像素或只画一角的全屏程序，没写到的地方还是上一帧。几何程序照旧算写过：没有物体的像素本来就不输出
      const scale = Number((properties[`scale.${p.name}`] ?? '1').trim().split(/\s+/)[0]);
      if (p.fullscreen && (/\bdiscard\b/.test(p.fragment) || scale < 1)) continue;
      for (const i of outputs(p)) written.add(i);
    }
  }
  return false;
}

export function prepare(data: ShaderPackData, options: Record<string, string>) {
  const { files, mcVersion } = data;
  const config = parseProperties(files, options, mcVersion, macros(mcVersion));
  const paths = overworldPrograms(files, config.enabled);
  const programs = new Map<string, Program>();
  const constants: Record<string, string> = Object.create(null);
  /** 不影响装载、但画面可能因此不同的问题 */
  const warnings: string[] = [];
  if (paths.size > 128) throw new Error('More than 128 shader programs');
  let length = 0;
  for (const [name, file] of paths) {
    const fullscreen = name !== 'shadow' && !name.startsWith('gbuffers_');
    const vertexPath = file.slice(0, -3) + 'vsh';
    const vert = preprocess(files, vertexPath, config.optionValues, mcVersion);
    const frag = preprocess(files, file, config.optionValues, mcVersion);
    length += vert.length + frag.length;
    if (length > 32 * 1024 * 1024) throw new Error('Expanded shader pack exceeds 32 Mi characters');
    const directives = parseDirectives((vert + '\n' + frag).replace(/^\s*#.*$/gm, ''));
    const report = (message: string) => { if (warnings.length < 20) warnings.push(`${name}: ${message}`); };
    if (directives.targets.some((n) => n < 0 || n > 15) || new Set(directives.targets).size !== directives.targets.length) throw new Error(`${name}: invalid RENDERTARGETS`);
    Object.assign(constants, directives.constants);
    let fragment = translateStage(frag, file, 'fragment', fullscreen);
    const vertex = matchVaryings(translateStage(vert, vertexPath, 'vertex', fullscreen), fragment);
    fragment = retypeVaryings(vertex, fragment);
    const alpha = config.properties[`alphaTest.${name}`]?.split(/\s+/);
    const output = /\bout\s+(?:(?:highp|mediump|lowp)\s+)?vec4\s+(\w+)/.exec(fragment)?.[1];
    if (alpha && alpha[0] !== 'off') {
      const op: Record<string, string> = { GREATER: '>', GEQUAL: '>=', LESS: '<', LEQUAL: '<=', EQUAL: '==', NOTEQUAL: '!=' };
      if (output && op[alpha[0]!] && Number.isFinite(Number(alpha[1]))) {
        fragment = fragment.replace(/\bvoid\s+main\s*\(/, 'void amMain(') + `\nvoid main(){amMain(); if(!(${output}.a ${op[alpha[0]!]} ${Number(alpha[1]).toFixed(8)})) discard;}`;
      }
    }
    if (!fullscreen) {
      if (!alpha && output) fragment = fragment.replace(/\bvoid\s+main\s*\(/, 'void amTested(') + `\nuniform highp float amAlphaRef;\nvoid main(){amTested(); if(${output}.a<=amAlphaRef)discard;}`;
      // 三维场景里物体的整体不透明度用 4 × 4 有序抖动表现，和引擎自己的灯光一致（lighting.ts）
      fragment = fragment.replace(/\bvoid\s+main\s*\(/, 'void amBody(') + DITHER;
    }
    programs.set(name, { ...directives, name, fullscreen, vertex, fragment, written: new Set([...fragment.matchAll(/layout\s*\(\s*location\s*=\s*(\d+)\s*\)\s*out\b/g)].map((m) => Number(m[1]))), defaults: { ...uniformDefaults(vert, report), ...uniformDefaults(frag, report) } });
  }
  if (!programs.size) throw new Error('No Overworld vertex/fragment programs');
  const post = (prefix: string) => [...programs.values()].filter((p) => p.name.startsWith(prefix))
    .sort((a, b) => Number(a.name.slice(prefix.length)) - Number(b.name.slice(prefix.length)));
  const flow = { prepare: post('prepare'), shadowcomp: post('shadowcomp'), deferred: post('deferred'), composite: post('composite') };
  return { config, programs, constants, warnings, history: readsHistory(programs, flow, constants, config.properties), ...flow };
}
export type Pack = ReturnType<typeof prepare>;
