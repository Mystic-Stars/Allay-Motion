// 一帧没画出来的原因：预览、导出、封面、本地连接用同一套分类，界面各自给出文案。
import { diagnosticOf } from '@allay/template-sdk';
import type { AnimationDoc } from '../../shared/animation/schema';
import { EngineCrashedError, EngineUnresponsiveError } from './EngineHost';
import { TracedRenderError } from './path-trace';

export const RENDER_FAILURES = ['timeout', 'asset', 'out-of-memory', 'device-lost', 'crashed', 'template'] as const;
export type RenderFailureReason = (typeof RENDER_FAILURES)[number];
export interface RenderFailure {
  reason: RenderFailureReason;
  /** 引擎或模板给的英文细节，已去掉本机路径 */
  detail: string;
}

/** 去掉文字里的本机路径，文件名也不留 */
export function withoutPaths(text: string): string {
  return text
    .replace(/(["'`])(?:file:\/\/|[a-z]:[\\/]|\\\\)[^"'`\n]*\1/gi, '$1…$1')
    .replace(/(?:file:\/\/|(?<![a-z])[a-z]:[\\/]|\\\\)[^\n"'`<>|)]*/gi, '…')
    .replace(/(?<![\w./:-])\/(?:home|Users|tmp|var|private)\/[^\n"'`)]*/g, '…');
}

const CODES: Partial<Record<string, RenderFailureReason>> = {
  'asset-failed': 'asset',
  'out-of-memory': 'out-of-memory',
  'composition-memory': 'out-of-memory',
  'device-lost': 'device-lost',
};

export function renderFailureOf(error: unknown): RenderFailure {
  const detail = withoutPaths(error instanceof Error ? error.message : String(error)).slice(0, 2000);
  if (error instanceof EngineUnresponsiveError) return { reason: 'timeout', detail };
  if (error instanceof EngineCrashedError) return { reason: 'crashed', detail };
  if (error instanceof TracedRenderError && (error.reason === 'out-of-memory' || error.reason === 'device-lost')) return { reason: error.reason, detail };
  return { reason: CODES[diagnosticOf(error)?.code ?? ''] ?? 'template', detail };
}

/** 用着这个素材的图层 */
export function layersUsing(doc: AnimationDoc, { kind, id }: { kind: 'model' | 'structure'; id: string }): AnimationDoc['layers'] {
  return doc.layers.filter((l) => (kind === 'model' ? l.type === 'model' && l.model === id : l.type === 'structure' && l.structure === id));
}

/** 引擎的警告里说哪个素材没有（模型、结构不在库里时不画） */
export function missingAssetsOf(warnings: readonly string[]): { kind: 'model' | 'structure'; id: string }[] {
  const found = new Map<string, { kind: 'model' | 'structure'; id: string }>();
  for (const w of warnings) {
    const m = /^(model|structure) (\S+) is not available$/.exec(w);
    if (m) found.set(m[2]!, { kind: m[1] as 'model' | 'structure', id: m[2]! });
  }
  return [...found.values()];
}
