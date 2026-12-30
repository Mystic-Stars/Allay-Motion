// 模板层的编辑入口。焦点只属于发起操作时选中的那一份实例，读模板期间切换图层不能把焦点抢回来。
import i18next from 'i18next';
import { create } from 'zustand';
import { descendants } from '../../../shared/animation/layers';
import { docDuration } from '../../../shared/animation/resolve';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { setAreas, showTab, useAreas } from './areas';
import { editDuration, editTime, seekEditTime } from './composition';
import { currentAnimation } from './source';
import { useAnimationUi } from './uiState';

interface FocusRequest {
  epoch: number;
  revision: number;
  layer: string;
  selection: readonly string[];
}
export const useTemplateFocus = create<{ request: FocusRequest | null }>(() => ({ request: null }));

export function isCurrentFocus(request: FocusRequest): boolean {
  const ui = useAnimationUi.getState();
  const project = useProjectStore.getState();
  const area = useAreas.getState();
  return request === useTemplateFocus.getState().request && request.epoch === project.epoch && request.revision === project.revision &&
    request.layer === ui.layer && request.selection === ui.layers && !area.query && area.max === null;
}

/** 双击已插入的实例才移动键盘焦点，插入后保留模板库焦点，方便继续挑下一张。 */
export function inspectTemplateLayer(id: string, inserted = false): boolean {
  const current = currentAnimation();
  if (!current || current.doc.cover) return false;
  const layer = current.doc.layers.find((l) => l.id === id);
  if (layer?.type !== 'template') return false;
  const ui = useAnimationUi.getState();
  if (ui.inside && !descendants(current.doc, ui.inside).includes(id)) return false;
  if (current.issues.length || layer.locked) {
    notify('info', i18next.t(current.issues.length ? 'layersFlow.invalidDoc' : 'layersFlow.layerLocked'));
    return false;
  }
  const project = useProjectStore.getState();
  const from = Math.max(0, layer.from ?? 0);
  const duration = editDuration(current.doc, ui.inside);
  const to = Math.min(duration, layer.to ?? duration);
  const time = editTime();
  const transport = useTransportStore.getState();
  transport.setPlaying(false);
  useAreas.setState({ max: null });
  setAreas({ side: true });
  ui.select({ layer: id, key: null });
  showTab('content');
  // 新建或改完时长就点模板时，预览 Worker 可能还没送回新时长；旧时间轴不能把落点截到片头。
  if (to > from && (inserted || time <= from || time >= to)) {
    const total = docDuration(current.doc);
    if (transport.duration !== total) transport.setTimeline(total, current.doc.cutTime);
    seekEditTime((from + to) / 2);
  }
  useTemplateFocus.setState({ request: inserted ? null : { epoch: project.epoch, revision: project.revision, layer: id, selection: useAnimationUi.getState().layers } });
  return true;
}
