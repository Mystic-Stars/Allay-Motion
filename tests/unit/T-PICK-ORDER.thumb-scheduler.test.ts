import { describe, expect, it, vi } from 'vitest';
import { ThumbScheduler, type WaitOptions } from '../../apps/desktop/src/renderer/features/thumbnails/thumb-scheduler';

// T-PICK-ORDER：缩略图先取正看着的；滚走且没开始的撤掉，还有别处在等的不撤；撤掉的能再要；资源栈变了从头来。

/** 能随时放弃的等待 */
const leaver = () => {
  let gone = false;
  return { demand: () => (gone ? ('never' as const) : ('now' as const)), leave: () => void (gone = true) };
};

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function setup(limits = { read: 8, draw: 1 }, cached: string[] = []) {
  const drawn: string[] = [];
  const reads: string[] = [];
  const pending: { key: string; finish(): void; fail(): void }[] = [];
  const onError = vi.fn();
  const s = new ThumbScheduler<string>(onError, limits);
  const ask = (key: string, options?: WaitOptions, version = '') =>
    s.request(
      key,
      {
        read: async () => {
          reads.push(key);
          return cached.includes(key) ? `disk:${key}` : null;
        },
        draw: () =>
          new Promise((resolve, reject) => {
            drawn.push(key);
            pending.push({ key, finish: () => resolve(`drawn${version}:${key}`), fail: () => reject(new Error('broken')) });
          }),
      },
      options,
    );
  const finish = async () => {
    pending.shift()!.finish();
    await flush();
  };
  return { s, ask, drawn, reads, pending, finish, onError };
}

describe('T-PICK-ORDER 缩略图的取图顺序', () => {
  it('每次挑下一张时现看可见范围：滚动之后先画新看到的，预挂的其次，后台重建最后', async () => {
    const t = setup();
    let view = ['a'];
    const demand = (k: string) => ({ demand: () => (view.includes(k) ? ('now' as const) : ('soon' as const)) });
    void t.ask('bg', { background: true });
    for (const k of ['a', 'b', 'c', 'd']) void t.ask(k, demand(k));
    await flush();
    expect(t.drawn).toEqual(['a']);
    view = ['d'];
    for (let i = 0; i < 4; i++) await t.finish();
    expect(t.drawn).toEqual(['a', 'd', 'b', 'c', 'bg']);
  });

  it('放弃的还没开始就不画，得到 null；已经开始的画完', async () => {
    const t = setup();
    const ctl = ['a', 'b', 'c'].map(leaver);
    const got = ['a', 'b', 'c'].map((k, i) => t.ask(k, ctl[i]!));
    await flush();
    ctl[0]!.leave();
    ctl[1]!.leave();
    await t.finish();
    expect(await got[0]).toBe('drawn:a');
    expect(await got[1]).toBeNull();
    expect(t.drawn).toEqual(['a', 'c']);
  });

  it('同一张还有别处在等时不撤，只画一次', async () => {
    const t = setup();
    const l = leaver();
    void t.ask('first');
    const gone = t.ask('x', l);
    const stays = t.ask('x');
    await flush();
    l.leave();
    await t.finish();
    expect(await gone).toBeNull();
    await t.finish();
    expect(await stays).toBe('drawn:x');
    expect(t.drawn).toEqual(['first', 'x']);
  });

  it('撤掉的滚回来再要，照常取到', async () => {
    const t = setup();
    const l = leaver();
    void t.ask('first');
    void t.ask('x', l);
    await flush();
    l.leave();
    const again = t.ask('x');
    await flush();
    await t.finish();
    await t.finish();
    expect(await again).toBe('drawn:x');
    expect(t.s.has('x')).toBe(false);
  });

  it('磁盘缓存里有的不画；同时读和同时画都不超过上限', async () => {
    const t = setup({ read: 2, draw: 3 }, ['hit']);
    expect(await t.ask('hit')).toBe('disk:hit');
    for (const k of ['a', 'b', 'c', 'd', 'e']) void t.ask(k);
    await Promise.resolve();
    expect(t.reads).toEqual(['hit', 'a', 'b']);
    await flush();
    expect(t.drawn).toEqual(['a', 'b', 'c']);
  });

  it('资源栈变了：在等的从头来、得到新的；旧的画完之前不开始画新的', async () => {
    const t = setup({ read: 8, draw: 2 });
    const a = t.ask('a');
    const b = t.ask('b');
    const c = t.ask('c');
    await flush();
    expect(t.drawn).toEqual(['a', 'b']);
    t.s.restart();
    await flush();
    expect(t.reads).toEqual(['a', 'b', 'c', 'a', 'b', 'c']);
    await t.finish();
    expect(t.drawn).toEqual(['a', 'b']);
    // 旧的失败了也不算新的失败
    t.pending.shift()!.fail();
    await flush();
    expect(t.onError).not.toHaveBeenCalled();
    expect(t.drawn).toEqual(['a', 'b', 'a', 'b']);
    for (let i = 0; i < 3; i++) await t.finish();
    expect(await Promise.all([a, b, c])).toEqual(['drawn:a', 'drawn:b', 'drawn:c']);
  });

  it('画坏一张：它得到 null，别的照画，再要时重试', async () => {
    const t = setup();
    const a = t.ask('a');
    const b = t.ask('b');
    await flush();
    t.pending.shift()!.fail();
    await flush();
    expect(await a).toBeNull();
    expect(t.onError).toHaveBeenCalledTimes(1);
    await t.finish();
    expect(await b).toBe('drawn:b');
    void t.ask('a');
    await flush();
    expect(t.drawn).toEqual(['a', 'b', 'a']);
  });
});
