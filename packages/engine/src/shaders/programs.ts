import type { ShaderDimension, ShaderLayer, ShaderPackData } from '@allay/template-sdk';
import { GlslError, preprocess, standardMacros, unsupportedError, unsupportedReasons } from './preprocess';
import { desktopStage, type DesktopStage, linkVaryings } from './desktop';
import { matchVaryings, retypeVaryings, translate, uniformDefaults } from './glsl';
import { outputs, targetNames } from './targets';
import { dimensionFolder, parseDirectives, parseLang, parseProperties, scanOptions, type ParsedShaderProperties } from './properties';

/** 独立进程里的 OpenGL 4.6 多出来的能力。包据此选择带计算着色器、体素光照的分支。 */
const NATIVE_MACROS: Record<string, string> = {
  MC_GL_VERSION: '460', MC_GLSL_VERSION: '460', MAX_COLOR_BUFFERS: '16',
  ...Object.fromEntries(['SEPARATE_HARDWARE_SAMPLERS', 'PER_BUFFER_BLENDING', 'COMPUTE_SHADERS', 'TESSELLATION_SHADERS', 'SSBO', 'CUSTOM_IMAGES', 'HIGHER_SHADOWCOLOR', 'REVERSED_CULLING', 'BLOCK_EMISSION_ATTRIBUTE'].map((name) => [`IRIS_FEATURE_${name}`, ''])),
};
/** 原生驱动各有各的脾气，包按厂商绕开，所以这一路报真实的厂商。WebGL2 那一路一律是“其他”。 */
function driverMacros({ vendor, renderer }: Driver): Record<string, string> {
  const pick = (text: string, table: [RegExp, string][]) => table.find(([start]) => start.test(text))?.[1] ?? 'OTHER';
  const brand = pick(vendor, [[/^ati/i, 'ATI'], [/^intel/i, 'INTEL'], [/^nvidia/i, 'NVIDIA'], [/^amd/i, 'AMD'], [/^x\.org/i, 'XORG']]);
  const card = pick(renderer, [[/^(?:amd|ati|radeon)/i, 'RADEON'], [/^gallium/i, 'GALLIUM'], [/^intel/i, 'INTEL'], [/^(?:geforce|nvidia)/i, 'GEFORCE'], [/^(?:quadro|nvs)/i, 'QUADRO'], [/^mesa/i, 'MESA']]);
  return { [`MC_GL_VENDOR_${brand}`]: '', [`MC_GL_RENDERER_${card}`]: '' };
}
export interface Driver { vendor: string; renderer: string }
function macros(version: number, extra: Record<string, string> = {}) {
  return Object.fromEntries(Object.entries({ ...standardMacros(version), ...extra }).map(([name, value]) => [name, Number(value || 1)]));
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
/** cut：材质有没有透明裁剪。包可以给实心和镂空的方块各写一个程序 */
export function resolveLayer(layer: ShaderLayer, programs: Map<string, Program>, cut = false) {
  if (layer !== 'overlay') for (const name of [...(layer === 'terrain' ? [cut ? 'terrain_cutout' : 'terrain_solid'] : []), layer, ...fallback[layer]]) {
    const pass = programs.get(`gbuffers_${name}`);
    if (pass) return pass;
  }
  return undefined;
}

const SHADOW_KIND: Partial<Record<ShaderLayer, string>> = { water: 'water', entities: 'entities', hand: 'entities', block: 'block' };
export function resolveShadow(layer: ShaderLayer, programs: Map<string, Program>, cut = false) {
  return programs.get(`shadow_${SHADOW_KIND[layer] ?? (cut ? 'cutout' : 'solid')}`) ?? programs.get('shadow');
}

export interface Program {
  name: string;
  targets: number[];
  constants: Record<string, string>;
  vertex: string;
  fragment: string;
  fullscreen: boolean;
  /** 以下只在独立进程的 OpenGL 里有 */
  geometry?: string;
  tessControl?: string;
  tessEval?: string;
  /** 这一步先跑的计算程序 */
  compute?: ComputeProgram[];
  /** 只有计算程序、没有顶点和片元 */
  computeOnly?: boolean;
  /** 片元程序写出的输出序号 */
  written?: ReadonlySet<number>;
  /** `uniform float x = 1.0;` 里写的默认值，包和引擎都没给值时生效。 */
  defaults?: Record<string, number[]>;
}
export interface ComputeProgram {
  name: string;
  source: string;
  /** 固定的工作组数 */
  groups?: number[];
  /** 或者按画面尺寸的比例算 */
  render?: number[];
}
// 引擎的分层只会用到这些几何程序。描边线、天气、附魔光等没有对应的物体，不翻译也不编译。
const DRAWN = new Set([...Object.entries(fallback).flatMap(([layer, rest]) => [layer, ...rest]), 'terrain_solid', 'terrain_cutout'].map((name) => `gbuffers_${name}`));

/** 程序真正写的输出序号。声明了却没用到的会被驱动去掉，WebGL2 不许它还开着绘制缓冲。 */
function writtenOutputs(fragment: string) {
  const out = new Set<number>();
  for (const [, location, name] of fragment.matchAll(/layout\s*\(\s*location\s*=\s*(\d+)\s*\)\s*out\s+(?:\w+\s+)*?(\w+)\s*(?:\[[^\]]*\]\s*)?;/g)) {
    if ([...fragment.matchAll(new RegExp(`\\b${name}\\b`, 'g'))].length > 1) out.add(Number(location));
  }
  return out;
}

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
function dimensionPrograms(files: Record<string, string>, folder: string, enabled: ParsedShaderProperties['enabled'], native: boolean) {
  const selected = new Map<string, { path: string; compute: string[] }>();
  for (const file of Object.keys(files).sort()) {
    if (!file.startsWith(folder)) continue;
    const entry = file.slice(folder.length);
    const graphics = /^(gbuffers_\w+|shadow(?:_(?:solid|cutout|water|entities|block))?|(?:deferred|composite|prepare|shadowcomp)\d*|final)\.fsh$/.exec(entry);
    const compute = /^((?:setup|begin|prepare|deferred|composite|shadowcomp)\d*|shadow|final)(_[a-z])?\.csh$/.exec(entry);
    const match = graphics ?? compute;
    if (!match) continue;
    const name = match[1]!;
    const path = folder + name;
    if (!enabled(path) || (compute?.[2] && !enabled(path + compute[2]))) continue;
    let pass = selected.get(name);
    if (!pass) {
      pass = { path, compute: [] };
      selected.set(name, pass);
    }
    if (compute) pass.compute.push(file);
  }
  if (native) return new Map([...selected].filter(([name, { path, compute }]) => compute.length || (Object.hasOwn(files, `${path}.fsh`) && (!name.startsWith('gbuffers_') || DRAWN.has(name)))));
  const paths = new Map<string, { path: string; compute: string[] }>();
  const stages: string[] = [];
  for (const [name, { path, compute }] of selected) {
    stages.push(...compute);
    if (!Object.hasOwn(files, `${path}.fsh`) || (name.startsWith('gbuffers_') && !DRAWN.has(name))) continue;
    paths.set(name, { path, compute: [] });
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

const vector = (value: string | undefined) => value?.match(/\d*\.?\d+(?=\s*[,)])/g)?.map(Number);
/**
 * BSL 和由它改出来的包，自动曝光每帧只向目标走固定的百分之几，和 frameTime 无关，要上百帧才稳定。
 * 每个输出帧都从空的历史开始，预热时让它走快些（amAdapt），出图那一遍为 0，照包自己的速度。
 */
const ADAPT = /\bmix\(\s*tempExposure\s*,\s*sqrt\(\s*exposure\s*\)\s*,([^,()]+)\)/;
const adaptFast = (source: string) => ADAPT.test(source)
  ? source.replace(ADAPT, 'mix(tempExposure, sqrt(exposure), max(float($1), amAdapt))').replace(/\bvoid\s+main\s*\(/, 'uniform float amAdapt;\n$&')
  : source;
const comparison = (spec: string | undefined) => {
  if (!spec) return undefined;
  const [op, value] = spec.split(/\s+/);
  const symbols: Record<string, string> = { GREATER: '>', GEQUAL: '>=', LESS: '<', LEQUAL: '<=', EQUAL: '==', NOTEQUAL: '!=' };
  return symbols[op!] && Number.isFinite(Number(value)) ? `${symbols[op!]} ${Number(value).toFixed(8)}` : false;
};

/** native：给独立进程里的 OpenGL 4.6 准备，源码不转成 ES。 */
export function prepare(data: ShaderPackData, options: Record<string, string>, native: Driver | boolean = false, dimension: ShaderDimension = 'overworld') {
  const { files, mcVersion } = data;
  const extra: Record<string, string> = native ? { ...NATIVE_MACROS, ...driverMacros(native === true ? { vendor: '', renderer: '' } : native) } : { MC_GL_VENDOR_OTHER: '', MC_GL_RENDERER_OTHER: '' };
  const config = parseProperties(files, options, mcVersion, macros(mcVersion, extra));
  const paths = dimensionPrograms(files, dimensionFolder(files, config.macros, dimension), config.enabled, !!native);
  const programs = new Map<string, Program>();
  const constants: Record<string, string> = Object.create(null);
  /** 不影响装载、但画面可能因此不同的问题 */
  const warnings: string[] = [];
  if (paths.size > 128) throw new Error('More than 128 shader programs');
  let length = 0;
  const expand = (file: string) => {
    const source = adaptFast(preprocess(files, file, config.optionValues, mcVersion, { extraDefines: extra }));
    length += source.length;
    if (length > 32 * 1024 * 1024) throw new Error('Expanded shader pack exceeds 32 Mi characters');
    return source;
  };
  for (const [name, { path, compute }] of paths) {
    const fullscreen = !/^(?:shadow$|shadow_|gbuffers_)/.test(name);
    const vertexPath = `${path}.vsh`, file = `${path}.fsh`;
    if (native) {
      const program = desktopProgram(name, path, compute, fullscreen, files, expand, config.properties);
      Object.assign(constants, program.constants);
      programs.set(name, program);
      continue;
    }
    const vert = expand(vertexPath);
    const frag = expand(file);
    const directives = parseDirectives((vert + '\n' + frag).replace(/^\s*#.*$/gm, ''));
    const report = (message: string) => { if (warnings.length < 20) warnings.push(`${name}: ${message}`); };
    if (directives.targets.some((n) => n < 0 || n > 15) || new Set(directives.targets).size !== directives.targets.length) throw new Error(`${name}: invalid RENDERTARGETS`);
    Object.assign(constants, directives.constants);
    let fragment = translateStage(frag, file, 'fragment', fullscreen);
    const vertex = matchVaryings(translateStage(vert, vertexPath, 'vertex', fullscreen), fragment);
    fragment = retypeVaryings(vertex, fragment);
    const alpha = config.properties[`alphaTest.${name}`]?.split(/\s+/);
    // 加载器只给 gl_FragColor / gl_FragData 这种写法补裁剪，自己声明输出的包自己裁
    const output = /\bout vec4 (am_FragData0);/.exec(fragment)?.[1];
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
    programs.set(name, { ...directives, name, fullscreen, vertex, fragment, written: writtenOutputs(fragment), defaults: { ...uniformDefaults(vert, report), ...uniformDefaults(frag, report) } });
  }
  if (!programs.size) throw new Error(`No ${dimension} vertex/fragment programs`);
  const post = (prefix: string) => [...programs.values()].filter((p) => p.name.startsWith(prefix))
    .sort((a, b) => Number(a.name.slice(prefix.length)) - Number(b.name.slice(prefix.length)));
  const flow = { setup: post('setup'), begin: post('begin'), prepare: post('prepare'), shadowcomp: post('shadowcomp'), deferred: post('deferred'), composite: post('composite') };
  return { config, programs, constants, warnings, dimension, native: !!native, history: !!native || readsHistory(programs, flow, constants, config.properties), ...flow };
}
export type Pack = ReturnType<typeof prepare>;

/** 桌面 OpenGL 的一步：可以带几何、细分程序，前面可以有几个计算程序，也可以只有计算程序。 */
function desktopProgram(name: string, path: string, compute: string[], fullscreen: boolean, files: Record<string, string>, expand: (file: string) => string, properties: Record<string, string>): Program {
  const constants: Record<string, string> = Object.create(null);
  const clean = (source: string) => source.replace(/^\s*#.*$/gm, '');
  const stage = (ext: string, kind: DesktopStage) => {
    const file = `${path}.${ext}`;
    if (!Object.hasOwn(files, file)) return undefined;
    const source = expand(file);
    try { return { source, text: desktopStage(glslSource(source), kind, { fullscreen, alpha: comparison(properties[`alphaTest.${name}`]) }) }; }
    catch (error) { throw new Error(`${file}: ${String(error)}`, { cause: error }); }
  };
  const programs = compute.map((file): ComputeProgram => {
    const source = expand(file);
    const { constants: own } = parseDirectives(clean(source));
    Object.assign(constants, own);
    return { name: file, source: desktopStage(glslSource(source), 'compute', { fullscreen: true }), groups: vector(own.workGroups), render: vector(own.workGroupsRender) };
  });
  const fragment = stage('fsh', 'fragment');
  const base = { name, constants, fullscreen, compute: programs };
  if (!fragment) return { ...base, targets: [], vertex: '', fragment: '', computeOnly: true };
  const vertex = stage('vsh', 'vertex');
  if (!vertex) throw new GlslError('include-missing', `${path}.vsh`);
  const geometry = stage('gsh', 'geometry')?.text, tessControl = stage('tcs', 'tessControl')?.text, tessEval = stage('tes', 'tessEval')?.text;
  // 中间没有别的阶段时，两头的 varying 照加载器的做法对齐
  const linked = geometry || tessControl || tessEval ? { vertex: vertex.text, fragment: fragment.text } : linkVaryings(vertex.text, fragment.text);
  const directives = parseDirectives(clean(`${vertex.source}\n${fragment.source}`));
  if (directives.targets.some((n) => n < 0 || n > 15) || new Set(directives.targets).size !== directives.targets.length) throw new Error(`${name}: invalid RENDERTARGETS`);
  Object.assign(constants, directives.constants);
  return { ...base, targets: directives.targets, ...linked, geometry, tessControl, tessEval };
}
