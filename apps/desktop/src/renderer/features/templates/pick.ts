// 用户点选一个模板（模板库的卡片、命令面板、装好一个模板包）：换过去以后自动从头播一遍，让人看见它是什么。
// 很多模板的第 0 帧按规定是全透明的，停在那里看到的是一片空格子。
//
// - 开着循环（默认）：照常循环播放。
// - 关了循环：播一遍，停在封面用的那一帧，不停在同样全透明的末帧。
// - 减少动效：不播，直接停在那一帧。
// 音效跟着播放走（静音开关照常管用）。连点几个模板只播最后一个：每次点选先停下，旧的那次作废。
// 打开已有工程、启动时的默认工程、撤销都不经过这里，不会自己播起来。
import { usePreviewStore } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { coverTime } from '../gallery/covers-key';
import { previewEngine } from '../preview/previewEngine';
import { selectTemplate } from './actions';

let turn = 0;

const reducedMotion = () => document.documentElement.dataset.reducedMotion === 'true';

export async function pickTemplate(id: string, version: string, locale: string): Promise<boolean> {
  const mine = ++turn;
  const transport = useTransportStore.getState();
  transport.setPlaying(false);
  transport.setTime(0);
  if (!(await selectTemplate(id, version, locale))) return false;
  if (mine === turn) introduce(mine);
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
