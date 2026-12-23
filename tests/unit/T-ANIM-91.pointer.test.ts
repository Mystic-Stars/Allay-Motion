import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackPointer } from '../../apps/desktop/src/renderer/features/animation/pointer';

// T-ANIM-91 拖动时合并指针移动（features/animation/pointer.ts）
let frames: Map<number, () => void>;
let target: EventTarget;
const tick = () => {
  const due = [...frames.values()];
  frames.clear();
  for (const f of due) f();
};
const fire = (type: string, x: number, pointerId = 1) => target.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX: x }));

beforeEach(() => {
  frames = new Map();
  target = new EventTarget();
  let n = 0;
  vi.stubGlobal('window', target);
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => (frames.set(++n, f), n));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
});
afterEach(() => vi.unstubAllGlobals());

function track(live?: boolean) {
  const log: string[] = [];
  const cancel = trackPointer({ pointerId: 1 }, { move: (ev) => log.push(`move ${ev.clientX}`), up: (ev) => log.push(`${ev.type} ${ev.clientX}`) }, live ? { live } : undefined);
  return { log, cancel };
}

describe('T-ANIM-91 拖动时合并指针移动', () => {
  it('第一次马上处理；之后隔一帧处理一次，只留最新的位置', () => {
    const { log } = track();
    for (let x = 1; x <= 8; x++) {
      fire('pointermove', x - 0.5);
      fire('pointermove', x);
      tick();
    }
    expect(log).toEqual(['move 0.5', 'move 2', 'move 4', 'move 6', 'move 8']);
  });

  it('停住不动时，最后的位置下一次就处理，不用等下一次移动', () => {
    const { log } = track();
    fire('pointermove', 1);
    fire('pointermove', 2);
    tick();
    tick();
    expect(log).toEqual(['move 1', 'move 2']);
    tick();
    tick();
    tick();
    expect(frames.size).toBe(0);
  });

  it('松手、被系统取消时先处理完最后的位置；别的指针不算', () => {
    for (const end of ['pointerup', 'pointercancel']) {
      const { log } = track();
      fire('pointermove', 1);
      fire('pointermove', 2);
      fire('pointermove', 50, 2);
      fire(end, 9, 2);
      fire(end, 3);
      expect(log).toEqual(['move 1', 'move 2', `${end} 3`]);
      fire('pointermove', 4);
      tick();
      tick();
      expect(log).toHaveLength(3);
      expect(frames.size).toBe(0);
    }
  });

  it('调用方取消（Esc、窗口失焦、处理时发现不能拖）后，留着的位置丢掉，不再有任何回调', () => {
    const { log, cancel } = track();
    fire('pointermove', 1);
    fire('pointermove', 2);
    cancel();
    tick();
    tick();
    fire('pointerup', 3);
    expect(log).toEqual(['move 1']);

    const ups: number[] = [];
    let moves = 0;
    const stop = trackPointer({ pointerId: 1 }, { move: () => { if (++moves === 2) stop(); }, up: (ev) => ups.push(ev.clientX) });
    fire('pointermove', 1);
    fire('pointermove', 2);
    fire('pointerup', 3);
    expect([moves, ups]).toEqual([2, []]);
  });

  it('live：每次移动都处理', () => {
    const { log } = track(true);
    fire('pointermove', 1);
    fire('pointermove', 2);
    expect(log).toEqual(['move 1', 'move 2']);
    expect(frames.size).toBe(0);
  });
});
