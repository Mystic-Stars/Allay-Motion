// 本地连接对动画脚本的操作（docs/animation-editor.md 15.11）：读、写、试跑、转成关键帧。
// 写之前总要先跑一遍：跑不起来就不写，原因带行列。打开的工程里带来、用户还没同意的脚本，客户端不能跑也不能换掉。
import { DEFAULT_BAKE_TOLERANCE } from '../../shared/animation/bake';
import type { AnimationDoc } from '../../shared/animation/schema';
import { compileScript, type ScriptIssue, type ScriptValue } from '../../shared/animation/script';
import type { AnimationAction, AnimationResult } from '../../shared/local-animation';
import type { ScriptReport } from '@allay/template-sdk';
import { scriptTrusted } from '../engine-host/anim-script';
import { bakeCurrentScript } from '../features/animation/bakeCurrent';
import { tryScript } from '../features/animation/scriptTrial';
import { useScriptStatus } from '../features/preview/previewScript';
import { useProjectStore } from '../stores/projectStore';
import type { TemplateSource } from '../templates/catalog';

type Project = ReturnType<typeof useProjectStore.getState> & { template: TemplateSource };
type SetArgs = Extract<AnimationAction, { name: 'set_script' }>['args'];

const invalid = (path: string, message: string): AnimationResult => ({ error: 'invalid', issues: [{ path, message: message.slice(0, 500) }] });
const where = ({ line, column, message }: ScriptIssue) => `${line === undefined ? '' : `line ${line}${column === undefined ? '' : `, column ${column}`}: `}${message}`;
const codeOf = (doc: AnimationDoc) => (doc.script?.code.trim() ? doc.script.code : null);
/** 打开的工程里带来、用户还没点“运行脚本”的 */
const waiting = (doc: AnimationDoc) => {
  const code = codeOf(doc);
  return code !== null && !scriptTrusted(code);
};
const WAITING = 'this animation came with a script that the user has not allowed to run yet. Ask the user to press "Run script" in the app, or to remove it';

/** 换整份文档、改顶层字段时：脚本要编译得过，等着同意的那段不能动 */
export function scriptGate(doc: AnimationDoc, next: unknown): AnimationResult | null {
  const script = (next as { script?: { code?: unknown } } | null)?.script;
  const code = typeof script?.code === 'string' ? script.code : undefined;
  if (code === doc.script?.code) return null;
  if (waiting(doc)) return invalid('script', WAITING);
  if (!code?.trim()) return null;
  const compiled = compileScript(code);
  return compiled.ok ? null : invalid('script.code', where(compiled.issues[0]!));
}

const paramsOf = (doc: AnimationDoc) => {
  const code = codeOf(doc);
  const compiled = code === null ? null : compileScript(code);
  return compiled?.ok ? compiled.params.map((p) => ({ ...p, value: (doc.script?.values?.[p.key] ?? p.default) as ScriptValue })) : [];
};
const ran = (report: ScriptReport | null) => (report ? { controls: report.controlled, logs: report.logs.slice(0, 200).map((l) => l.slice(0, 1000)) } : {});

export function readScript(): AnimationResult {
  const { revision, template } = useProjectStore.getState();
  const doc = template!.animation!.doc;
  const code = codeOf(doc);
  if (code === null) return { revision, code: null, status: 'none', params: [] };
  if (waiting(doc)) return { revision, code, status: 'waiting', params: [], issues: [{ path: 'code', message: WAITING }] };
  const { issue, report } = useScriptStatus.getState();
  return { revision, code, status: issue ? 'failing' : 'running', ...(issue && { issues: [{ path: 'code', message: where(issue).slice(0, 500) }] }), params: paramsOf(doc), ...ran(report) };
}

/** 参数取值对不对得上声明；对得上时给出新的取值表 */
function settings(doc: AnimationDoc, values: SetArgs['values']): { values: Record<string, ScriptValue> } | AnimationResult {
  const out: Record<string, ScriptValue> = { ...doc.script?.values };
  const declared = new Map(paramsOf(doc).map((p) => [p.key, p]));
  for (const [key, value] of Object.entries(values ?? {})) {
    const param = declared.get(key);
    if (!param) return invalid(`values.${key}`, `the script declares no such param; it has ${[...declared.keys()].join(', ') || 'none'}`);
    if (value === null || value === undefined) {
      delete out[key];
      continue;
    }
    if (typeof value !== typeof param.default) return invalid(`values.${key}`, `must be a ${typeof param.default}`);
    if (typeof value === 'number' && (value < (param.min ?? -Infinity) || value > (param.max ?? Infinity))) return invalid(`values.${key}`, `must be from ${param.min ?? '-∞'} to ${param.max ?? '∞'}`);
    if (param.options && !param.options.includes(String(value))) return invalid(`values.${key}`, `must be one of ${param.options.join(', ')}`);
    out[key] = value;
  }
  // 换了代码以后已经不声明的，不留着
  for (const key of Object.keys(out)) if (!declared.has(key)) delete out[key];
  return { values: out };
}

export async function setScript(project: Project, { code, values, dryRun = false }: SetArgs, held: () => boolean, write: (doc: AnimationDoc) => AnimationResult): Promise<AnimationResult> {
  const { doc } = project.template.animation!;
  if (waiting(doc)) return invalid('script', WAITING);
  if (code === null || code?.trim() === '') {
    if (values) return invalid('values', 'cannot be combined with removing the script');
    const next = { ...doc };
    delete next.script;
    const result: AnimationResult = dryRun ? { revision: project.revision } : write(next);
    return 'error' in result ? result : { revision: useProjectStore.getState().revision, dryRun, params: [] };
  }
  if (code === undefined && codeOf(doc) === null) return invalid('code', 'the animation has no script yet, so give the code');
  const wanted = code ?? doc.script!.code;
  const compiled = compileScript(wanted);
  if (!compiled.ok) return invalid('code', where(compiled.issues[0]!));
  let next: AnimationDoc = { ...doc, script: { ...doc.script, code: wanted } };
  const set = settings(next, values);
  if (!('values' in set)) return set as AnimationResult;
  const kept = set.values as Record<string, ScriptValue>;
  next = { ...doc, script: { code: wanted, ...(Object.keys(kept).length > 0 && { values: kept }) } };
  const trial = await tryScript(project, next);
  if (!held()) return { error: 'inactive' };
  if (!trial.ok) return invalid('code', where(trial.issue));
  const result: AnimationResult = dryRun ? { revision: project.revision } : write(next);
  if ('error' in result) return result;
  const notes = 'notes' in result ? result.notes : undefined;
  return { revision: useProjectStore.getState().revision, dryRun, msPerFrame: trial.msPerFrame, params: paramsOf(next), ...ran(trial.report), ...(notes && { notes }) };
}

export async function bakeScriptFor(tolerance: number | undefined, mayWrite: () => boolean, held: () => boolean, done: () => void): Promise<AnimationResult> {
  const out = await bakeCurrentScript(tolerance ?? DEFAULT_BAKE_TOLERANCE, { source: 'main', lng: 'en', mayWrite });
  if (!held()) return { error: 'inactive' };
  const { revision } = useProjectStore.getState();
  if (out.ok) {
    done();
    return { revision, keys: out.keys, bakedLayers: out.layers };
  }
  if (out.reason === 'changed') return { error: 'conflict', revision };
  if (out.reason === 'busy') return { error: 'busy' };
  if (out.reason === 'too-large') return { error: 'tooLarge' };
  return invalid('script', out.text);
}
