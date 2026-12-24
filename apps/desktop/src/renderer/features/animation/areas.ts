// 动画编辑器的区域和工作区（docs/animation-editor.md 6.24）。大小、开合、停在哪一页记进设置（shared/anim-layout.ts）；
// 哪个区域临时最大化、指针在哪个区域上、属性页跟着选择走，只在这次运行里有效。
import { create } from 'zustand';
import { DOCUMENT_TABS, LAYER_TABS, defaultAnimLayout, type AnimAreas, type AnimWorkspaceId, type DocumentTab, type LayerTab, type PropertyTab } from '../../../shared/anim-layout';
import { DEFAULT_LAYOUT } from '../../../shared/settings';
import { useUiStore } from '../../stores/uiStore';
import { useAnimationUi } from './uiState';

export const AREAS = ['preview', 'outliner', 'properties', 'timeline'] as const;
export type AreaId = (typeof AREAS)[number];

interface AreaState {
  max: AreaId | null;
  /** 指针最后停在哪个区域上：最大化的快捷键作用于它 */
  hovered: AreaId | null;
  /** 主区的位置：最大化的区域铺满它 */
  rect: { left: number; top: number; width: number; height: number } | null;
  /** 临时的属性页：选中关键帧、音效时出现的那两页，或手动打开的全局页。null 时按选择显示记住的那一页 */
  tab: PropertyTab | null;
  /** 属性编辑器的搜索词 */
  query: string;
}

export const useAreas = create<AreaState>(() => ({ max: null, hovered: null, rect: null, tab: null, query: '' }));

const saved = () => useUiStore.getState().settings.layout.anim;

export const useWorkspaceId = (): AnimWorkspaceId => useUiStore((s) => s.settings.layout.anim.workspace);

/** 当前工作区的布局里的一项 */
export const useAnimArea = <K extends keyof AnimAreas>(key: K): AnimAreas[K] => useUiStore((s) => s.settings.layout.anim.areas[s.settings.layout.anim.workspace][key]);

export function currentAreas(): AnimAreas {
  const l = saved();
  return l.areas[l.workspace];
}

export function setAreas(patch: Partial<AnimAreas>): void {
  const l = saved();
  const cur = l.areas[l.workspace];
  if ((Object.keys(patch) as (keyof AnimAreas)[]).every((k) => cur[k] === patch[k])) return;
  useUiStore.getState().setAnimLayout({ areas: { ...l.areas, [l.workspace]: { ...cur, ...patch } } });
}

/** 换工作区：换成它自己记住的布局，再打开这件事最先要看的东西。图层、播放头、选择都不动 */
export function switchWorkspace(workspace: AnimWorkspaceId): void {
  const l = saved();
  useAreas.setState({ max: null });
  if (l.workspace === workspace) return;
  useUiStore.getState().setAnimLayout({ workspace });
  useAnimationUi.getState().setCodeOpen(l.areas[workspace].code);
  if (workspace !== 'light') return;
  // 没选图层时先给镜头；选中了东西就看它的画面设定（没有这一页时属性编辑器自己退到第一页）
  if (useAnimationUi.getState().layer) showTab('look');
  else showTab('camera');
}

/** 恢复默认布局：所有工作区的大小和开合都回到出厂的样子，留在当前工作区 */
export function resetAnimLayout(): void {
  const { workspace } = saved();
  const next = { ...defaultAnimLayout(), workspace };
  useAreas.setState({ max: null, tab: null, query: '' });
  useUiStore.getState().setTimelineHeight(DEFAULT_LAYOUT.timeline);
  useUiStore.getState().setAnimLayout(next);
  useAnimationUi.getState().setCodeOpen(next.areas[workspace].code);
}

export function toggleMaximize(area: AreaId): void {
  const { max } = useAreas.getState();
  // 收起的时间轴最大化时要看得到轨道
  if (max === null && area === 'timeline') setAreas({ tracks: true });
  useAreas.setState({ max: max === null ? area : null });
}

const isDocumentTab = (tab: PropertyTab): tab is DocumentTab => (DOCUMENT_TABS as readonly string[]).includes(tab);
const isLayerTab = (tab: PropertyTab): tab is LayerTab => (LAYER_TABS as readonly string[]).includes(tab);

/**
 * 打开属性编辑器的一页。图层的页和全局的页各自记住（选中图层时、没选时分别回到那里）；选着图层时打开全局的页是临时看一眼，
 * 换选别的图层就回到图层的页——“输出”除外，它停在那里不动，和重排之前一样。
 */
export function showTab(tab: PropertyTab): void {
  const hasLayer = useAnimationUi.getState().layer !== null;
  const { setAnimLayout } = useUiStore.getState();
  if (tab === 'all') setAnimLayout({ layerTab: 'all', documentTab: 'all' });
  else if (isLayerTab(tab)) setAnimLayout({ layerTab: tab, ...(saved().documentTab === 'all' && { documentTab: 'document' }) });
  else if (isDocumentTab(tab)) setAnimLayout({ documentTab: tab, ...(saved().layerTab === 'all' && { layerTab: 'content' }) });
  useAreas.setState({ tab: tab === 'keys' || tab === 'sound' || (hasLayer && isDocumentTab(tab)) ? tab : null, query: '' });
}

let started = false;
/** 启动时调用一次：属性页跟着选择走 */
export function startAreas(): void {
  if (started) return;
  started = true;
  useAnimationUi.subscribe((s, prev) => {
    if (s.codeOpen !== prev.codeOpen) setAreas({ code: s.codeOpen });
    const { tab } = useAreas.getState();
    if (s.sound !== prev.sound) {
      if (s.sound) return useAreas.setState({ tab: 'sound' });
      if (tab === 'sound') return useAreas.setState({ tab: null });
    }
    if (s.keys !== prev.keys) {
      if (s.keys.length > 0 && prev.keys.length === 0 && tab !== 'output' && saved().layerTab !== 'all') return useAreas.setState({ tab: 'keys' });
      if (s.keys.length === 0 && tab === 'keys') return useAreas.setState({ tab: null });
    }
    if (s.layer !== prev.layer && tab !== null && tab !== 'output' && tab !== 'keys' && tab !== 'sound') useAreas.setState({ tab: null });
  });
}
