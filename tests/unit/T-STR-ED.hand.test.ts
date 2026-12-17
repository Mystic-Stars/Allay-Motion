// 第一人称手里的方块（用户 2026-12-08）：位置、挥手、换东西时的放下和举起、跟手滞后、走路摇晃、display。
// 依据游戏 26.1.2 代码（本机核对），期望值在测试里按规则另算。
import { describe, expect, it } from 'vitest';
import { bobMatrix, DEFAULT_BLOCK_DISPLAY, firstModelOf, handMatrix, identity, itemUsed, mul, newHand, parseDisplay, resolveItemDisplay, rotY, swing, SWING_TICKS, tickHand, translate } from '../../apps/desktop/src/renderer/features/structure-editor/hand';

const still = { speed: 0, onGround: true, moved: 0 };
const view = { xRot: 0, yRot: 0 };
/** 矩阵把一点变到哪里 */
const apply = (m: number[], p: [number, number, number]): [number, number, number] => [0, 1, 2].map((r) => m[r]! * p[0] + m[4 + r]! * p[1] + m[8 + r]! * p[2] + m[12 + r]!) as [number, number, number];

describe('手里方块的位置', () => {
  it('静止、举起、不挥手：方块中心在观察空间 (0.56, −0.52, −0.72)', () => {
    const h = newHand('test:a');
    const c = apply(handMatrix(h, 1, view, DEFAULT_BLOCK_DISPLAY), [0.5, 0.5, 0.5]);
    expect(c[0]).toBeCloseTo(0.56, 6);
    expect(c[1]).toBeCloseTo(-0.52, 6);
    expect(c[2]).toBeCloseTo(-0.72, 6);
  });

  it('举起高度 0 时往下 0.6', () => {
    const h = { ...newHand('test:a'), height: 0, heightO: 0 };
    expect(apply(handMatrix(h, 1, view, DEFAULT_BLOCK_DISPLAY), [0.5, 0.5, 0.5])[1]).toBeCloseTo(-1.12, 6);
  });

  it('display：方块的默认是转 Y 45°、缩到 0.4（边长 0.4）', () => {
    const m = handMatrix(newHand('test:a'), 1, view, DEFAULT_BLOCK_DISPLAY);
    const a = apply(m, [0, 0.5, 0.5]);
    const b = apply(m, [1, 0.5, 0.5]);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeCloseTo(0.4, 6);
  });

  it('读模型的 display：平移 ÷ 16、钳制；沿父模型找；都没有时用默认', async () => {
    expect(parseDisplay({ display: { firstperson_righthand: { rotation: [0, 135, 0], translation: [16, 0, 200], scale: [0.4, 0.4, 9] } } })).toEqual({ rotation: [0, 135, 0], translation: [1, 0, 5], scale: [0.4, 0.4, 4] });
    expect(parseDisplay({})).toBeNull();
    expect(firstModelOf({ variants: { 'facing=north': [{ model: 'test:block/x' }] } })).toBe('test:block/x');
    expect(firstModelOf({ multipart: [{ apply: { model: 'test:block/post' } }] })).toBe('test:block/post');
    const models: Record<string, unknown> = { 'test:block/x': { parent: 'test:block/stairs' }, 'test:block/stairs': { display: { firstperson_righthand: { rotation: [0, 135, 0], scale: [0.4, 0.4, 0.4] } } } };
    const d = await resolveItemDisplay('test:x', async () => ({ variants: { '': { model: 'test:block/x' } } }), async (id) => models[id] ?? null);
    expect(d.rotation).toEqual([0, 135, 0]);
    expect(await resolveItemDisplay('test:y', async () => null, async () => null)).toEqual(DEFAULT_BLOCK_DISPLAY);
  });
});

describe('挥手（6 tick）', () => {
  it('放方块或破坏时开始；6 tick 走完；进度 = 第几 tick / 6', () => {
    let h = swing(newHand('test:a'));
    const progress: number[] = [];
    for (let i = 0; i < SWING_TICKS + 1; i++) {
      h = tickHand(h, 'test:a', view, still);
      progress.push(h.attack);
    }
    expect(progress).toEqual([0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 0]);
    expect(h.swinging).toBe(false);
  });

  it('已经在挥、还没过一半时不重来；过了一半可以重来', () => {
    let h = swing(newHand('test:a'));
    h = tickHand(h, 'test:a', view, still);
    h = tickHand(h, 'test:a', view, still);
    expect(swing(h).swingTime).toBe(h.swingTime);
    h = tickHand(tickHand(h, 'test:a', view, still), 'test:a', view, still);
    expect(swing(h).swingTime).toBe(-1);
  });
});

describe('换东西时放下再举起（每 tick 最多 0.4）', () => {
  it('换了：0.6、0.2、（低于 0.1 前不换）0 → 换成新的，再 0.4、0.8、1', () => {
    let h = newHand('test:a');
    const heights: number[] = [];
    const visible: (string | null)[] = [];
    for (let i = 0; i < 6; i++) {
      h = tickHand(h, 'test:b', view, still);
      heights.push(Math.round(h.height * 100) / 100);
      visible.push(h.visible);
    }
    expect(heights).toEqual([0.6, 0.2, 0, 0.4, 0.8, 1]);
    expect(visible).toEqual(['test:a', 'test:a', 'test:b', 'test:b', 'test:b', 'test:b']);
  });

  it('创造模式放了方块：高度直接变 0，再举起来', () => {
    let h = itemUsed(newHand('test:a'));
    expect(h.height).toBe(0);
    h = tickHand(h, 'test:a', view, still);
    expect(h.height).toBeCloseTo(0.4, 9);
  });
});

describe('跟手滞后和走路摇晃', () => {
  it('xBob、yBob 每 tick 向视角走一半；画的时候转 (视角 − bob) × 0.1°', () => {
    let h = newHand('test:a', 0, 0);
    h = tickHand(h, 'test:a', { xRot: 40, yRot: -20 }, still);
    expect(h.xBob).toBe(20);
    expect(h.yBob).toBe(-10);
    const m = handMatrix(h, 1, { xRot: 40, yRot: -20 }, DEFAULT_BLOCK_DISPLAY);
    const ref = mul(mul(identity(), rotY(0)), translate(0, 0, 0));
    expect(m).not.toEqual(ref);
  });

  it('bob 向 min(0.1, 水平速度) 走 0.4（站在地上时）；走过的距离加 位移 × 0.6；静止时不摇', () => {
    let h = newHand('test:a');
    h = tickHand(h, 'test:a', view, { speed: 0.2, onGround: true, moved: 0.2 });
    expect(h.bob).toBeCloseTo(0.04, 9);
    expect(h.walk).toBeCloseTo(0.12, 9);
    h = tickHand(h, 'test:a', view, { speed: 0.2, onGround: false, moved: 0.2 });
    expect(h.bob).toBeCloseTo(0.024, 9);
    bobMatrix(newHand('test:a'), 1).forEach((v, i) => expect(v).toBeCloseTo(identity()[i]!, 12));
  });
});
