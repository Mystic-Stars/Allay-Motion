// 资源载荷里可以零拷贝转移给引擎 Worker 的缓冲（EngineHost 转移用，resource-client 据此决定要不要先复制）
import type { ResourcePayload } from '@allay/template-sdk';

/** 载荷里所有可以零拷贝转移的缓冲（去重：同一个 ArrayBuffer 只能列一次） */
export function payloadBuffers(payload: ResourcePayload): ArrayBuffer[] {
  const views: ArrayBufferView[] = [];
  if (payload.kind === 'rgba') views.push(payload.data);
  else if (payload.kind === 'font') {
    for (const p of payload.providers) {
      if (p.type === 'bitmap') views.push(p.image.data);
      else if (p.type === 'glyphs') views.push(p.codepoints, p.metrics, p.offsets, p.bits);
    }
  } else if (payload.kind === 'bdf') views.push(payload.codepoints, payload.metrics, payload.offsets, payload.bits);
  else if (payload.kind === 'vector') views.push(payload.data);
  else if (payload.kind === 'structure') {
    const blocks = (payload.data as { blocks?: unknown } | null)?.blocks;
    const biomes = (payload.data as { biomes?: { cells?: unknown } } | null)?.biomes?.cells;
    if (ArrayBuffer.isView(blocks)) views.push(blocks);
    if (ArrayBuffer.isView(biomes)) views.push(biomes);
  }
  else if (payload.kind === 'model') for (const image of payload.images) views.push(image.data);
  // 'sound'（音效变体表）是普通对象，没有可转移的缓冲
  const set = new Set<ArrayBuffer>();
  for (const v of views) if (v.buffer instanceof ArrayBuffer) set.add(v.buffer);
  return [...set];
}

/**
 * 交给引擎前的副本。有缓冲要零拷贝转移的载荷（贴图、字形表、结构、用户的模型）必须复制，转移后缓存里那份就不能用了；
 * 没有可转移缓冲的（内嵌字体的矢量字体集、音效变体表、物品模型）postMessage 本来就会复制一份，
 * 这里再 structuredClone 一次纯属浪费：embedded:sans 有 5 MB，每个新引擎 Worker 都要多花约 200 ms 主线程（T-PERF-2）
 */
export function copyForTransfer(payload: ResourcePayload): ResourcePayload {
  return payloadBuffers(payload).length > 0 ? structuredClone(payload) : payload;
}
