// 试跑一段脚本（docs/animation-editor.md 15.11）：另起一个引擎，把整段动画均匀取一遍，工程和预览都不动。
import type { ScriptReport } from '@allay/template-sdk';
import i18next from 'i18next';
import { docDuration } from '../../../shared/animation/resolve';
import { DOC_PARAM, type AnimationDoc } from '../../../shared/animation/schema';
import { compileScript, type ScriptIssue } from '../../../shared/animation/script';
import { addTrusted, scriptIssueOf } from '../../engine-host/anim-script';
import { EngineHost, EngineUnresponsiveError } from '../../engine-host/EngineHost';
import { createResolver } from '../../engine-host/resource-client';
import { openStill } from '../../engine-host/still';
import type { useProjectStore } from '../../stores/projectStore';
import type { TemplateSource } from '../../templates/catalog';

/** 试跑取多少个时刻 */
const MOMENTS = 120;
export type Trial = { ok: true; report: ScriptReport; msPerFrame: number } | { ok: false; issue: ScriptIssue };

/** 跑一遍 doc 里的脚本。脚本以外的错误照样抛出 */
export async function tryScript(project: Pick<ReturnType<typeof useProjectStore.getState>, 'params' | 'output'> & { template: TemplateSource }, doc: AnimationDoc): Promise<Trial> {
  const code = doc.script?.code ?? '';
  const compiled = compileScript(code);
  if (!compiled.ok) return { ok: false, issue: compiled.issues[0]! };
  // 调用方已经确认过：这段是用户允许的客户端自己写的，不是打开的工程里带来的
  addTrusted(code);
  const { template, params, output } = project;
  const host = await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => template.assets) });
  try {
    await openStill(host, { source: { ...template, animation: { ...template.animation!, doc } }, params: { ...params, [DOC_PARAM]: JSON.stringify(doc) }, ...output, maxEdge: 320, locale: i18next.language });
    const length = docDuration(doc);
    const start = performance.now();
    await host.scriptSamples(Array.from({ length: MOMENTS }, (_, i) => (length * i) / (MOMENTS - 1)));
    // 有新写到的属性时会多跑一遍，所以是上限
    const msPerFrame = (performance.now() - start) / MOMENTS;
    return { ok: true, report: (await host.scriptReport()) ?? { controlled: {}, logs: [] }, msPerFrame: Math.round(msPerFrame * 100) / 100 };
  } catch (error) {
    if (error instanceof EngineUnresponsiveError) return { ok: false, issue: { message: 'the script took too long and was stopped' } };
    const issue = scriptIssueOf(error, code);
    if (issue) return { ok: false, issue };
    throw error;
  } finally {
    host.dispose();
  }
}
