// T-ENG-SHADER-EXPR：光影包的安全表达式求值器（自定义 uniform、program 开关、#if 条件共用）
import { describe, expect, it } from 'vitest';
import { compileExpression, evaluate, evaluateCondition, EXPRESSION_LIMITS, ExpressionError } from '../../packages/engine/src/shaders/expression';

describe('T-ENG-SHADER-EXPR 表达式求值', () => {
  it('四则、优先级、括号、三元', () => {
    expect(evaluate('1 + 2 * 3', {})).toBe(7);
    expect(evaluate('(1 + 2) * 3', {})).toBe(9);
    expect(evaluate('10 - 4 - 3', {})).toBe(3);
    expect(evaluate('-2 * -3', {})).toBe(6);
    expect(evaluate('1 < 2 ? 10 : 20', {})).toBe(10);
    expect(evaluate('0 ? 1 : 0 ? 2 : 3', {})).toBe(3);
    expect(evaluate('7 % 4', {})).toBe(3);
  });

  it('数字写法：浮点后缀、科学计数、十六进制', () => {
    expect(evaluate('1.5f + .5', {})).toBe(2);
    expect(evaluate('1e2', {})).toBe(100);
    expect(evaluate('0xFF', {})).toBe(255);
    expect(evaluate('0x10u', {})).toBe(16);
  });

  it('位运算、比较、逻辑（短路）', () => {
    expect(evaluate('5 & 3', {})).toBe(1);
    expect(evaluate('5 | 3', {})).toBe(7);
    expect(evaluate('5 ^ 3', {})).toBe(6);
    expect(evaluate('~0', {})).toBe(-1);
    expect(evaluate('1 << 4 >> 2', {})).toBe(4);
    expect(evaluate('MC_VERSION >= 12001 && MC_VERSION < 12100', { MC_VERSION: 12001 })).toBe(true);
    expect(evaluate('!(1 == 1) || 2 != 2', {})).toBe(false);
    expect(evaluate('true ^^ false', {})).toBe(true);
    // 短路：右边的运行期错误（random 被拒绝）不会触发
    expect(evaluate('0 && random() > 1', {})).toBe(false);
    expect(evaluate('1 || random() > 1', {})).toBe(true);
  });

  it('未知变量取 0，defined 看环境', () => {
    expect(evaluate('NOPE + 1', {})).toBe(1);
    expect(evaluate('defined BLOOM', { BLOOM: 1 })).toBe(true);
    expect(evaluate('defined(BLOOM) && !defined DOF', { BLOOM: 0 })).toBe(true);
    expect(evaluateCondition('defined(X)', {})).toBe(false);
  });

  it('函数：OptiFine / Iris 常用的数学与条件函数', () => {
    expect(evaluate('clamp(5, 0, 1)', {})).toBe(1);
    expect(evaluate('min(3, 1, 2)', {})).toBe(1);
    expect(evaluate('max(3, 1, 7, 2)', {})).toBe(7);
    expect(evaluate('mix(0, 10, 0.25)', {})).toBe(2.5);
    expect(evaluate('smoothstep(0, 1, 0.5)', {})).toBe(0.5);
    expect(evaluate('step(0.5, 0.2)', {})).toBe(0);
    expect(evaluate('frac(-0.25)', {})).toBe(0.75);
    expect(evaluate('fmod(-1, 4)', {})).toBe(3);
    expect(evaluate('pow(2, 10)', {})).toBe(1024);
    expect(evaluate('todeg(pi)', {})).toBeCloseTo(180);
    expect(evaluate('atan2(1, 1)', {})).toBeCloseTo(Math.PI / 4);
    expect(evaluate('if(worldTime > 13000, 1, worldTime > 12000, 0.5, 0)', { worldTime: 12500 })).toBe(0.5);
    expect(evaluate('between(5, 1, 10)', {})).toBe(true);
    expect(evaluate('equals(0.1 + 0.2, 0.3, 0.0001)', {})).toBe(true);
    expect(evaluate('in(biome, 1, 4, 7)', { biome: 4 })).toBe(true);
  });

  it('smooth 直接取目标值（不依赖上一帧），random 被拒绝', () => {
    expect(evaluate('smooth(rainStrength, 2, 4)', { rainStrength: 0.7 })).toBe(0.7);
    expect(evaluate('smooth(1, eyeBrightness, 3, 5)', { eyeBrightness: 240 })).toBe(240);
    expect(evaluate('smooth(2, x)', { x: 9 })).toBe(9);
    expect(() => evaluate('random()', {})).toThrow(ExpressionError);
  });

  it('向量：构造、分量访问、广播、逐分量函数', () => {
    expect(evaluate('vec3(1, 2, 3) * 2', {})).toEqual([2, 4, 6]);
    expect(evaluate('cameraPosition.y', { cameraPosition: [1, 64, 3] })).toBe(64);
    expect(evaluate('sunPosition.xz', { sunPosition: [1, 2, 3] })).toEqual([1, 3]);
    expect(evaluate('vec2(0.5)', {})).toEqual([0.5, 0.5]);
    expect(evaluate('vec4(vec3(1, 2, 3), 4)', {})).toEqual([1, 2, 3, 4]);
    expect(evaluate('abs(vec2(-1, 2))', {})).toEqual([1, 2]);
    expect(evaluate('length(vec2(3, 4))', {})).toBe(5);
    expect(evaluate('dot(vec3(1, 0, 0), vec3(0.5, 1, 1))', {})).toBe(0.5);
    expect(evaluate('normalize(vec3(0, 0, 2))', {})).toEqual([0, 0, 1]);
    expect(evaluate('cross(vec3(1, 0, 0), vec3(0, 1, 0))', {})).toEqual([0, 0, 1]);
    expect(evaluate('vec2(1, 2) == vec2(1, 2)', {})).toBe(true);
    expect(() => evaluate('vec2(1, 2) + vec3(1, 2, 3)', {})).toThrow(ExpressionError);
    expect(() => evaluate('(1).x', {})).toThrow(ExpressionError);
  });

  it('非法表达式抛 ExpressionError', () => {
    for (const bad of ['', '1 +', '(1', '1 2', 'foo(1)', 'eval("x")', 'a = 1', 'x.', '1 ? 2', '$', 'if(1, 2)', 'clamp(1)']) {
      expect(() => evaluate(bad, {}), bad).toThrow(ExpressionError);
    }
  });

  it('复杂度上限：过长、过深、节点过多都拒绝', () => {
    expect(() => evaluate('1'.padEnd(EXPRESSION_LIMITS.maxLength + 1, ' '), {})).toThrow(/过长/);
    expect(() => evaluate('('.repeat(200) + '1' + ')'.repeat(200), {})).toThrow(/嵌套过深/);
    expect(() => evaluate('-'.repeat(200) + '1', {})).toThrow(/嵌套过深/);
    expect(() => evaluate(Array.from({ length: 12000 }, () => 'a').join('+'), {})).toThrow(ExpressionError);
  });

  it('编译一次多次求值，并列出引用的变量', () => {
    const c = compileExpression('if(isEyeInWater == 1, fogColor.r, sunAngle * 2)');
    expect([...c.identifiers].sort()).toEqual(['fogColor', 'isEyeInWater', 'sunAngle']);
    expect(c.evaluate({ isEyeInWater: 1, fogColor: [0.2, 0.3, 0.4], sunAngle: 0.25 })).toBe(0.2);
    expect(c.evaluate({ isEyeInWater: 0, fogColor: [0.2, 0.3, 0.4], sunAngle: 0.25 })).toBe(0.5);
  });

  it('不会碰到原型链上的名字', () => {
    expect(evaluate('constructor + toString', {})).toBe(0);
    expect(evaluate('defined(__proto__)', {})).toBe(false);
  });
});
