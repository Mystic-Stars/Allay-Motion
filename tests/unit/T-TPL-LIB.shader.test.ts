// _lib 里第 4 批加的着色器工具（packages/templates/_lib/src/shader-*.ts）的单元测试：纯函数部分。
// 着色器本身（编译、画面）由各模板的引擎测试 T-TPL-3、4、5 覆盖。
import { describe, expect, it } from 'vitest';
import { EngineResources, textureAnimation } from '../../packages/engine/src/resources';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { animatedFrame, framesPerStep, frameStep, GLSL_COMMON, outputPixel, shaderSeed, stepStart, VERTEX } from '../../packages/templates/_lib/src/shader-kit';
import { fbm, hashF, hashU, hashU2, hashU3, rand2, vnoise } from '../../packages/templates/_lib/src/shader-hash';
import { fitLife } from '../../packages/templates/_lib/src/shader-particles';

describe('T-TPL-LIB shader', () => {
  it('T-TPL-LIB-S1 按帧对齐的步：同一帧的所有子帧（离帧时刻不到半帧）落在同一步里，换步在两帧正中间', () => {
    for (const fps of [24, 30, 60]) {
      const k = framesPerStep(0.05, fps);
      expect(k).toBe(Math.max(1, Math.round(0.05 * fps)));
      for (let frame = 0; frame < 120; frame++) {
        const t = frame / fps;
        const s = frameStep(t, fps, k);
        // 快门角 360° 时子帧最多偏离 (0.5 − 0.5 / N) 帧
        for (const off of [-0.49, -0.25, 0, 0.25, 0.49]) expect(frameStep(t + off / fps, fps, k)).toBe(s);
        expect(s).toBe(Math.floor((frame + 0.5) / k));
        // 这一步开始的时刻在它的第一帧之前半帧
        expect(stepStart(s, fps, k)).toBeLessThanOrEqual(t + 1e-9);
        expect(frameStep(stepStart(s, fps, k) + 1e-9, fps, k)).toBe(s);
      }
    }
    expect(framesPerStep(0, 60)).toBe(1);
  });

  it('T-TPL-LIB-S2 种子、输出像素', () => {
    expect(shaderSeed(1)).toBe(1);
    expect(shaderSeed(-1)).toBe(16777215);
    expect(shaderSeed(16777216 + 5)).toBe(5);
    expect(shaderSeed('x')).toBe(1);
    expect(outputPixel({ pixelScale: 1 })).toBe(1);
    expect(outputPixel({ pixelScale: 0.125 })).toBe(8);
  });

  it('T-TPL-LIB-S3 公用的 GLSL：不设 glslVersion 也能编译的写法（用 gl_FragColor 的着色器里不出现 GLSL3 才有的 out 声明），带上舞台尺寸', () => {
    expect(GLSL_COMMON).toContain('uniform vec2 uStage;');
    expect(GLSL_COMMON).not.toMatch(/\bout\s+vec4\b/);
    expect(GLSL_COMMON).not.toMatch(/#version/);
    expect(VERTEX).toContain('vPos');
    // 不用 GLSL 的保留字当变量名（half、short 在 GLSL ES 里是保留的）
    expect(GLSL_COMMON).not.toMatch(/\b(half|short|long|double)\b\s+\w+\s*=/);
  });

  it('T-TPL-LIB-S4 粒子的寿命收进时间窗：出生不早于开始，死亡不晚于结束，寿命至少 minLife（时间窗更短时是整个时间窗）', () => {
    const [first, last] = [0.1, 2.4];
    for (let i = 0; i < 400; i++) {
      // 出生从时间窗前 0.5 秒到后 0.5 秒，寿命 0–1.5 秒
      const birth = first - 0.5 + ((i * 0.6180339887) % 1) * (last - first + 1);
      const life = ((i * 0.4142135623) % 1) * 1.5;
      const f = fitLife(birth, life, first, last);
      expect(f.birth).toBeGreaterThanOrEqual(first);
      expect(f.birth + f.life).toBeLessThanOrEqual(last + 1e-12);
      expect(f.life).toBeGreaterThanOrEqual(0.05 - 1e-12);
      // 本来就在时间窗里的不动
      if (birth >= first && birth + Math.max(life, 0.05) <= last) expect(f).toEqual({ birth, life: Math.max(life, 0.05) });
    }
    expect(fitLife(5, 1, 0, 0.02)).toEqual({ birth: 0, life: 0.02 });
  });

  it('T-TPL-LIB-S5 散列的 JS 版和着色器的 uint32 运算逐位相同（拿 BigInt 写的同一套运算对照）', () => {
    const M = (1n << 32n) - 1n;
    const ref = (x: bigint) => {
      let h = x & M;
      h = (h ^ (h >> 16n)) & M;
      h = (h * 0x7feb352dn) & M;
      h = (h ^ (h >> 15n)) & M;
      h = (h * 0x846ca68bn) & M;
      return (h ^ (h >> 16n)) & M;
    };
    let x = 12345;
    for (let i = 0; i < 2000; i++) {
      x = (Math.imul(x, 1103515245) + 12345) >>> 0;
      expect(hashU(x)).toBe(Number(ref(BigInt(x))));
      const y = (x * 7 + i) >>> 0;
      expect(hashU2(x, y)).toBe(Number(ref(BigInt(x) ^ ref(BigInt(y)))));
      expect(hashU3(x, y, i)).toBe(Number(ref(BigInt(x) ^ ref(BigInt(y) ^ ref(BigInt(i))))));
    }
    // hashF 取高 24 位：[0, 1)，单精度也精确
    expect(hashF(0)).toBe(0);
    expect(hashF(0xffffffff)).toBe(16777215 / 16777216);
    // 负的格子坐标先挪到正数（同着色器的 + 1048576）
    expect(rand2(-3, 5, 9)).toBe(hashF(hashU3(1048573, 1048581, 9)));
  });

  it('T-TPL-LIB-S6 值噪声、分形噪声在 [0, 1] 里，格点上等于格点的散列，连续', () => {
    for (let i = 0; i < 500; i++) {
      const x = (i * 0.731) % 37 - 18;
      const y = (i * 1.37) % 23 - 11;
      const v = vnoise(x, y, 7);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      const f = fbm(x, y, 7);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1);
      expect(Math.abs(vnoise(x + 1e-6, y, 7) - v)).toBeLessThan(1e-4);
    }
    expect(vnoise(4, -2, 11)).toBe(rand2(4, -2, 11));
  });
  it('T-TPL-LIB-S7 animatedFrame：不 interpolate 的贴图在一串 t 上和引擎设在贴图上的 offset / repeat 逐值相同；interpolate 的给出下一帧和权重；静态贴图是整张图', async () => {
    // 4 帧竖排的 16 × 64 贴图；两种 .mcmeta，加一张静态的
    const res = new EngineResources(async (kind, id) => {
      if (kind !== 'texture') return null;
      const mcmeta: Record<string, string> = {
        'test:anim': JSON.stringify({ animation: { frametime: 3 } }),
        'test:frames': JSON.stringify({ animation: { frametime: 2, frames: [3, { index: 0, time: 5 }, 2, 1] } }),
        'test:interp': JSON.stringify({ animation: { frametime: 4, interpolate: true } }),
      };
      const meta = mcmeta[id];
      return { kind: 'rgba', width: 16, height: 64, data: new Uint8Array(16 * 64 * 4), ...(meta === undefined ? {} : { mcmeta: meta }) };
    }, () => undefined);
    const warn = () => undefined;
    const anim = await res.texture('test:anim', warn);
    const frames = await res.texture('test:frames', warn);
    const interp = await res.texture('test:interp', warn);
    const still = await res.texture('test:still', warn);
    // animatedFrame 只用 ctx.THREE.Vector2 和 ctx.resources.animation
    const ctx = { THREE: { Vector2: anim.offset.constructor }, resources: { animation: textureAnimation } } as unknown as SetupContext;
    const fa = animatedFrame(ctx, anim);
    const ff = animatedFrame(ctx, frames);
    const fi = animatedFrame(ctx, interp);
    const fs = animatedFrame(ctx, still);
    const fn = animatedFrame(ctx, null);
    const times: number[] = [];
    for (let k = -3; k < 400; k++) times.push(k / 60, k / 60 + 1 / 480);
    times.push(0.05, 0.1, 0.15, 1 / 3, 12.345);
    for (const t of times) {
      // 引擎每个子帧先播放动画贴图，再用同一个 t 调模板的 update
      res.applyAnimations(t);
      for (const [f, tex] of [[fa, anim], [ff, frames], [fi, interp]] as const) {
        f.update(t);
        expect([f.off.value.x, f.off.value.y]).toEqual([tex.offset.x, tex.offset.y]);
        expect([f.rep.value.x, f.rep.value.y]).toEqual([tex.repeat.x, tex.repeat.y]);
      }
      for (const f of [fa, ff]) {
        expect(f.mix.value).toBe(0);
        expect([f.next.value.x, f.next.value.y]).toEqual([f.off.value.x, f.off.value.y]);
      }
      const s = textureAnimation(interp)!.frameAt(t);
      expect(fi.mix.value).toBe(s.mix);
      expect([fi.next.value.x, fi.next.value.y]).toEqual(textureAnimation(interp)!.offset(s.next));
      for (const f of [fs, fn]) {
        f.update(t);
        expect([f.off.value.x, f.off.value.y, f.rep.value.x, f.rep.value.y, f.mix.value]).toEqual([0, 0, 1, 1, 0]);
      }
    }
    // 静态贴图上引擎不改 offset / repeat，和以前直接引用它们时的值相同
    expect([still.offset.x, still.offset.y, still.repeat.x, still.repeat.y]).toEqual([0, 0, 1, 1]);
    // interpolate 的贴图在帧内确实有权重（不然上面的比对说明不了什么）
    expect(times.some((t) => textureAnimation(interp)!.frameAt(t).mix > 0)).toBe(true);
  });
});
