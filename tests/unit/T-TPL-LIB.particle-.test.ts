// _lib 里第 5 批加的粒子工具（packages/templates/_lib/src/particle-sprites.ts）的单元测试：纯函数和 GLSL 的写法。
// 建批次（spriteParticles）要 ctx，只在引擎测试里跑到。
import { describe, expect, it } from 'vitest';
import { ageFrame, cuePosition, FALLBACK_DISC, FALLBACK_SQUARE, GLSL_AGE_FRAME, GLSL_PARTICLE_HEAD, numberedIds } from '../../packages/templates/_lib/src/particle-sprites';

describe('T-TPL-LIB particle-', () => {
  it('T-TPL-LIB-P1 按年龄换图：寿命内从第 0 张均匀走到最后一张，两端钳制', () => {
    expect(ageFrame(0, 8)).toBe(0);
    expect(ageFrame(0.124, 8)).toBe(0);
    expect(ageFrame(0.125, 8)).toBe(1);
    expect(ageFrame(0.999, 8)).toBe(7);
    expect(ageFrame(1, 8)).toBe(7);
    expect(ageFrame(-1, 8)).toBe(0);
    expect(ageFrame(0.5, 1)).toBe(0);
    for (let k = 0; k < 12; k++) expect(ageFrame((k + 0.5) / 12, 12)).toBe(k);
  });

  it('T-TPL-LIB-P2 一串编号的贴图 ID；声音位置的换算（画面半宽 = 8 格、前方 6 格）', () => {
    expect(numberedIds('generic_', 3)).toEqual(['minecraft:particle/generic_0', 'minecraft:particle/generic_1', 'minecraft:particle/generic_2']);
    expect(numberedIds('x', 0)).toEqual([]);
    expect(cuePosition({ width: 1920 }, 960, -480)).toEqual({ x: 8, y: -4, z: -6 });
    expect(cuePosition({ width: 1080 }, 0, 0)).toEqual({ x: 0, y: 0, z: -6 });
  });

  it('T-TPL-LIB-P3 GLSL：Particle 结构和 uTime 由公用头给出；退回形状的函数签名一致；不用 GLSL3 才有的写法', () => {
    expect(GLSL_PARTICLE_HEAD).toContain('struct Particle');
    expect(GLSL_PARTICLE_HEAD).toContain('uniform float uTime;');
    for (const s of [FALLBACK_SQUARE, FALLBACK_DISC]) expect(s).toMatch(/float fallbackShape\(vec2 uv, float frame\)/);
    expect(GLSL_AGE_FRAME).toContain('float ageFrame(float age, float frames)');
    for (const s of [GLSL_PARTICLE_HEAD, GLSL_AGE_FRAME]) expect(s).not.toMatch(/\bout\s+vec4\b|\bin\s+vec[234]\b/);
  });
});
