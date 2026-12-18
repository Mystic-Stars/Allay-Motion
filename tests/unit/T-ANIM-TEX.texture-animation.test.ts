// T-ANIM-TEX：动画贴图的当前帧（ctx.resources.animation(texture)，docs/04-templates.md 4.5）和 .mcmeta 的 interpolate。
// 像素级的引擎测试是 T-ANIM-TEX-ENG（tests/engine/m2.spec.ts）。
import { describe, expect, it } from 'vitest';
import { animationFrameAt, animationStateAt, layoutAnimation, parseAnimationMeta, type AnimationLayout } from '../../packages/assets/src/index';
import { displayTexture, EngineResources, mixAnimationFrames, textureAnimation, textureInfo } from '../../packages/engine/src/resources';
import type { SetupContext } from '../../packages/template-sdk/src/index';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

function layoutOf(animation: Record<string, unknown>, width = 16, height = 64): AnimationLayout {
  return layoutAnimation(parseAnimationMeta(JSON.stringify({ animation }))!, width, height)!;
}

/** 4 帧（16 × 64）：第 i 帧的像素是 COLORS[i]，alpha 也各不相同（测 alpha 取当前帧） */
const COLORS: [number, number, number, number][] = [
  [200, 10, 0, 255],
  [0, 100, 250, 128],
  [17, 255, 33, 64],
  [90, 90, 90, 0],
];
function strip(): Uint8Array {
  const data = new Uint8Array(16 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 16; x++) data.set(COLORS[y >> 4]!, (y * 16 + x) * 4);
  return data;
}
function fakeResources(mcmeta: Record<string, string>): EngineResources {
  return new EngineResources(async (kind, id) => {
    if (kind !== 'texture') return null;
    const meta = mcmeta[id];
    return { kind: 'rgba', width: 16, height: 64, data: strip(), ...(meta === undefined ? {} : { mcmeta: meta }) };
  }, () => undefined);
}
const noWarn = () => undefined;

function mixExpected(a: [number, number, number, number], b: [number, number, number, number], mix: number): number[] {
  const d = 1 - mix;
  return [Math.trunc(d * a[0] + (1 - d) * b[0]), Math.trunc(d * a[1] + (1 - d) * b[1]), Math.trunc(d * a[2] + (1 - d) * b[2]), a[3]];
}

describe('T-ANIM-TEX 动画贴图的当前帧', () => {
  it('T-ANIM-TEX-1 animationStateAt 的 index 和 animationFrameAt 处处相同（引擎播放用的就是后者）', () => {
    const layouts = [
      layoutOf({ frametime: 2 }),
      layoutOf({ frametime: 3, interpolate: true }),
      layoutOf({ frametime: 1, frames: [3, { index: 0, time: 4 }, 9, { index: 1 }], interpolate: true }),
      layoutOf({ frames: [2] }),
    ];
    const times = [-1.37, -0.05, 0, 0.049, 0.05, 0.1, 0.3, 0.35, 1 / 3, 0.7, 2.95, 12.345, 1e6, Number.NaN, Infinity];
    for (const layout of layouts) for (const t of times) expect(animationStateAt(layout, t).index).toBe(animationFrameAt(layout, t));
  });

  it('T-ANIM-TEX-2 interpolate：next 是序列里的下一项（循环），mix = 帧内刻数 ÷ 帧长，每刻跳一次；不 interpolate 时 next = index、mix = 0', () => {
    // 游戏里幽匿块（sculk）的写法：frametime 20、interpolate
    const sculk = layoutOf({ frametime: 20, interpolate: true });
    expect(animationStateAt(sculk, 0)).toEqual({ index: 0, next: 1, mix: 0 });
    expect(animationStateAt(sculk, 0.05)).toEqual({ index: 0, next: 1, mix: 1 / 20 });
    expect(animationStateAt(sculk, 0.0999)).toEqual({ index: 0, next: 1, mix: 1 / 20 });
    expect(animationStateAt(sculk, 0.95)).toEqual({ index: 0, next: 1, mix: 19 / 20 });
    expect(animationStateAt(sculk, 1)).toEqual({ index: 1, next: 2, mix: 0 });
    expect(animationStateAt(sculk, 3.5)).toEqual({ index: 3, next: 0, mix: 10 / 20 });
    // 0.3 × 20 落在 6 的下方一点点：同 animationFrameAt 的容差
    expect(animationStateAt(layoutOf({ frametime: 4, interpolate: true }), 0.3)).toEqual({ index: 1, next: 2, mix: 2 / 4 });
    // 每帧时长不同：序列 3(1刻)、0(4刻)、1(1刻)
    const mixed = layoutOf({ frametime: 1, frames: [3, { index: 0, time: 4 }, { index: 1 }], interpolate: true });
    expect([0, 0.05, 0.1, 0.2, 0.25].map((t) => animationStateAt(mixed, t))).toEqual([
      { index: 3, next: 0, mix: 0 },
      { index: 0, next: 1, mix: 0 },
      { index: 0, next: 1, mix: 1 / 4 },
      { index: 0, next: 1, mix: 3 / 4 },
      { index: 1, next: 3, mix: 0 },
    ]);
    const plain = layoutOf({ frametime: 2 });
    for (const t of [0, 0.05, 0.15, 0.33]) {
      const s = animationStateAt(plain, t);
      expect(s.next).toBe(s.index);
      expect(s.mix).toBe(0);
    }
    expect(plain.interpolate).toBe(false);
    expect(sculk.interpolate).toBe(true);
  });

  it('T-ANIM-TEX-3 两帧混合照游戏：RGB 各自 trunc(d × 当前 + (1 − d) × 下一帧)，alpha 取当前帧', () => {
    const layout = layoutOf({ frametime: 20, interpolate: true });
    const info = { id: 'x', pixels: strip(), width: 16, height: 64, frameWidth: 16, frameHeight: 16, animation: layout, nineSlice: null, missing: false };
    for (const [index, next, mix] of [[0, 1, 0], [0, 1, 0.35], [1, 2, 0.95], [3, 0, 0.5], [2, 2, 0.5]] as const) {
      const out = mixAnimationFrames(info, layout, { index, next, mix });
      expect(out.length).toBe(16 * 16 * 4);
      const want = mixExpected(COLORS[index]!, COLORS[next]!, mix);
      for (let i = 0; i < out.length; i += 4) expect(Array.from(out.subarray(i, i + 4))).toEqual(want);
    }
  });

  it('T-ANIM-TEX-4 ctx.resources.animation：offset / repeat 和引擎播放时设在贴图上的一致；静态贴图、占位图、非贴图为 null；越界抛 RangeError', async () => {
    const res = fakeResources({
      'test:anim': JSON.stringify({ animation: { frametime: 2 } }),
      'test:interp': JSON.stringify({ animation: { frametime: 4, interpolate: true } }),
    });
    const tex = await res.texture('test:anim', noWarn);
    const anim = textureAnimation(tex)!;
    expect(anim).toMatchObject({ frameWidth: 16, frameHeight: 16, frameCount: 4, interpolate: false });
    expect(anim.repeat).toEqual([tex.repeat.x, tex.repeat.y]);
    for (const t of [0, 0.1, 0.2, 0.3, 0.45, 7.77]) {
      res.applyAnimations(t);
      const f = anim.frameAt(t);
      expect(anim.offset(f.index)).toEqual([tex.offset.x, tex.offset.y]);
      expect(f).toEqual({ index: animationFrameAt(textureInfo(tex)!.animation!, t), next: f.index, mix: 0 });
    }
    expect(() => anim.offset(4)).toThrow(RangeError);
    expect(() => anim.offset(0.5)).toThrow(RangeError);
    expect(textureAnimation(await res.texture('test:interp', noWarn))!.interpolate).toBe(true);
    expect(textureAnimation(await res.texture('test:still', noWarn))).toBeNull();
    expect(textureAnimation(res.placeholderTexture())).toBeNull();
    expect(textureAnimation({} as Texture)).toBeNull();
  });

  it('T-ANIM-TEX-5 引擎自己的材质：interpolate 的贴图显示混好的当前帧（只由 t 决定，和渲染顺序无关）；模板拿到的整张图不变；其余贴图原样', async () => {
    const res = fakeResources({
      'test:anim': JSON.stringify({ animation: { frametime: 2 } }),
      'test:interp': JSON.stringify({ animation: { frametime: 4, interpolate: true } }),
    });
    const plain = await res.texture('test:anim', noWarn);
    expect(displayTexture(plain)).toBe(plain);
    const still = await res.texture('test:still', noWarn);
    expect(displayTexture(still)).toBe(still);

    const tex = await res.texture('test:interp', noWarn);
    const before = Array.from((tex.image as { data: Uint8Array }).data);
    const display = displayTexture(tex);
    expect(display).not.toBe(tex);
    const image = display.image as { width: number; height: number };
    expect([image.width, image.height]).toEqual([16, 16]);
    const pixel = () => Array.from((display.image as { data: Uint8Array }).data.subarray(0, 4));
    const at = (t: number) => {
      res.applyAnimations(t);
      return pixel();
    };
    // frametime 4：t = 0, 0.05, 0.1, 0.15 是第 0 帧内的第 0–3 刻，mix = 0, 1/4, 2/4, 3/4；t = 0.2 换到第 1 帧
    const seq = [0, 0.05, 0.1, 0.15, 0.2, 0.75].map(at);
    expect(seq).toEqual([
      mixExpected(COLORS[0]!, COLORS[1]!, 0),
      mixExpected(COLORS[0]!, COLORS[1]!, 1 / 4),
      mixExpected(COLORS[0]!, COLORS[1]!, 2 / 4),
      mixExpected(COLORS[0]!, COLORS[1]!, 3 / 4),
      mixExpected(COLORS[1]!, COLORS[2]!, 0),
      mixExpected(COLORS[3]!, COLORS[0]!, 3 / 4),
    ]);
    // 乱序再取一遍，结果相同
    expect([0.75, 0.1, 0.2, 0, 0.15, 0.05].map(at)).toEqual([seq[5], seq[2], seq[4], seq[0], seq[3], seq[1]]);
    // 模板拿到的整张图各帧原样，offset 照旧指向当前帧（不混合）
    expect(Array.from((tex.image as { data: Uint8Array }).data)).toEqual(before);
    res.applyAnimations(0.75);
    expect(textureAnimation(tex)!.offset(textureAnimation(tex)!.frameAt(0.75).index)).toEqual([tex.offset.x, tex.offset.y]);
  });
});
