// 光影源码直接交给桌面 OpenGL 时的改写。包的 GLSL 不转成 ES，只把和场景有关的内建量（顶点属性、矩阵、雾）换成引擎给的，
// 再补上加载器的约定：输出位置、默认透明裁剪、方块光。输入是 preprocess() 展开后的源码：#version、#extension，之后没有别的指令。
import { GlslError, tokenize, type Tok } from './preprocess';
import { FOG_UNIFORMS, LAMPS } from './glsl';

export type DesktopStage = 'vertex' | 'fragment' | 'geometry' | 'tessControl' | 'tessEval' | 'compute';

/** 引擎给的顶点属性和矩阵都带这个前缀，不和包里的 varying normal、position 这类名字相撞。Device 按去掉前缀的名字取值。 */
export const INPUT = 'am_in_';
/** 实例化版本在这一行打开 AM_INSTANCED */
export const DEFINES = '//am_defines';

const inputs: Record<string, string> = {
  position: 'vec3', normal: 'vec3', uv: 'vec2', amColor: 'vec4', amLight: 'vec2',
  mc_Entity: 'vec4', mc_midTexCoord: 'vec4', at_tangent: 'vec4', at_midBlock: 'vec4',
};
/** 包自己声明的顶点属性：[画几何时, 全屏程序里] 的 vec4 */
const attributes: Record<string, [string, string]> = {
  mc_Entity: [`${INPUT}mc_Entity`, 'vec4(0.0)'],
  mc_midTexCoord: [`${INPUT}mc_midTexCoord`, 'vec4(0.0)'],
  at_tangent: [`${INPUT}at_tangent`, 'vec4(1.0, 0.0, 0.0, 1.0)'],
  at_midBlock: [`${INPUT}at_midBlock`, 'vec4(0.0)'],
  at_velocity: ['vec4(0.0)', 'vec4(0.0)'],
  vaPosition: ['vec4(am_position(), 1.0)', `vec4(${INPUT}position, 1.0)`],
  vaColor: ['AM_COLOR', 'vec4(1.0)'],
  vaUV0: ['AM_UV', `vec4(${INPUT}uv, 0.0, 1.0)`],
  vaUV1: ['vec4(0.0, 10.0, 0.0, 1.0)', 'vec4(0.0, 10.0, 0.0, 1.0)'],
  vaUV2: ['vec4(am_light(), 0.0, 1.0)', 'vec4(0.0, 0.0, 0.0, 1.0)'],
  vaNormal: [`vec4(${INPUT}normal, 0.0)`, 'vec4(0.0, 0.0, 1.0, 0.0)'],
};
const provided: Record<string, string> = {
  modelViewMatrix: 'AM_MODEL_VIEW', projectionMatrix: 'AM_PROJECTION', normalMatrix: 'AM_NORMAL_MATRIX',
  modelViewMatrixInverse: 'inverse(AM_MODEL_VIEW)', projectionMatrixInverse: 'inverse(AM_PROJECTION)', textureMatrix: 'mat4(1.0)',
};
const matrices: Record<string, string> = {
  gl_ModelViewMatrix: 'AM_MODEL_VIEW', gl_ProjectionMatrix: 'AM_PROJECTION', gl_ModelViewProjectionMatrix: '(AM_PROJECTION * AM_MODEL_VIEW)',
  gl_NormalMatrix: 'AM_NORMAL_MATRIX', gl_ModelViewMatrixInverse: 'inverse(AM_MODEL_VIEW)', gl_ProjectionMatrixInverse: 'inverse(AM_PROJECTION)',
  gl_ModelViewProjectionMatrixInverse: 'inverse(AM_PROJECTION * AM_MODEL_VIEW)', gl_TextureMatrix: 'am_TextureMatrix',
};
const LIGHTMAP = 'mat4(0.00390625, 0.0, 0.0, 0.0, 0.0, 0.00390625, 0.0, 0.0, 0.0, 0.0, 0.00390625, 0.0, 0.03125, 0.03125, 0.03125, 1.0)';
const FULLSCREEN = 'mat4(2.0, 0.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 0.0, -2.0, 0.0, -1.0, -1.0, -1.0, 1.0)';
const blank = (t: Tok | undefined) => !!t && (t.k === 'ws' || t.k === 'nl' || t.k === 'comment');

function vertexInputs(fullscreen: boolean): string[] {
  if (fullscreen) return [`in vec3 ${INPUT}position;`, `in vec2 ${INPUT}uv;`, '#define AM_MODEL_VIEW mat4(1.0)', `#define AM_PROJECTION ${FULLSCREEN}`, '#define AM_NORMAL_MATRIX mat3(1.0)'];
  return [
    ...Object.entries(inputs).map(([name, type]) => `in ${type} ${INPUT}${name};`),
    `uniform mat4 ${INPUT}modelViewMatrix, ${INPUT}projectionMatrix, amLampModelView;`,
    `uniform mat3 ${INPUT}normalMatrix, amMapMatrix;`,
    'uniform float amWarp, amLampLevel;', 'uniform vec3 amLampPosition;', `uniform vec4 amLamps[${LAMPS}];`,
    `#define AM_PROJECTION ${INPUT}projectionMatrix`,
    `#define AM_UV vec4((amMapMatrix * vec3(${INPUT}uv, 1.0)).xy, 0.0, 1.0)`,
    '#ifdef AM_INSTANCED',
    `in mat4 ${INPUT}instanceMatrix;`, `in vec3 ${INPUT}amInstanceColor;`, `in float ${INPUT}amInstanceOpacity;`,
    // 逐实例的颜色是线性值，包的顶点色是 sRGB
    'vec3 am_srgb(vec3 c){return mix(1.055*pow(max(c,vec3(0.0)),vec3(1.0/2.4))-0.055,c*12.92,lessThanEqual(c,vec3(0.0031308)));}',
    `#define AM_COLOR (${INPUT}amColor * vec4(am_srgb(${INPUT}amInstanceColor), ${INPUT}amInstanceOpacity))`,
    `#define AM_MODEL_VIEW (${INPUT}modelViewMatrix * ${INPUT}instanceMatrix)`,
    `#define AM_NORMAL_MATRIX (${INPUT}normalMatrix * transpose(inverse(mat3(${INPUT}instanceMatrix))))`,
    `#define AM_LAMP_VIEW (amLampModelView * ${INPUT}instanceMatrix)`,
    '#else',
    `#define AM_COLOR ${INPUT}amColor`, `#define AM_MODEL_VIEW ${INPUT}modelViewMatrix`, `#define AM_NORMAL_MATRIX ${INPUT}normalMatrix`, '#define AM_LAMP_VIEW amLampModelView',
    '#endif',
    // 和 glsl.ts 的 am_position、amLightCoords 相同：正交相机的缩放，以及按距离算的方块光
    `vec3 am_position(){if(!(amWarp>0.0))return ${INPUT}position; mat4 m=AM_LAMP_VIEW; vec4 p=m*vec4(${INPUT}position,1.0); p.xy*=-p.z*amWarp; return (inverse(m)*p).xyz;}`,
    `vec2 am_light(){vec3 p=(AM_LAMP_VIEW*vec4(${INPUT}position,1.0)).xyz; float l=max(amLampLevel-distance(amLampPosition,p),${INPUT}amLight.x/16.0);`
      + `for(int i=0;i<${LAMPS}&&amLamps[i].w>0.0;i++)l=max(l,amLamps[i].w-distance(amLamps[i].xyz,p)); return vec2(16.0*clamp(l,0.0,15.0),${INPUT}amLight.y);}`,
  ];
}

/** 逐顶点的内建属性：[画几何时, 全屏程序里] */
const builtins: Record<string, [string, string]> = {
  gl_Vertex: ['vec4(am_position(), 1.0)', `vec4(${INPUT}position, 1.0)`],
  gl_Normal: [`${INPUT}normal`, 'vec3(0.0, 0.0, 1.0)'],
  gl_Color: ['AM_COLOR', 'vec4(1.0)'],
  gl_SecondaryColor: ['vec4(0.0)', 'vec4(0.0)'],
  gl_FogCoord: ['0.0', '0.0'],
  gl_MultiTexCoord0: ['AM_UV', `vec4(${INPUT}uv, 0.0, 1.0)`],
  gl_MultiTexCoord1: ['vec4(am_light(), 0.0, 1.0)', 'vec4(0.0, 0.0, 0.0, 1.0)'],
  gl_MultiTexCoord2: ['vec4(am_light(), 0.0, 1.0)', 'vec4(0.0, 0.0, 0.0, 1.0)'],
  ...Object.fromEntries([3, 4, 5, 6, 7].map((n) => [`gl_MultiTexCoord${n}`, ['vec4(0.0, 0.0, 0.0, 1.0)', 'vec4(0.0, 0.0, 0.0, 1.0)']])),
};

const DITHER = `
uniform float amOpacity;
const float am_bayer[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);`;

export interface DesktopOptions {
  fullscreen: boolean;
  /** alphaTest.<程序> 的判断式，例如 '> 0.1'；undefined 用加载器的默认裁剪，false 不裁 */
  alpha?: string | false;
}

export function desktopStage(source: string, stage: DesktopStage, { fullscreen, alpha }: DesktopOptions): string {
  const toks = tokenize(source, true);
  const head: string[] = [];
  let version = 120;
  const defines: string[] = [];
  const next = (i: number) => { do i++; while (blank(toks[i])); return i; };
  let depth = 0;
  let outputs = 0;
  let first: { name: string; type: string } | undefined;
  let layout = false;
  let alias = false;
  const drop = (from: number, to: number, text = '') => { for (let i = from; i <= to; i++) toks[i] = { ...toks[i]!, k: 'ws', v: i === from ? text : '' }; };
  let statement = 0;

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (t.k === 'dir') {
      const v = /^#\s*version\s+(\d+)/.exec(t.v);
      if (v) version = Number(v[1]);
      else head.push(t.v);
      t.v = '';
      continue;
    }
    if (blank(t)) continue;
    if (t.v === '{') { depth++; layout = false; continue; }
    if (t.v === '}') { depth--; statement = i + 1; layout = false; continue; }
    if (t.v === ';') { if (!depth) { statement = i + 1; layout = false; } continue; }
    if (depth || t.k !== 'id') continue;
    if (t.v === 'layout') { layout = true; continue; }
    if (t.v === 'uniform' || ((t.v === 'in' || t.v === 'attribute') && stage === 'vertex') || (t.v === 'out' && stage === 'fragment')) {
      // storage type name [, name]* ;
      let at = next(i);
      const words: string[] = [];
      while (toks[at] && toks[at]!.k === 'id') { words.push(toks[at]!.v); at = next(at); }
      if (words.length < 2) continue;
      const type = words.at(-2)!;
      const names = [words.at(-1)!];
      let end = at;
      let level = 0;
      let array = false;
      for (; toks[end] && !(toks[end]!.v === ';' && !level); end++) {
        const v = toks[end]!.v;
        if (v === '{') break;
        if (v === '(' || v === '[') { level++; array ||= v === '['; }
        else if (v === ')' || v === ']') level--;
        else if (v === ',' && !level) names.push(toks[next(end)]!.v);
      }
      if (toks[end]?.v !== ';') continue;
      if (t.v === 'uniform') {
        const kept = names.filter((n) => !Object.hasOwn(provided, n));
        if (/sampler2D$/.test(type) && names.includes('texture')) alias = true;
        if (kept.length === names.length) continue;
        for (const n of names) if (provided[n]) defines.push(`#define ${n} ${provided[n]}`);
        drop(statement, end, kept.length ? `\nuniform ${type} ${kept.join(', ')};` : '');
      } else if (t.v === 'out') {
        if (!first && (!layout || /location\s*=\s*0\b/.test(toks.slice(statement, i).map((x) => x.v).join('')))) first = { name: names[0]!, type };
        if (layout || array) { outputs += names.length; continue; }
        drop(statement, end, names.map((n) => `\nlayout(location = ${outputs++}) out ${type} ${n};`).join(''));
      } else {
        const known = names.filter((n) => attributes[n]);
        if (!known.length) continue;
        for (const n of known) defines.push(`#define ${n} ${type}(${attributes[n]![fullscreen ? 1 : 0]})`);
        const rest = names.filter((n) => !attributes[n]);
        drop(statement, end, rest.length ? `\nin ${type} ${rest.join(', ')};` : '');
      }
      i = end;
      statement = end + 1;
      layout = false;
    }
  }

  let main = false;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (t.k !== 'id') continue;
    let before = i - 1;
    while (before >= 0 && blank(toks[before])) before--;
    if (toks[before]?.v === '.') continue;
    const after = toks[next(i)]?.v;
    if (t.v === 'main' && after === '(' && toks[before]?.v === 'void') { t.v = 'am_main'; main = true; }
    else if (t.v === 'texture' && alias && after !== '(') t.v = 'am_texture';
    else if (t.v === 'gl_Fog' && after === '.') {
      const dot = next(i), field = next(dot);
      const value: Record<string, string> = {
        color: FOG_UNIFORMS.color, density: FOG_UNIFORMS.density, start: FOG_UNIFORMS.start, end: FOG_UNIFORMS.end, scale: `(1.0 / (${FOG_UNIFORMS.end} - ${FOG_UNIFORMS.start}))`,
      };
      t.v = value[toks[field]?.v ?? ''] ?? '0.0';
      toks[dot]!.v = '';
      toks[field]!.v = '';
    } else if (matrices[t.v]) t.v = matrices[t.v]!;
    else if (stage === 'vertex') {
      if (t.v === 'ftransform' && after === '(') t.v = 'am_ftransform';
      else if (builtins[t.v]) t.v = `(${builtins[t.v]![fullscreen ? 1 : 0]})`;
    }
  }
  if (!main) throw new GlslError('syntax', 'missing main()');

  const body = toks.map((t) => t.v).join('');
  const pre = [`#version ${Math.max(version, stage === 'compute' ? 430 : 330)} compatibility`, ...head, DEFINES];
  if (stage === 'vertex') pre.push(...vertexInputs(fullscreen), `vec4 am_ftransform(){return AM_PROJECTION*AM_MODEL_VIEW*vec4(${fullscreen ? `${INPUT}position` : 'am_position()'},1.0);}`);
  else pre.push(`uniform mat4 ${INPUT}modelViewMatrix, ${INPUT}projectionMatrix;`, `uniform mat3 ${INPUT}normalMatrix;`, `#define AM_MODEL_VIEW ${INPUT}modelViewMatrix`, `#define AM_PROJECTION ${INPUT}projectionMatrix`, `#define AM_NORMAL_MATRIX ${INPUT}normalMatrix`);
  if (body.includes('am_TextureMatrix')) pre.push(`const mat4 am_TextureMatrix[8] = mat4[8](mat4(1.0), ${LIGHTMAP}, mat4(1.0), mat4(1.0), mat4(1.0), mat4(1.0), mat4(1.0), mat4(1.0));`);
  if (body.includes(FOG_UNIFORMS.color.slice(0, -5))) pre.push(`uniform vec4 ${FOG_UNIFORMS.color};`, `uniform float ${FOG_UNIFORMS.density}, ${FOG_UNIFORMS.start}, ${FOG_UNIFORMS.end};`);
  pre.push(...defines);
  const tail: string[] = [];
  if (stage === 'fragment' && !fullscreen) {
    // 三维场景里物体的整体不透明度用 4 × 4 有序抖动表现，和引擎自己的灯光一致（lighting.ts）
    tail.push(DITHER, 'void main(){', ' if(amOpacity<1.0){ivec2 p=ivec2(gl_FragCoord.xy)&3; if(amOpacity<(am_bayer[p.y*4+p.x]+0.5)/16.0)discard;}', ' am_main();');
    const output = first ? (first.type === 'vec4' ? first.name : undefined) : /\bgl_FragColor\b/.test(body) ? 'gl_FragColor' : /\bgl_FragData\b/.test(body) ? 'gl_FragData[0]' : undefined;
    if (output && alpha !== false) {
      if (alpha) tail.push(` if(!(${output}.a ${alpha}))discard;`);
      else {
        tail.splice(1, 0, 'uniform float amAlphaRef;');
        tail.push(` if(${output}.a<=amAlphaRef)discard;`);
      }
    }
    tail.push('}');
  } else tail.push('void main(){am_main();}');
  return `${pre.join('\n')}\n${body}\n${tail.join('\n')}\n`;
}
