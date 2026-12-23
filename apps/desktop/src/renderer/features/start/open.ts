// 打开“新建”页（docs/06-ui-design.md 6.17）。只是盖在编辑器上面，不动当前工程；点了具体的卡片才换。
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';

export function openStartPage(): void {
  useTransportStore.getState().setPlaying(false);
  useUiStore.setState((s) => ({ startPage: s.startPage ?? 'open', dialog: null, resourcesOpen: false }));
}

export const closeStartPage = (): void => useUiStore.setState({ startPage: null });
