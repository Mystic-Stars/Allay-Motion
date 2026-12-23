// 用户点选一个模板（模板库的卡片、命令面板、装好一个模板包）：换过去以后自动从头播一遍，让人看见它是什么。
// 很多模板的第 0 帧按规定是全透明的，停在那里看到的是一片空格子。
//
// - 开着循环（默认）：照常循环播放。
// - 关了循环：播一遍，停在封面用的那一帧，不停在同样全透明的末帧。
// - 减少动效：不播，直接停在那一帧。
// 音效跟着播放走（静音开关照常管用）。连点几个模板只播最后一个：每次点选先停下，旧的那次作废。
// 打开已有工程、启动时的默认工程、撤销都不经过这里，不会自己播起来。
import i18next from 'i18next';
import { usePreviewStore } from '../../stores/previewStore';
import { clearHistory, useProjectStore } from '../../stores/projectStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useTransportStore } from '../../stores/transportStore';
import { localized, readTemplate } from '../../templates/catalog';
import { confirmDiscard } from '../project/actions';
import { askChoice } from '../project/confirm';
import { coverTime } from '../gallery/covers-key';
import { previewEngine } from '../preview/previewEngine';
import { selectTemplate } from './actions';

let turn = 0;

const reducedMotion = () => document.documentElement.dataset.reducedMotion === 'true';

export async function pickTemplate(id: string, version: string, locale: string): Promise<boolean> {
  if (useProjectStore.getState().template?.animation) return newFromTemplate(id, version, locale);
  const mine = ++turn;
  const transport = useTransportStore.getState();
  transport.setPlaying(false);
  transport.setTime(0);
  if (!(await selectTemplate(id, version, locale))) return false;
  if (mine === turn) introduce(mine);
  return true;
}

/** 正在做动画时点了一个模板：两者是两份工程，问清楚再换。能在动画里打开的用户模板（带 animation.json）多给一项 */
async function newFromTemplate(id: string, version: string, locale: string): Promise<boolean> {
  const entry = useTemplateStore.getState().entries.find((e) => e.id === id && e.version === version);
  if (!entry) return false;
  const editable = entry.source === 'user' && entry.kind === 'script' && (await window.allay.templates.readAnimation(id, version)).ok;
  const name = localized(entry.manifest.name, locale);
  const answer = await askChoice({
    title: i18next.t('gallery.fromAnimation.title', { name }),
    body: i18next.t('gallery.fromAnimation.body'),
    choices: [
      ...(editable ? [{ id: 'edit' as const, label: i18next.t('gallery.fromAnimation.edit'), variant: 'secondary' as const, testId: 'pick-open-animation' }] : []),
      { id: 'new' as const, label: i18next.t('gallery.fromAnimation.confirm'), testId: 'pick-new-project' },
    ],
  });
  if (answer === 'edit') return (await import('../animation/commands')).editTemplateAnimation({ id, version });
  if (answer !== 'new' || !(await confirmDiscard())) return false;
  const template = await readTemplate(id, version);
  if (!template) return false;
  const mine = ++turn;
  useTransportStore.getState().setPlaying(false);
  useProjectStore.getState().reset({ template, name: null, handle: null, locale });
  clearHistory();
  useTransportStore.getState().setTime(0);
  previewEngine.retry();
  introduce(mine);
  return true;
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
