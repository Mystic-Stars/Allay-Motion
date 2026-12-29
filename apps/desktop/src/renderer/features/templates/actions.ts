// 模板的界面动作：选模板、安装（含试运行）、删除。结果变成窗口底部的提示。
import type { TFunction } from 'i18next';
import type { StageResult, TemplateEntry } from '../../../shared/templates';
import { previewActivity } from '../preview/activity';
import { previewEngine } from '../preview/previewEngine';
import { useNoticeStore } from '../../stores/noticeStore';
import { clearHistory, useProjectStore } from '../../stores/projectStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useTransportStore } from '../../stores/transportStore';
import { DEFAULT_TEMPLATE_ID, readTemplate, type TemplateSource } from '../../templates/catalog';
import { confirmDiscard, projectGuard } from '../project/actions';
import { pickTemplate } from './pick';
import { trialRun, type TrialResult } from './trial';

let latestChoice = 0;
type Values = Readonly<Record<string, unknown>>;

/** 在模板工程里换模板可撤销。离开动画或封面时，新工程不能继承原文件的保存位置和撤销记录。 */
export async function selectTemplate(id: string, version: string, locale: string, params: Values | ((template: TemplateSource) => Values) = {}, mode: 'edit' | 'new' | 'generated' = 'edit', guard?: () => boolean): Promise<boolean> {
  const choice = ++latestChoice;
  const before = useProjectStore.getState();
  const current = () => {
    const s = useProjectStore.getState();
    return choice === latestChoice && before.epoch === s.epoch && before.revision === s.revision && (!guard || guard());
  };
  // 从点下卡片起预览就算“忙”：模板库的封面先让路（preview/activity.ts）
  previewActivity.begin();
  try {
    const source = await readTemplate(id, version);
    if (!source || !current()) return false;
    const values = typeof params === 'function' ? params(source) : params;
    if (mode !== 'edit' || before.template?.animation) {
      if (!(await confirmDiscard()) || !current()) return false;
      useTransportStore.getState().setPlaying(false);
      // 用户输入了说明的作品沿用预览时的画幅与导出设置，换工程、关闭和自动恢复都要保护这份新内容。
      before.reset({ template: source, params: values, name: null, handle: null, locale,
        ...(mode === 'generated' && { unsaved: true, output: before.output, exportSettings: before.exportSettings }) });
      clearHistory();
      useTransportStore.getState().setTime(0);
    } else {
      before.setTemplate(source, values, locale);
    }
    previewEngine.retry();
    return true;
  } finally {
    previewActivity.end();
  }
}

/** 启动时：取模板列表，选旗舰模板的最高版本（没有就选第一个能装载的） */
export async function loadInitialTemplate(locale: string): Promise<void> {
  const current = projectGuard('saveFlow.changed');
  const entries = await useTemplateStore.getState().refresh();
  if (!current()) return;
  const flagship = entries.filter((e) => e.id === DEFAULT_TEMPLATE_ID).reverse();
  const others = entries.filter((e) => e.id !== DEFAULT_TEMPLATE_ID && !e.baseMissing);
  for (const e of [...flagship, ...others]) {
    const source = await readTemplate(e.id, e.version);
    if (!current()) return;
    if (!source) continue;
    // 启动时的默认工程：不算改动，也不进撤销历史
    useProjectStore.getState().reset({ template: source, name: null, handle: null, locale });
    clearHistory();
    previewEngine.retry();
    return;
  }
}

export type InstallOutcome =
  | { kind: 'canceled' }
  | { kind: 'rejected'; code: string; detail: string }
  | { kind: 'installed'; entry: TemplateEntry; trial: Extract<TrialResult, { ok: true }> };

/** 安装的后半段：试运行，通过就提交（4.8 第 4、6 步） */
export async function finishInstall(stage: StageResult, locale: string): Promise<InstallOutcome> {
  if ('canceled' in stage && stage.canceled) return { kind: 'canceled' };
  if (!('ok' in stage)) return { kind: 'canceled' };
  if (!stage.ok) return { kind: 'rejected', code: stage.error.code, detail: stage.error.detail };
  const trial = await trialRun(stage.bundle, { stagingId: stage.stagingId }, locale);
  if (!trial.ok) {
    await window.allay.templates.cancelInstall(stage.stagingId);
    return { kind: 'rejected', code: 'trial-failed', detail: trial.detail };
  }
  const committed = await window.allay.templates.commitInstall(stage.stagingId, { warnings: trial.warnings });
  if (!committed.ok) return { kind: 'rejected', code: committed.error.code, detail: committed.error.detail };
  await useTemplateStore.getState().refresh();
  return { kind: 'installed', entry: committed.entry, trial };
}

function report(t: TFunction, outcome: InstallOutcome): void {
  const notice = useNoticeStore.getState();
  if (outcome.kind === 'canceled') return;
  if (outcome.kind === 'rejected') {
    notice.show('error', t('templates.rejected', { reason: t(`templates.errors.${outcome.code}`), detail: outcome.detail.slice(0, 160) }));
  } else if (outcome.trial.warnings.length > 0) {
    const list = outcome.trial.warnings.map((w) => t(`templates.warnings.${w}`)).join(t('templates.listSeparator'));
    notice.show('info', t('templates.installedWithWarnings', { warnings: list }));
  } else {
    notice.show('info', t('templates.installed'));
  }
}

async function afterInstall(t: TFunction, outcome: InstallOutcome, locale: string): Promise<InstallOutcome> {
  report(t, outcome);
  if (outcome.kind === 'installed' && !outcome.entry.baseMissing) await pickTemplate(outcome.entry.id, outcome.entry.version, locale);
  return outcome;
}

/** “导入模板…”：主进程弹对话框 */
export async function installViaDialog(t: TFunction, locale: string): Promise<InstallOutcome> {
  return afterInstall(t, await finishInstall(await window.allay.templates.install(), locale), locale);
}

/** 拖进窗口的 .allaytpl：路径由 preload 从 File 取（1.6 第 6 条） */
export async function installDroppedTemplate(t: TFunction, file: File, locale: string): Promise<InstallOutcome> {
  let outcome: InstallOutcome;
  try {
    outcome = await finishInstall(await window.allay.templates.installDropped(file), locale);
  } catch {
    outcome = { kind: 'rejected', code: 'not-a-zip', detail: file.name };
  }
  return afterInstall(t, outcome, locale);
}

/** 双击关联的 .allaytpl（M8）：主进程经命令通道发来一次性令牌，路径不经过界面；之后与“导入模板…”相同 */
export async function installAssociatedTemplate(t: TFunction, token: string, locale: string): Promise<InstallOutcome> {
  return afterInstall(t, await finishInstall(await window.allay.templates.installRequested(token), locale), locale);
}

/** 删除用户模板；当前正在用它时换回旗舰模板 */
export async function removeTemplate(id: string, version: string, locale: string): Promise<boolean> {
  const ref = useProjectStore.getState().template?.ref;
  const active = ref?.id === id && ref.version === version;
  const current = projectGuard('saveFlow.changed');
  if (active && (!(await confirmDiscard()) || !current())) return false;
  const removed = await window.allay.templates.remove(id, version);
  // 删除只针对选中的版本。期间有新改动时更新模板库，保留手头的工程和撤销历史。
  if (removed && active && current()) await loadInitialTemplate(locale);
  else await useTemplateStore.getState().refresh();
  return removed;
}
