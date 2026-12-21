// T-PERF-2：内嵌字体载荷不再重复复制、@font-face 解析结果按内容缓存（性能第三轮）。
// 改前：resolveWith 每次对 embedded:sans 的 5 MB 载荷做 structuredClone（切到 ability-tether 时主线程 198 ms），
// 而这种载荷本来就不转移、postMessage 还会再复制一次；parseFontFaces 每次重跑正则（43 ms）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ResourcePayload, VectorFontSetPayload } from '../../packages/template-sdk/src/index';
import { copyForTransfer, payloadBuffers } from '../../apps/desktop/src/renderer/engine-host/payload-buffers';
import { parseFontFaces, parseFontFacesCached } from '../../packages/ui/src/lib/embedded-sans';

const FONTSOURCE = join(__dirname, '../../packages/ui/node_modules/@fontsource');
const css = (pkg: string, weight: number) => readFileSync(join(FONTSOURCE, pkg, `${weight}.css`), 'utf8');

function vectorSet(): VectorFontSetPayload {
  return {
    kind: 'vector-set',
    faces: Array.from({ length: 200 }, (_, i) => ({ group: i < 20 ? 'latin' : 'cjk', weight: i % 2 ? 600 : 500, unicodeRange: 'U+4E00-9FFF', data: new Uint8Array(25_000).fill(i & 0xff) }) as const),
  };
}

describe('T-PERF-2 内嵌字体载荷', () => {
  it('没有可转移缓冲的载荷原样交出（不复制）；有转移缓冲的照旧复制，转移不会弄坏缓存', () => {
    const set = vectorSet();
    expect(payloadBuffers(set)).toEqual([]);
    expect(copyForTransfer(set)).toBe(set);
    const sound: ResourcePayload = { kind: 'sound', variants: [] } as unknown as ResourcePayload;
    expect(copyForTransfer(sound)).toBe(sound);

    const cached: ResourcePayload = { kind: 'rgba', width: 2, height: 1, data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) };
    const copy = copyForTransfer(cached);
    expect(copy).not.toBe(cached);
    const moved = payloadBuffers(copy);
    expect(moved.length).toBe(1);
    expect(moved[0]).not.toBe((cached as { data: Uint8Array }).data.buffer);
    // 模拟交给 Worker：转移副本的缓冲，缓存里那份不受影响
    structuredClone(copy, { transfer: moved });
    expect(moved[0]!.byteLength).toBe(0);
    expect([...(cached as { data: Uint8Array }).data]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('5 MB 的矢量字体集：交出去不再花复制的时间', () => {
    const set = vectorSet();
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) copyForTransfer(set);
    const skipped = performance.now() - t0;
    const t1 = performance.now();
    for (let i = 0; i < 20; i++) structuredClone(set);
    const cloned = performance.now() - t1;
    console.log(`[T-PERF-2] 20 次交出 5 MB 字体集：改后 ${skipped.toFixed(2)} ms，改前（structuredClone）${cloned.toFixed(1)} ms`);
    expect(skipped).toBeLessThan(cloned);
  });

  it('parseFontFaces 的结果按样式表内容缓存：同一份内容第二次直接命中，内容变了重新解析', () => {
    const plex = css('ibm-plex-sans', 500);
    const noto = css('noto-sans-sc', 600);
    const a = parseFontFacesCached(noto, 'cjk', 600);
    expect(a).toEqual(parseFontFaces(noto, 'cjk', 600));
    expect(a.length).toBeGreaterThan(50);
    expect(parseFontFacesCached(noto, 'cjk', 600)).toBe(a);
    // 组或字重不同、内容不同：各是各的
    expect(parseFontFacesCached(noto, 'cjk', 500)).not.toBe(a);
    expect(parseFontFacesCached(plex, 'latin', 500)).toEqual(parseFontFaces(plex, 'latin', 500));
    const edited = noto.replace('U+', 'U+0000-0001,U+');
    const b = parseFontFacesCached(edited, 'cjk', 600);
    expect(b).not.toBe(a);
    expect(b[0]!.unicodeRange.startsWith('U+0000-0001,')).toBe(true);
    // 结果是冻结的：调用方改不了缓存
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a[0])).toBe(true);
  });

  it('缓存有上限，不会随内容变化越积越多', () => {
    const base = css('noto-sans-sc', 500);
    const first = parseFontFacesCached(base, 'cjk', 500);
    for (let i = 0; i < 20; i++) parseFontFacesCached(`${base}\n/* v${i} */`, 'cjk', 500);
    // 最早的那份已经被挤掉，再要会重新解析（内容相同，结果相等但不是同一个数组）
    const again = parseFontFacesCached(base, 'cjk', 500);
    expect(again).toEqual(first);
    expect(again).not.toBe(first);
  });
});
