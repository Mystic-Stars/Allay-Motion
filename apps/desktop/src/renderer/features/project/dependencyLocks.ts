import { isValidVersion, sameValue, sanitizeParams, type ParamValues } from '@allay/template-sdk';
import i18next from 'i18next';
import type { ProjectData } from '../../../shared/project';
import { ArchiveNameSchema, compareProjectLocks, directTemplates, relevantLocks, type ProjectLock } from '../../../shared/project-lock';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { currentStamp, useResourceStore } from '../../stores/resourceStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useUiStore } from '../../stores/uiStore';
import type { TemplateSource } from '../../templates/catalog';
import { pendingCode } from '../animation/codeText';
import { askChoice } from './confirm';

type State = ReturnType<typeof useProjectStore.getState>;
type Snapshot = (s: State) => ProjectData | null;

/** 只有旧名称而且已不一致的资源包不能直接登记成当前包；旧记录没有哈希，明确标为无法核验。 */
export function lockAtOpen(data: ProjectData, actual: TemplateSource['ref'], now: string[]): ProjectLock | undefined {
  if (data.dependencyLock) return data.dependencyLock;
  const fallback = !data.animation && data.template.version !== actual.version;
  const old = data.resourceHint.filter((s) => s !== 'builtin');
  const current = now.filter((s) => s !== 'builtin');
  const different = old.length > 0 && JSON.stringify(old) !== JSON.stringify(current);
  if (!fallback && !different) return undefined;
  const stack: NonNullable<ProjectLock['stack']> = [];
  for (const item of old) {
    if (item === 'vanilla') stack.push({ kind: 'vanilla', name: 'vanilla', version: '', hash: null });
    if (item.startsWith('pack:') && ArchiveNameSchema.safeParse(item.slice(5)).success) {
      stack.push({ kind: 'pack', name: item.slice(5), version: '', hash: null });
    }
  }
  return { formatVersion: 1, templates: fallback && isValidVersion(data.template.version) ? [{ ...data.template, hash: null }] : [], stack: !stack.length && old.length ? null : stack };
}

export function keepTemplateValues(template: TemplateSource, data: ProjectData, params: ParamValues): TemplateSource {
  if (template.animation || (!data.dependencyLock && template.ref.version === data.template.version)) return template;
  const shown = sanitizeParams(template.params, params, { locale: i18next.language });
  // 缺失的结构由 offlineStructures 单独保留，用户显式改回默认值时必须能清除原来的引用。
  return { ...template, storedProject: { ref: data.template, raw: params, shown } };
}

/** 未编辑过的参数仍保存原始值，包括新模板已经不认识的字段。 */
export function projectValues(template: TemplateSource, values: ParamValues, diff: ParamValues): ParamValues {
  const original = template.storedProject;
  if (!original) return { ...diff, ...template.offlineStructures };
  const result = { ...original.raw };
  for (const [key, value] of Object.entries(values)) {
    if (!sameValue(value, original.shown[key])) result[key] = value;
  }
  return { ...result, ...template.offlineStructures };
}

export const completeLock = (lock: ProjectLock) => !!lock.stack && lock.stack.every((r) => r.hash) && lock.templates.every((r) => r.hash);

export async function checkProjectLock(data: ProjectData, actual: TemplateSource['ref'], refresh: boolean) {
  const expected = data.dependencyLock;
  if (!expected) return null;
  // 核对临时用于预览的实际模板，不能把文件里的旧引用误当成本机已经装好的版本。
  const result = await window.allay.project.archive({ action: 'dependencies', data: { ...data, template: actual }, refresh });
  if (result.status !== 'dependencies') return null;
  const before = { ...expected, templates: relevantLocks(directTemplates(data), expected.templates) };
  const current = result.current;
  return { current, ...compareProjectLocks(before, current) };
}

export type LockReport = NonNullable<Awaited<ReturnType<typeof checkProjectLock>>>;

/** 等用户确认后再核对一次，期间即使外部客户端编辑了当前项目也不能用过时结果改写锁定记录。 */
export async function adoptProjectLock(initial: State, data: ProjectData, approved: ProjectLock): Promise<'done' | 'cancel' | 'stale'> {
  const stamp = currentStamp();
  const template = initial.template;
  const unchanged = () => {
    const now = useProjectStore.getState();
    return now.epoch === initial.epoch && now.revision === initial.revision && now.template === template
      && stamp === currentStamp() && useUiStore.getState().dialog === 'projectMedia' && !pendingCode();
  };
  if (!template || template.animation?.issues.length || !unchanged() || !completeLock(approved)) return 'stale';
  const answer = await askChoice({
    title: i18next.t('archiveFlow.lock.confirmTitle'),
    body: i18next.t('archiveFlow.lock.confirmBody'),
    choices: [{ id: 'adopt', label: i18next.t('archiveFlow.lock.adopt'), testId: 'project-lock-confirm' }],
  });
  if (answer !== 'adopt') return 'cancel';
  if (!unchanged()) return 'stale';
  const next = await checkProjectLock(data, template.ref, true);
  if (!unchanged() || !next || JSON.stringify(next.current) !== JSON.stringify(approved)) return 'stale';
  const { storedProject: _old, ...adopted } = template;
  // 和其它媒体替换一样，通过单次模板状态变化记录撤销。不会安装模板或切换资源。
  useProjectStore.setState({
    template: { ...adopted, adoptedVersions: true }, dependencyLock: next.current, revision: initial.revision + 1,
    origin: { source: 'ui', labelKey: 'archiveFlow.lock.adopt' },
  });
  return 'done';
}

let stop: (() => void) | undefined;

/** 核对不阻塞打开或保存。只在打开、资源栈变化、已用模板的版本或内容变更时运行。 */
export function watchProjectLock(read: Snapshot, opening: boolean, onOpenIssue?: (message: string) => void): void {
  stop?.();
  const initial = useProjectStore.getState();
  if (!initial.dependencyLock || typeof window.allay?.project?.archive !== 'function') return;
  const epoch = initial.epoch;
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  const check = async (fresh: boolean) => {
    const mine = ++generation;
    const s = useProjectStore.getState();
    if (!active || s.epoch !== epoch || !s.template) return;
    const data = read(s);
    if (!data?.dependencyLock) return;
    const report = await checkProjectLock(data, s.template.ref, fresh).catch(() => null);
    const now = useProjectStore.getState();
    if (!active || mine !== generation || now.epoch !== epoch || data.dependencyLock !== now.dependencyLock) return;
    if (s.revision !== now.revision) { schedule(); return; }
    const message = !report ? i18next.t('archiveFlow.lock.failed')
      : report.issues.length ? i18next.t('archiveFlow.lock.notice', { issues: report.issues.length }) : '';
    if (message) {
      if (fresh && onOpenIssue) onOpenIssue(message);
      else notify('info', message);
    }
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void check(false), 250);
  };
  const releaseLayers = useResourceStore.subscribe((s, prev) => { if (s.state?.stamp !== prev.state?.stamp) schedule(); });
  const releaseTemplates = useTemplateStore.subscribe((s, prev) => {
    const ids = new Set(useProjectStore.getState().dependencyLock?.templates.map((r) => r.id));
    const relevant = (es: typeof s.entries) => es.filter((e) => ids.has(e.id)).map((e) => e.id + '@' + e.version + ':' + e.contentHash).join(',');
    if (relevant(s.entries) !== relevant(prev.entries)) schedule();
  });
  const releaseProject = useProjectStore.subscribe((s, prev) => {
    if (s.epoch !== epoch) stop?.();
    else if (s.dependencyLock !== prev.dependencyLock) schedule();
  });
  stop = () => {
    active = false;
    clearTimeout(timer);
    releaseLayers();
    releaseTemplates();
    releaseProject();
    stop = undefined;
  };
  if (opening) void check(true);
  else if (!completeLock(initial.dependencyLock)) schedule();
}
