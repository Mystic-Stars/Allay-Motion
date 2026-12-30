// 与实际导出共用同一份输出规格、取帧方式、声音选择和素材解析。每次只借用一个导出 Worker。
import type { AudioCue, LoadResult } from '@allay/template-sdk';
import i18next from 'i18next';
import { useEffect, useMemo, useState } from 'react';
import { layerWindows } from '../../../shared/animation/schema';
import { resolveDoc } from '../../../shared/animation/resolve';
import type { ProjectMediaItem } from '../../../shared/project-media';
import type { SpaceRequest, SpaceRisk } from '../../../shared/export-space';
import { soundBank } from '../../audio/app-audio';
import { audibleInRange } from '../../audio/mix';
import { voiceWindow } from '../../audio/schedule';
import { soundFileStates } from '../../audio/sound-library';
import { budgetWarnings, checkStructureLayers, type StructureIssue } from '../../engine-host/structure-check';
import { useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { useTransportStore } from '../../stores/transportStore';
import { projectData } from '../project/actions';
import { inspectProjectMedia } from '../project/media';
import { coverCheck, QUALITY_SUBFRAMES, renderMode, type CoverResult } from './exportRunner';
import type { ExportOptions } from './exportTasks';
import { selectFrames } from './selection';
import { visualFallbacks, type VisualFallback } from './visualWarnings';
import { missingSoundNotice } from './soundApproval';

type Project = ReturnType<typeof useProjectStore.getState>;
export type CutCheck = CoverResult | { kind: 'opaque'; frameMs: number | null } | null;

export interface DeliveryCheck {
  cover: CutCheck;
  /** 模板变体的片长可能和当前预览不同，编辑队列范围时按该项取值。 */
  duration: number;
  space: SpaceRequest;
  media: ProjectMediaItem[];
  fallbacks: VisualFallback[];
  structures: StructureIssue[];
  sounds: string[];
  undecodable: string[];
  remote: string[];
  incomplete: boolean;
  invalid: boolean;
}

async function inspectSounds(cues: readonly AudioCue[], from: number, until: number) {
  // 不能删掉起点早于选区、余音仍在选区内的声音。
  const audible = cues.filter((c) => audibleInRange(c, from, until));
  const files = [...new Set(audible.flatMap((c) => c.variant ? [c.variant.file] : []))];
  const [prepared, states] = await Promise.all([soundBank.prepare(audible), soundFileStates(files, false)]);
  const audio = prepared.voices.some((v) => voiceWindow(v, { from, startAt: 0, until, includeTails: true }) !== null);
  return { audio, audible, sounds: prepared.missing, undecodable: prepared.undecodable, remote: files.filter((f) => states[f] === 'remote') };
}

async function inspectItem(project: Project, item: ExportOptions, signal: AbortSignal, web: boolean): Promise<DeliveryCheck> {
  const { template, shader, exportSettings } = project;
  if (!template) throw new Error('no template');
  const params = item.params ?? project.params;
  const output = item.output ?? project.output;
  const render = renderMode(item.render ?? exportSettings.render, shader, template);
  const request = { template, params, output, shader, render, quality: item.quality ?? exportSettings.quality,
    shutterAngle: item.shutterAngle ?? exportSettings.shutterAngle, range: item.range, pass: item.pass };
  const loaded: { value?: LoadResult } = {};
  const cover: CutCheck = await coverCheck(request, signal, (v) => { loaded.value = v; });
  signal.throwIfAborted();
  const duration = loaded.value?.duration ?? useTransportStore.getState().duration;
  const selection = selectFrames(duration, output.fps, loaded.value?.cutTime ?? null, item.range);
  const preset = item.preset ?? exportSettings.preset;
  const space = { preset, ...output, totalFrames: selection?.total ?? 0 };
  const result: DeliveryCheck = { cover, duration, space, media: [], structures: [], sounds: [], undecodable: [], remote: [],
    fallbacks: web ? [] : visualFallbacks(loaded.value?.warnings ?? []), incomplete: cover === null, invalid: !selection };
  if (!selection || web || cover?.kind === 'shader-failed') return result;
  const data = item.params ? projectData(project) : null;
  const from = Math.min(duration, selection.from);
  // 只查选区会用到的图层。首尾帧的运动模糊子帧可能越过选区边界，也需计入。
  const samples = QUALITY_SUBFRAMES[request.quality];
  const pad = (1 - 1 / samples) * request.shutterAngle / 720 / output.fps;
  const picture = { from: Math.max(0, from - pad), to: Math.min(duration, selection.to + pad) };
  const windows = template.animation && item.range ? layerWindows(resolveDoc(template.animation.doc, params).layers) : null;
  const [media, structures, sound] = await Promise.all([
    inspectProjectMedia(data ? { ...data, params } : undefined).catch(() => null),
    checkStructureLayers(template, signal, params, picture).catch(() => null),
    inspectSounds(item.pass ? [] : (loaded.value?.audioCues ?? []), selection.from, selection.from + selection.total / output.fps).catch(() => null),
  ]);
  signal.throwIfAborted();
  result.incomplete ||= !media || !structures || !sound;
  if (sound) {
    const { audio, sounds, remote, undecodable } = sound;
    // 分段时全片有声就保留静音片段的音轨，容量按有声音的可能性估计，启动编码前再以实物核算。
    result.space.audio = audio || (!!item.range && !item.pass && !!loaded.value?.audioCues.some((c) => audibleInRange(c, 0, duration + 1 / output.fps)));
    Object.assign(result, { sounds, remote, undecodable });
  }
  // 未取回的原版音效和未使用的声音参数不应冒充丢失的本地文件。
  result.media = (media ?? []).filter((m) => {
    if (m.previewOnly || (m.status !== 'missing' && m.status !== 'changed')) return false;
    if (windows && m.uses.length && !m.uses.some((u) => !u.layerId || windows(u.layerId).some(([a, b]) => b > picture.from && a <= picture.to))) return false;
    if (m.kind !== 'sound') return true;
    return m.id.startsWith('allay_user:') && !!sound?.audible.some((cue) => cue.sound === m.id);
  });
  result.structures = [...(structures ?? []), ...budgetWarnings(loaded.value?.warnings ?? [], template.animation?.doc)]
    .filter((issue) => issue.code !== 'missing' || !result.media.some((m) => m.kind === 'structure' && m.id === issue.structure));
  return result;
}

/** 串行检查多个规格。同一画布复用检查结果，切换编码格式不用再画一遍。 */
export async function inspectDelivery(project: Project, items: ExportOptions[], signal: AbortSignal, progress: (index: number) => void): Promise<DeliveryCheck[]> {
  const web = (await window.allay.app.info()).platform === 'web';
  const cache = new Map<string, DeliveryCheck>();
  const rows: DeliveryCheck[] = [];
  for (const [i, item] of items.entries()) {
    signal.throwIfAborted();
    progress(i);
    const key = JSON.stringify([item.output, item.range, item.quality, item.shutterAngle, item.render, item.params, item.pass]);
    const check = cache.get(key) ?? await inspectItem(project, item, signal, web);
    cache.set(key, check);
    const preset = item.preset ?? project.exportSettings.preset;
    const cover = preset === 'opaque-mp4' && check.cover && check.cover.kind !== 'shader-failed' ? { kind: 'opaque' as const, frameMs: check.cover.frameMs } : check.cover;
    rows.push({ ...check, cover, space: { ...check.space, preset } });
  }
  return rows;
}

export function useDeliveryChecks(items: ExportOptions[], enabled: boolean, refresh: number) {
  const revision = useProjectStore((s) => s.revision);
  const stamp = useResourceStore((s) => s.state?.stamp);
  const key = useMemo(() => ({ items, revision, stamp, enabled, refresh }), [items, revision, stamp, enabled, refresh]);
  const [result, setResult] = useState<{ key: typeof key; rows?: DeliveryCheck[]; failed?: boolean; index: number } | null>(null);
  useEffect(() => {
    if (!key.enabled) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      void inspectDelivery(useProjectStore.getState(), key.items, ctrl.signal, (index) => setResult({ key, index }))
        .then((rows) => { if (!ctrl.signal.aborted) setResult({ key, rows, index: rows.length }); })
        .catch(() => { if (!ctrl.signal.aborted) setResult({ key, failed: true, index: 0 }); });
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key]);
  // 旧检查即使成功了，也不能在新设置渲染出来与 effect 清理之间的那一帧允许导出。
  return result?.key === key ? result : null;
}

export function summarizeChecks(rows: DeliveryCheck[]) {
  const media = [...new Map(rows.flatMap((r) => r.media).map((m) => [m.kind + ':' + m.id, m])).values()];
  const structures = [...new Map(rows.flatMap((r) => r.structures).map((m) => [m.layerId + ':' + m.structure, m])).values()];
  const sounds = [...new Set(rows.flatMap((r) => r.sounds))];
  const fallbacks = [...new Set(rows.flatMap((r) => r.fallbacks))];
  const undecodable = [...new Set(rows.flatMap((r) => r.undecodable))];
  const remote = [...new Set(rows.flatMap((r) => r.remote))];
  const seams = rows.flatMap(({ cover }, i) => cover?.kind === 'checked' && cover.minAlpha < 255 ? [{ n: i + 1, frame: cover.cutFrame }] : []);
  const incomplete = rows.some((r) => r.incomplete);
  const blocked = rows.some((r) => r.cover?.kind === 'shader-failed' || r.invalid);
  const confirm = incomplete || !!(media.length || structures.length || sounds.length || undecodable.length || seams.length || remote.length);
  return { media, structures, sounds, remote, undecodable, seams, incomplete, blocked, confirm, fallbacks };
}

export type CheckSummary = ReturnType<typeof summarizeChecks>;

/** 信息只在本机的确认框里显示，不返回给外部调用方。 */
export function warningSummary(report: CheckSummary, risk: SpaceRisk) {
  const t = i18next.t.bind(i18next);
  return [
    report.blocked && t('delivery.queue.invalid'),
    report.media.length && t('delivery.check.media', { count: report.media.length }),
    report.structures.length && t('delivery.check.structures', { count: report.structures.length }),
    report.sounds.length && missingSoundNotice(report.sounds),
    ...report.fallbacks.map((kind) => t(`delivery.fallback.${kind}`)),
    report.seams.length && t('delivery.check.seams', { count: report.seams.length }),
    report.incomplete && t('delivery.check.incomplete'),
    risk && t(`delivery.space.${risk}`),
  ].filter(Boolean).join(' ');
}
