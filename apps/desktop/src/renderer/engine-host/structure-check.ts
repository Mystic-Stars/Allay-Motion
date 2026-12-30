// 结构的绘制预算独立于存档的大小限制。读工程时不扫描所有结构，只有打开碎裂和导出预检才查。
import { StructureIdSchema } from '@allay/assets';
import type { StructureBudgetResult } from '@allay/engine';
import { ResourceKindSchema, type ParamValues } from '@allay/template-sdk';
import * as Comlink from 'comlink';
import i18next from 'i18next';
import { z } from 'zod';
import { copyCount, layerWindows, type AnimationDoc } from '../../shared/animation/schema';
import { resolveDoc, type ResolvedLayer } from '../../shared/animation/resolve';
import type { TemplateSource } from '../templates/catalog';
import { payloadBuffers } from './payload-buffers';
import { BudgetResultSchema, type BudgetApi, type MeshRequest, type RequestAsset } from './structure-check-protocol';

type Budget = Extract<StructureBudgetResult, { code: 'budget' }>;
interface LayerRef {
  layerId: string;
  name: string;
  structure: string;
  shatter: boolean;
}

export interface StructureIssue extends LayerRef {
  code: 'missing' | 'budget' | 'failed';
  kind?: Budget['kind'];
  limit?: number;
  parameter?: string;
}
export interface StructureCheck extends LayerRef {
  request: MeshRequest;
}
interface TimeRange { from: number; to: number }

/** 按 ID 而非图层名字对应，允许同一座建筑上两个图层只有一层打开了碎裂。 */
export function budgetWarnings(warnings: readonly string[], doc?: AnimationDoc): StructureIssue[] {
  const issues = new Map<string, StructureIssue>();
  for (const w of warnings) {
    const m = /^structure (\S+) exceeds (triangles|drawCalls) limit (\d{1,9}) on (layer|parameter) ([a-z0-9-]{1,32})$/.exec(w);
    if (!m || !StructureIdSchema.safeParse(m[1]).success) continue;
    const parameter = m[4] === 'parameter' ? m[5]! : undefined;
    const layerId = parameter ? `param-${parameter}` : m[5]!;
    const l = doc?.layers.find((x) => x.id === layerId);
    issues.set(layerId, {
      code: 'budget', layerId, name: l?.name ?? layerId, structure: m[1]!,
      kind: m[2] === 'triangles' ? 'triangles' : 'drawCalls', limit: Number(m[3]), shatter: l?.type === 'structure' && !!l.shatter,
      ...(parameter ? { parameter } : {}),
    });
  }
  return [...issues.values()];
}

export function structureIssueText(issue: StructureIssue): string {
  const { name, kind, limit, code, shatter } = issue;
  if (code !== 'budget' || !kind || !limit) return i18next.t(`worldFlow.${code === 'missing' ? 'missing' : 'failed'}`, { name });
  const fix = kind.startsWith('copy') ? 'fewerCopies' : shatter ? 'noShatter' : kind === 'drawCalls' ? 'fewerTextures' : 'smaller';
  return i18next.t('worldFlow.overBudget', {
    name: issue.parameter ? i18next.t(issue.parameter === 'building' ? 'worldFlow.backBuilding' : 'worldFlow.structure') : name,
    limit: limit.toLocaleString(i18next.language),
    unit: i18next.t(`worldFlow.metric.${kind}`), fix: i18next.t(issue.parameter ? 'worldFlow.fallback' : `worldFlow.${fix}`),
  });
}

/** 与动画运行时 structureDraw 的参数一致。带指定 layerId 时检查用户准备打开的碎裂，即使它现在不可见。 */
export function structureChecks(doc: AnimationDoc, values: ParamValues = {}, range?: TimeRange, layerId?: string): StructureCheck[] {
  if (!doc.layers.some((l) => l.type === 'structure')) return [];
  const { layers } = resolveDoc(doc, values);
  const windows = layerWindows(layers);
  const byId = new Map(layers.map((l) => [l.id, l]));
  const solo = layers.some((l) => l.solo && l.type !== 'cell' && l.type !== 'bone');
  const sources = new Set(layers.flatMap((l) => l.matte ? [l.matte.source] : []));
  function included(l: ResolvedLayer) {
    if (layerId) return l.id === layerId;
    if (l.hidden || !windows(l.id).some(([from, to]) => !range || (to > range.from && from <= range.to))) return false;
    if (!solo || sources.has(l.id)) return true;
    let p: ResolvedLayer | undefined = l;
    for (let i = 0; p && i < layers.length; i++) {
      if (p.solo) return true;
      p = p.parent ? byId.get(p.parent) : undefined;
    }
    return false;
  }
  const cells = new Map<string, NonNullable<MeshRequest['options']['movable']>>();
  for (const l of layers) {
    if (l.type !== 'cell' || !l.parent) continue;
    const keys = Object.keys(l.state ?? {}).sort();
    const state = (l.block || '') + (keys.length > 0 ? `[${keys.map((k) => `${k}=${l.state![k]}`).join(',')}]` : '');
    const list = cells.get(l.parent) ?? [];
    list.push({ at: l.at, ...(state ? { states: [state] } : {}) });
    cells.set(l.parent, list);
  }
  const out: StructureCheck[] = [];
  for (const l of layers) {
    if (l.type !== 'structure' || !l.structure || !included(l)) continue;
    const shatter = !!layerId || !!l.shatter;
    const request: MeshRequest = {
      id: l.structure,
      options: { cutaway: shatter, textures: l.textures, movable: cells.get(l.id) },
      ...(l.repeat ? { copies: copyCount(l.repeat) } : {}),
    };
    out.push({ layerId: l.id, name: l.name, structure: l.structure, shatter, request });
  }
  return out;
}

/** 同一组合只查一次，依次处理避免大存档挤占内存。单个结构失败仍继续查其余图层。 */
export async function verifyStructureChecks(entries: readonly StructureCheck[], inspect: BudgetApi['inspect'], signal?: AbortSignal): Promise<StructureIssue[]> {
  const results = new Map<string, StructureBudgetResult | { code: 'failed' }>();
  const issues: StructureIssue[] = [];
  for (const { request, ...layer } of entries) {
    signal?.throwIfAborted();
    const key = JSON.stringify(request);
    let result = results.get(key);
    if (!result) {
      try {
        result = BudgetResultSchema.parse(await inspect(request));
      } catch {
        result = { code: 'failed' };
      }
      signal?.throwIfAborted();
      results.set(key, result);
    }
    if (result.code !== 'ok') issues.push({ ...layer, ...result });
  }
  return issues;
}

const AssetId = z.string().min(1).max(4096);

export async function checkStructureLayers(
  template: TemplateSource,
  signal?: AbortSignal,
  values: ParamValues = {},
  range?: TimeRange,
  layerId?: string,
): Promise<StructureIssue[]> {
  signal?.throwIfAborted();
  const doc = template.animation?.doc;
  if (!doc) return [];
  const entries = structureChecks(doc, values, range, layerId);
  if (!entries.length) return [];
  let worker: Worker | undefined;
  let api: Comlink.Remote<BudgetApi> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop!: () => void;
  const stopped = new Promise<never>((_, reject) => {
    stop = () => reject(new Error('Structure check stopped'));
  });
  const progress = () => {
    clearTimeout(timer);
    timer = setTimeout(stop, 60_000);
  };
  try {
    const { createResolver } = await import('./resource-client');
    signal?.throwIfAborted();
    const resolve = createResolver(() => template.assets);
    const callback: RequestAsset = async (kind, id) => {
      signal?.throwIfAborted();
      progress();
      const payload = await resolve(ResourceKindSchema.parse(kind), AssetId.parse(id));
      return payload ? Comlink.transfer(payload, payloadBuffers(payload)) : null;
    };
    worker = new Worker(new URL('./structure-check.worker.ts', import.meta.url), { type: 'module', name: 'structure-check' });
    worker.addEventListener('error', stop);
    worker.addEventListener('messageerror', stop);
    signal?.addEventListener('abort', stop, { once: true });
    progress();
    const remote = Comlink.wrap<BudgetApi>(worker);
    api = remote;
    await Promise.race([remote.init(Comlink.proxy(callback)), stopped]);
    return await Promise.race([verifyStructureChecks(entries, (req) => {
      progress();
      return remote.inspect(req);
    }, signal), stopped]);
  } catch {
    signal?.throwIfAborted();
    return entries.map(({ request: _request, ...layer }) => ({ ...layer, code: 'failed' }));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    api?.[Comlink.releaseProxy]();
    worker?.terminate();
  }
}
