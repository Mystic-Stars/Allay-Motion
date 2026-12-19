// T-ENG-SHADER-PROP：光影包属性文件、选项、profile、ID 映射、自定义 uniform 和程序指令的解析。夹具都是这里现写的原创文本。
import { describe, expect, it } from 'vitest';
import { normalizeIdEntry, parseDirectives, parseLang, parseProperties, scanOptions } from '../../packages/engine/src/shaders/properties';

const SETTINGS = `
#ifndef SETTINGS_GLSL
#define SETTINGS_GLSL

#define BLOOM // 泛光
//#define DOF // 景深
#define UNUSED_TOGGLE
#define SHADOW_QUALITY 2 // [1 2 3] 阴影质量
#define SUN_SIZE 1.5 // 太阳大小 [0.5 1.0 2.0]
#define NOT_AN_OPTION 4
const int shadowMapResolution = 2048; // [1024 2048 4096]
const float sunPathRotation = -40.0; // [-40.0 -20.0 0.0]
const bool shadowHardwareFiltering = true; // 硬件阴影过滤
const float ambientOcclusionLevel = 1.0;
#endif
`;

const COMPOSITE = `
#version 120
#include "/lib/settings.glsl"
#ifdef BLOOM
#endif
#if defined DOF
#endif
#ifndef SHADOW_QUALITY
#endif
void main() {}
`;

const PROPERTIES = `
# 注释行
sliders = SHADOW_QUALITY SUN_SIZE
screen = BLOOM DOF [LIGHTING] <profile> <empty> *
screen.LIGHTING = SHADOW_QUALITY SUN_SIZE
screen.columns = 2
profile.LOW = !BLOOM SHADOW_QUALITY=1 shadowMapResolution:1024
profile.HIGH = profile:LOW BLOOM SHADOW_QUALITY:3
oldLighting = false
#ifdef BLOOM
program.composite5.enabled = BLOOM
blend.gbuffers_water = SRC_ALPHA ONE_MINUS_SRC_ALPHA ONE ONE_MINUS_SRC_ALPHA
#else
program.composite5.enabled = false
#endif
program.world-1/composite2.enabled = false
program.composite3.enabled = DOF || SHADOW_QUALITY >= 3
#if MC_VERSION >= 12001
texture.composite.colortex8 = textures/lut.png
#elif MC_VERSION >= 11600
texture.composite.colortex8 = textures/old.png
#endif
#if SHADOW_QUALITY == 3
shadowMapSize = big
#endif
scale.composite1 = 0.5
size.buffer.colortex9 = 256 256
long.value = a b \\
    c d

variable.float.dayFactor = clamp(sin(sunAngle * 2 * pi) * 4, 0, 1)
uniform.float.nightFactor = 1 - dayFactor
uniform.vec3.skyTint = vec3(dayFactor, 0.5, nightFactor)
uniform.int.timeBucket = worldTime / 1000
uniform.bool.underwater = isEyeInWater == 1
uniform.float.camY = cameraPosition.y
variable.float.loopA = loopB + 1
variable.float.loopB = loopA + 1
uniform.float.usesLoop = loopA
uniform.float.broken = clamp(1
uniform.float.rnd = random()
`;

const BLOCKS = `
# 方块映射
block.10001 = minecraft:oak_leaves birch_leaves \\
  minecraft:wheat:age=7 tall_grass:half=upper
block.10002 = stone minecraft:oak_leaves 31 #minecraft:logs
#if MC_VERSION >= 12005
block.10003 = minecraft:heavy_core
#endif
layer.translucent = minecraft:glass
`;

function files(): Record<string, string> {
  return {
    'shaders.properties': PROPERTIES,
    'block.properties': BLOCKS,
    'item.properties': 'item.20001 = minecraft:torch lantern\n',
    'entity.properties': 'entity.30001 = minecraft:zombie\nentity.30002 = minecraft:lightning_bolt zombie\n',
    'lib/settings.glsl': SETTINGS,
    'composite.fsh': COMPOSITE,
    'textures/lut.png': 'binary',
  };
}

describe('T-ENG-SHADER-PROP 选项声明', () => {
  it('识别布尔开关、数值 #define、const 选项及默认值', () => {
    const options = scanOptions(files());
    const byName = Object.fromEntries(options.map((o) => [o.name, o]));
    expect(byName.BLOOM).toMatchObject({ values: ['true', 'false'], defaultValue: 'true', kind: 'toggle', description: '泛光' });
    expect(byName.DOF).toMatchObject({ defaultValue: 'false', kind: 'toggle' });
    expect(byName.SHADOW_QUALITY).toMatchObject({ values: ['1', '2', '3'], defaultValue: '2', kind: 'define', description: '阴影质量' });
    // 默认值不在列表里时补进列表
    expect(byName.SUN_SIZE).toMatchObject({ values: ['1.5', '0.5', '1.0', '2.0'], defaultValue: '1.5', description: '太阳大小' });
    expect(byName.shadowMapResolution).toMatchObject({ values: ['1024', '2048', '4096'], defaultValue: '2048', kind: 'const' });
    expect(byName.sunPathRotation?.defaultValue).toBe('-40.0');
    expect(byName.shadowHardwareFiltering).toMatchObject({ values: ['true', 'false'], defaultValue: 'true' });
    // 没被 #ifdef 引用的开关、头文件保护、没有可选值列表的 #define 和 const 都不是选项
    expect(byName.UNUSED_TOGGLE).toBeUndefined();
    expect(byName.SETTINGS_GLSL).toBeUndefined();
    expect(byName.NOT_AN_OPTION).toBeUndefined();
    expect(byName.ambientOcclusionLevel).toBeUndefined();
    expect(byName.BLOOM?.file).toBe('lib/settings.glsl');
  });

  it('强制关闭的 TAA 不出现在选项、预设及菜单，属性分支和自定义抖动也保持关闭', () => {
    const p = parseProperties({
      'lib/settings.glsl': `#define TAA
#ifdef TAA
#endif
#define TAA_MODE 2 // [0 1 2]
#define FXAA // 快速抗锯齿`,
      'shaders.properties': `#define TAA 1
#ifdef TAA
unexpected = true
#endif
program.setup.enabled = TAA || TAA_MODE > 0
program.final.enabled = FXAA
profile.HIGH = FXAA TAA TAA_MODE=2
screen = TAA FXAA TAA_MODE
sliders = TAA_MODE
variable.float.jitterX = frameCounter * 0.1
uniform.vec2.taaOffset = vec2(0.5, 0.7)
uniform.vec2.previousTaaJitter = vec2(0.8, 0.3)
uniform.float.normalClock = jitterX + frameCounter`,
    }, { TAA: 'true', TAA_MODE: '2' }, 12001, { TAA: 1 });
    expect(p.optionValues).toEqual({ FXAA: 'true' });
    expect(p.profiles.HIGH).toEqual({ FXAA: 'true' });
    expect(p.screens['']).toEqual(['FXAA']);
    expect(p.sliders).toEqual([]);
    expect(p.properties.unexpected).toBeUndefined();
    expect(p.enabled('setup')).toBe(false);
    expect(p.enabled('final')).toBe(true);
    expect(p.uniforms({ frameCounter: 5 })).toEqual({ taaOffset: [0, 0], previousTaaJitter: [0, 0], normalClock: 5 });
  });

  it('语言表只读 lang/ 直属语言文件，规范化语言代码并保留键和多行内容', () => {
    const lang = parseLang({
      'lang/zh_CN.lang': '# 注释\r\n! 注释\r\noption.X = 原文\noption.X=亮度\nvalue.X.2=高=亮\nscreen.LIGHT: 光照',
      'lang/en_US.lang': 'option.X.comment=First\\nsecond\\\n  line\\u0021\nprofile.HIGH=High',
      'lang/en_us.lang': 'option.X=Gain',
      'lang/extra/en_US.lang': 'option.X=No',
      'lib/zh_cn.lang': 'option.X=无效',
    });
    expect(lang).toEqual({
      zh_cn: { 'option.X': '亮度', 'value.X.2': '高=亮', 'screen.LIGHT': '光照' },
      en_us: { 'option.X.comment': 'First\nsecondline!', 'profile.HIGH': 'High', 'option.X': 'Gain' },
    });
  });

  it('用户值合法才生效，否则回到默认值；宏只定义开着的开关', () => {
    const p = parseProperties(files(), { BLOOM: 'false', SHADOW_QUALITY: '9', SUN_SIZE: '2.0' }, 12001);
    expect(p.optionValues.BLOOM).toBe('false');
    expect(p.optionValues.SHADOW_QUALITY).toBe('2');
    expect(p.optionValues.SUN_SIZE).toBe('2.0');
    expect(p.macros.MC_VERSION).toBe(12001);
    expect(Object.hasOwn(p.macros, 'BLOOM')).toBe(false);
    expect(p.macros.SUN_SIZE).toBe(2);
  });
});

describe('T-ENG-SHADER-PROP shaders.properties', () => {
  it('条件块、续行、sliders、screen、原样键值', () => {
    const p = parseProperties(files(), {}, 12001);
    expect(p.sliders).toEqual(['SHADOW_QUALITY', 'SUN_SIZE']);
    expect(p.screens['']).toEqual(['BLOOM', 'DOF', '[LIGHTING]', '<profile>', '<empty>', '*']);
    expect(p.screens.LIGHTING).toEqual(['SHADOW_QUALITY', 'SUN_SIZE']);
    expect(p.screens['columns']).toBeUndefined();
    expect(p.properties['screen.columns']).toBe('2');
    expect(p.properties['blend.gbuffers_water']).toBe('SRC_ALPHA ONE_MINUS_SRC_ALPHA ONE ONE_MINUS_SRC_ALPHA');
    expect(p.properties['texture.composite.colortex8']).toBe('textures/lut.png');
    expect(p.properties['scale.composite1']).toBe('0.5');
    expect(p.properties['size.buffer.colortex9']).toBe('256 256');
    expect(p.properties['long.value']).toBe('a b c d');
    expect(p.properties.oldLighting).toBe('false');
    expect(p.properties.shadowMapSize).toBeUndefined();
  });

  it('MC_VERSION 与选项改变条件分支', () => {
    const old = parseProperties(files(), { BLOOM: 'false', SHADOW_QUALITY: '3' }, 11605);
    expect(old.properties['texture.composite.colortex8']).toBe('textures/old.png');
    expect(old.properties['blend.gbuffers_water']).toBeUndefined();
    expect(old.properties.shadowMapSize).toBe('big');
    expect(parseProperties(files(), {}, 11502).properties['texture.composite.colortex8']).toBeUndefined();
  });

  it('program.*.enabled：表达式、世界前缀、没写就开', () => {
    const on = parseProperties(files(), {}, 12001);
    expect(on.enabled('composite5')).toBe(true);
    expect(on.enabled('composite3')).toBe(false);
    expect(on.enabled('world-1/composite2')).toBe(false);
    expect(on.enabled('composite2')).toBe(true);
    expect(on.enabled('world-1/composite5')).toBe(true);
    expect(on.enabled('gbuffers_terrain')).toBe(true);
    const off = parseProperties(files(), { BLOOM: 'false', DOF: 'true' }, 12001);
    expect(off.enabled('composite5')).toBe(false);
    expect(off.enabled('composite3')).toBe(true);
    expect(parseProperties(files(), { SHADOW_QUALITY: '3' }, 12001).enabled('composite3')).toBe(true);
  });

  it('profile：取反、赋值两种写法、引用别的 profile', () => {
    const p = parseProperties(files(), {}, 12001);
    expect(p.profiles.LOW).toEqual({ BLOOM: 'false', SHADOW_QUALITY: '1', shadowMapResolution: '1024' });
    expect(p.profiles.HIGH).toEqual({ BLOOM: 'true', SHADOW_QUALITY: '3', shadowMapResolution: '1024' });
  });

  it('profile 循环引用不会卡死', () => {
    const f = { 'shaders.properties': 'profile.A = profile:B X\nprofile.B = profile:A Y\n' };
    const p = parseProperties(f, {}, 12001);
    expect(p.profiles.A).toMatchObject({ X: 'true' });
    expect(p.diagnostics.some((d) => d.includes('循环'))).toBe(true);
  });

  it('多余或缺少 #endif 记诊断，不抛错', () => {
    const p = parseProperties({ 'shaders.properties': '#endif\n#if 1\na=1\n' }, {}, 12001);
    expect(p.properties.a).toBe('1');
    expect(p.diagnostics.length).toBe(2);
  });

  it('__proto__、constructor 这类键不碰原型链', () => {
    const p = parseProperties({ 'shaders.properties': '__proto__ = x\nprofile.constructor = A\nprofile.B = profile:toString C\nscreen.__proto__ = D\n' }, {}, 12001);
    expect(p.properties['__proto__']).toBe('x');
    expect(p.profiles.constructor).toEqual({ A: 'true' });
    expect(p.profiles.B).toEqual({ C: 'true' });
    expect(p.screens['__proto__']).toEqual(['D']);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe('T-ENG-SHADER-PROP 自定义 uniform', () => {
  it('按依赖求值、类型转换，只输出 uniform.*', () => {
    const p = parseProperties(files(), {}, 12001);
    const u = p.uniforms({ sunAngle: 0.25, worldTime: 6500, isEyeInWater: 1, cameraPosition: [0, 70.5, 0] });
    expect(u.nightFactor).toBeCloseTo(0);
    expect(u.skyTint).toEqual([1, 0.5, expect.closeTo(0, 9)]);
    expect(u.timeBucket).toBe(6);
    expect(u.underwater).toBe(true);
    expect(u.camY).toBe(70.5);
    expect(u.dayFactor).toBeUndefined();
  });

  it('同样输入总是同样输出（不依赖调用顺序）', () => {
    const p = parseProperties(files(), {}, 12001);
    const a = p.uniforms({ sunAngle: 0.6, worldTime: 18000 });
    p.uniforms({ sunAngle: 0.1, worldTime: 100 });
    expect(p.uniforms({ sunAngle: 0.6, worldTime: 18000 })).toEqual(a);
  });

  it('循环依赖、语法错误、random 的项丢弃或归零并记诊断', () => {
    const p = parseProperties(files(), {}, 12001);
    expect(p.diagnostics.some((d) => d.includes('loopA') || d.includes('loopB'))).toBe(true);
    expect(p.diagnostics.some((d) => d.startsWith('uniform.float.broken'))).toBe(true);
    const u = p.uniforms({});
    expect(u.broken).toBeUndefined();
    expect(u.usesLoop).toBeUndefined();
    expect(u.rnd).toBe(0);
  });
});

describe('T-ENG-SHADER-PROP ID 映射', () => {
  it('规范化名字、方块状态、先到先得、跳过旧数字 ID 和标签', () => {
    const p = parseProperties(files(), {}, 12001);
    expect(p.ids.block.get('minecraft:oak_leaves')).toBe(10001);
    expect(p.ids.block.get('minecraft:birch_leaves')).toBe(10001);
    expect(p.ids.block.get('minecraft:wheat:age=7')).toBe(10001);
    expect(p.ids.block.get('minecraft:tall_grass:half=upper')).toBe(10001);
    expect(p.ids.block.get('minecraft:stone')).toBe(10002);
    expect(p.ids.block.has('31')).toBe(false);
    expect(p.ids.block.has('minecraft:heavy_core')).toBe(false);
    expect(p.ids.block.has('minecraft:glass')).toBe(false);
    expect(parseProperties(files(), {}, 12005).ids.block.get('minecraft:heavy_core')).toBe(10003);
    expect(p.ids.item.get('minecraft:lantern')).toBe(20001);
    expect(p.ids.entity.get('minecraft:zombie')).toBe(30001);
    expect(p.ids.entity.get('minecraft:lightning_bolt')).toBe(30002);
  });

  it('normalizeIdEntry', () => {
    expect(normalizeIdEntry('stone')).toBe('minecraft:stone');
    expect(normalizeIdEntry('mymod:ore')).toBe('mymod:ore');
    expect(normalizeIdEntry('minecraft:lantern:hanging=true:waterlogged=false')).toBe('minecraft:lantern:hanging=true:waterlogged=false');
    expect(normalizeIdEntry('lantern:waterlogged=false:hanging=true')).toBe('minecraft:lantern:hanging=true:waterlogged=false');
    expect(normalizeIdEntry('12:3')).toBeNull();
    expect(normalizeIdEntry('#minecraft:logs')).toBeNull();
    expect(normalizeIdEntry('a:b:c')).toBeNull();
  });
});

describe('T-ENG-SHADER-PROP 程序指令', () => {
  it('DRAWBUFFERS（含十六进制）与 RENDERTARGETS 优先级', () => {
    expect(parseDirectives('/* DRAWBUFFERS:012 */').targets).toEqual([0, 1, 2]);
    expect(parseDirectives('/* DRAWBUFFERS:0AF */').targets).toEqual([0, 10, 15]);
    expect(parseDirectives('/* DRAWBUFFERS:0 */\n/* RENDERTARGETS: 3, 12 */').targets).toEqual([3, 12]);
    expect(parseDirectives('/* DRAWBUFFERS:0 */\n/* DRAWBUFFERS:47 */').targets).toEqual([4, 7]);
    expect(parseDirectives('void main() {}').targets).toEqual([]);
  });

  it('只取全局 const，忽略注释和函数里的', () => {
    const src = `
#version 120
const int colortex0Format = RGBA16F; // 注释
const float sunPathRotation = -30.0;
// const int shadowMapResolution = 9999;
/* const int noiseTextureResolution = 1; */
const bool shadowtex0Mipmap = true, shadowcolor0Nearest = false;
#define X 1
const highp vec3 tint = vec3(1.0,
   0.5, 0.25);
uniform sampler2D tex;
void main() {
  const float local = 1.0;
  if (true) { const int inner = 2; }
}
const int shadowMapResolution = 3072;
`;
    const { constants } = parseDirectives(src);
    expect(constants).toEqual({
      colortex0Format: 'RGBA16F',
      sunPathRotation: '-30.0',
      shadowtex0Mipmap: 'true',
      shadowcolor0Nearest: 'false',
      tint: 'vec3(1.0, 0.5, 0.25)',
      shadowMapResolution: '3072',
    });
  });
});
