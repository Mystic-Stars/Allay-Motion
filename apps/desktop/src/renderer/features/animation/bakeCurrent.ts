// 把脚本转成关键帧（docs/animation-editor.md 15.8）：另起一个引擎逐帧取值，合成关键帧，整份文档一步换上。
import i18next from 'i18next';
import { bakeScript, bakeTimes, type BakeProblem, type BakeResult } from '../../../shared/animation/bake';
import { docDuration } from '../../../shared/animation/resolve';
import { ScriptProblem } from '../../engine-host/anim-script';
import { EngineHost } from '../../engine-host/EngineHost';
import { createResolver } from '../../engine-host/resource-client';
import { openStill } from '../../engine-host/still';
import { useProjectStore, withOrigin, type UndoOrigin } from '../../stores/projectStore';
import { commitDocument } from './source';

export type BakeOutcome = { ok: true; keys: number; layers: number } | { ok: false; reason: 'none' | 'changed' | 'too-large' | 'busy' | BakeProblem['kind'] | 'script'; text: string };

const fail = (reason: Exclude<BakeOutcome, { ok: true }>['reason'], values: Record<string, unknown> = {}): BakeOutcome => ({ ok: false, reason, text: i18next.t(`anim.script.bakeErrors.${reason}`, values) });

let running = false;

export async function bakeCurrentScript(tolerance: number, source: UndoOrigin['source'] = 'ui'): Promise<BakeOutcome> {
  if (running) return fail('busy');
  const { template, params, output } = useProjectStore.getState();
  const animation = template?.animation;
  if (!template || !animation?.doc.script) return fail('none');
  running = true;
  let host: EngineHost | null = null;
  try {
    host = await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => template.assets) });
    // 只取数，不画：画布小一点也不影响脚本里的 stage（设计单位）
    await openStill(host, { source: template, params, width: output.width, height: output.height, fps: output.fps, maxEdge: 320, locale: i18next.language });
    const times = bakeTimes(docDuration(animation.doc), output.fps);
    const samples = await host.scriptSamples(times);
    if (!samples) return fail('none');
    const baked: BakeResult | BakeProblem = bakeScript(animation.doc, times, samples, tolerance);
    if ('kind' in baked) return fail(baked.kind, { ...baked, layer: 'layer' in baked ? (animation.doc.layers.find((l) => l.id === baked.layer)?.name ?? baked.layer) : '' });
    // 取数的这会儿又改了：按旧的写回去会盖掉新的改动
    if (useProjectStore.getState().template?.animation?.doc !== animation.doc) return fail('changed');
    const problem = withOrigin({ labelKey: 'anim.history.bakeScript', source }, () => commitDocument(baked.doc));
    if (problem === 'too-large') return fail('too-large');
    if (problem && 'compositions' in problem) return fail('too-large');
    if (problem) throw new Error(problem.issues[0]?.message ?? 'invalid document');
    return { ok: true, keys: baked.keys, layers: baked.layers };
  } catch (error) {
    if (error instanceof ScriptProblem) return { ok: false, reason: 'script', text: error.text };
    console.error('[anim-script] bake failed', error);
    return fail('script', { message: error instanceof Error ? error.message : String(error) });
  } finally {
    host?.dispose();
    running = false;
  }
}
