import { docDuration } from '../../../shared/animation/resolve';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { useAnimationUi } from '../animation/uiState';

/** 新建、重新打开、崩溃恢复和换模板使用同一套封面初始视图。只改界面，不写工程。 */
export function selectCover(doc: AnimationDoc, firstAdded?: number): void {
  if (!doc.cover) return;
  const transport = useTransportStore.getState();
  transport.setPlaying(false);
  // 新工程的加载是异步的，先同步时长，避免播放头被上一份工程的时长截断。
  transport.setTimeline(docDuration(doc), doc.cutTime);
  transport.setTime(doc.cover.t);
  useUiStore.setState({ leftTab: firstAdded === undefined ? 'covers' : 'coverEdit' });
  const folded = { environment: true, 'environment-b': true };
  useAnimationUi.setState({ zoom: null, view: 'keys', expanded: {}, folded, inside: null, recording: false, shapePoint: null });
  // 叠加时只在新加的那批图层中选人。主角可能已按顺序改名为 hero-1、hero-2 等。
  const layers = doc.layers.slice(firstAdded ?? 0).filter((l) => !l.hidden && !l.locked);
  const target = layers.findLast((l) => l.type === 'player' && /^hero(-\d+)?$/.test(l.id))
    ?? layers.find((l) => l.type === 'text') ?? layers.find((l) => l.type === 'group' && l.id === 'environment') ?? layers.at(-1);
  useAnimationUi.getState().select({ layer: target?.id ?? null, key: null });
}
