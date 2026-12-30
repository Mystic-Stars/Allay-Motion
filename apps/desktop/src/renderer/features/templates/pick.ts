// 用户点选一个模板（模板库的卡片、命令面板、装好一个模板包）：换过去以后自动从头播一遍，让人看见它是什么。
// 很多模板的第 0 帧按规定是全透明的，停在那里看到的是一片空格子。
//
// - 开着循环（默认）：照常循环播放。
// - 关了循环：播一遍，停在封面用的那一帧，不停在同样全透明的末帧。
// - 减少动效：不播，直接停在那一帧。
// 音效跟着播放走（静音开关照常管用）。连点几个模板只播最后一个：每次点选先停下，旧的那次作废。
// 打开已有工程、启动时的默认工程、撤销都不经过这里，不会自己播起来。
import { applyPreset } from '@allay/template-sdk';
import i18next from 'i18next';
import type { PresetEntry } from '../../../shared/templates';
import { usePreviewStore } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useTransportStore } from '../../stores/transportStore';
import { localized } from '../../templates/catalog';
import { askChoice } from '../project/confirm';
import { coverTime } from '../gallery/covers-key';
import { insertTemplateLayer } from '../animation/templateLayers';
import { previewEngine } from '../preview/previewEngine';
import { selectTemplate } from './actions';

let turn = 0;

const reducedMotion = () => document.documentElement.dataset.reducedMotion === 'true';

/** 新建页的无素材示例。只关闭这份工程里的原版音效，保留用户的播放和素材偏好。 */
export async function trySilentExample(id: string, version: string, locale: string): Promise<boolean> {
  const mine = ++turn;
  const ok = await selectTemplate(id, version, locale, (source) => Object.fromEntries(source.params.filter((p) => p.type === 'sound').map((p) => [p.key, null])), 'new');
  if (ok && mine === turn) introduce(mine);
  return ok;
}

/** 从用户填写的参数生成独立模板工程。直接进入导出设置时不在对话框背后播放。 */
export async function createTemplateClip(preset: PresetEntry, locale: string, playPreview: boolean): Promise<boolean> {
  const mine = ++turn;
  const { id, version } = preset.template;
  const ok = await selectTemplate(id, version, locale, preset.params, 'generated');
  if (ok && mine === turn && playPreview) introduce(mine);
  return ok;
}

export async function pickTemplate(id: string, version: string, locale: string, preset?: PresetEntry): Promise<boolean> {
  const mine = ++turn;
  const start = useProjectStore.getState();
  if (start.template?.animation) {
    const current = () => mine === turn && start.revision === useProjectStore.getState().revision;
    const answer = await askNewProject(id, version, locale, current, preset);
    if (!current() || !answer) return false;
    if (answer === 'insert') return insertTemplateLayer({ id, version }, locale, { preset });
    if (answer === 'edit') return (await import('../animation/commands')).editTemplateAnimation({ id, version });
  } else if (!preset) {
    const transport = useTransportStore.getState();
    transport.setPlaying(false);
    transport.setTime(0);
  }
  if (!(await selectTemplate(id, version, locale, preset ? (source) => applyPreset(source.params, preset, { locale }) : undefined))) return false;
  // 在原模板工程内切预设时保留播放位置。新建工程按模板卡片的方式介绍效果。
  if (mine === turn && (!preset || start.template?.animation)) introduce(mine);
  return true;
}

/** 模板和预设从同一处确认切换。打开模板源码会丢掉预设的参数，所以只在直接点模板时提供。 */
async function askNewProject(id: string, version: string, locale: string, current: () => boolean, preset?: PresetEntry) {
  const entry = useTemplateStore.getState().entries.find((e) => e.id === id && e.version === version);
  if (!entry || entry.baseMissing) return null;
  const editable = !preset && entry.source === 'user' && entry.kind === 'script' && (await window.allay.templates.readAnimation(id, version)).ok;
  if (!current()) return null;
  const name = localized(entry.manifest.name, locale);
  const insertable = !entry.manifest.templateLayers?.length && !useProjectStore.getState().template?.animation?.doc.cover;
  return askChoice({
    title: i18next.t(insertable ? 'layersFlow.choiceTitle' : 'gallery.fromAnimation.title', { name: preset?.name ?? name }),
    body: insertable ? i18next.t('layersFlow.choiceBody', { name }) : preset ? i18next.t('presetFlow.newProject', { name }) : i18next.t('gallery.fromAnimation.body'),
    choices: [
      ...(editable ? [{ id: 'edit' as const, label: i18next.t('gallery.fromAnimation.edit'), variant: 'secondary' as const, testId: 'pick-open-animation' }] : []),
      { id: 'new' as const, label: i18next.t('gallery.fromAnimation.confirm'), ...(insertable && { variant: 'secondary' as const }), testId: 'pick-new-project' },
      ...(insertable ? [{ id: 'insert' as const, label: i18next.t('layersFlow.insert'), testId: 'pick-insert-layer' }] : []),
    ],
  });
}

/** 等这个模板装载好再播；中途换了模板、又点了别的、装载失败，都作罢 */
function introduce(mine: number): void {
  const template = useProjectStore.getState().template;
  let loading = false;
  const step = (): boolean => {
    if (mine !== turn || useProjectStore.getState().template !== template) return true;
    const status = usePreviewStore.getState().status.kind;
    if (status === 'loading' || status === 'starting') loading = true;
    else if (status !== 'ready') return loading;
    else if (previewEngine.loadedProjectRevision === useProjectStore.getState().revision) {
      play();
      return true;
    }
    return false;
  };
  if (step()) return;
  const stop = usePreviewStore.subscribe(() => {
    if (step()) stop();
  });
}

function play(): void {
  const s = useTransportStore.getState();
  // 装载期间用户自己动过播放头或已经开始播：听用户的
  if (s.playing || s.time !== 0 || s.duration <= 0) return;
  const rest = coverTime(s.duration, s.cutTime);
  if (reducedMotion()) s.setTime(rest);
  else s.playOnce(rest);
}
