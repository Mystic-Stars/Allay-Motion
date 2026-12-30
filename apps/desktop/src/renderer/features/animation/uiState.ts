// 动画工作区不持久化的界面状态：选中的图层、关键帧（可以多选）、音效，时间轴的视图（关键帧 / 曲线），
// 吸附开关，关键帧的剪贴板，代码面板开没开，时间轴里展开了哪些图层。
import { createRef } from 'react';
import { create } from 'zustand';
import type { KeyClipboard, KeyRef } from '../../../shared/animation/edit';
import { sameKey } from '../../../shared/animation/edit';
import type { AnimProp } from '../../../shared/animation/schema';
import type { TimeView } from '../../../shared/animation/time-view';

// 轨道与检查器由两个面板分别挂载，当前窗口只有一个镜头检查器。
export const cameraInspector = createRef<HTMLDivElement>();

export interface KeySelection {
  layer: string;
  prop: AnimProp;
  /** 关键帧的时刻（按时刻认，增删关键帧后下标会变） */
  t: number;
}

export type TimelineView = 'keys' | 'graph' | 'clips';
export type GraphMode = 'value' | 'speed';

interface AnimationUiState {
  layer: string | null;
  shapePoint: { layer: string; index: number } | null;
  /** 在画面上摆这个模型的骨骼（BoneOverlay）；换了选中的就作废 */
  pose: { layer: string; bone: string | null } | null;
  /** 正在画面上挑这个结构图层里的一格（CellOverlay）；换了选中的就作废 */
  picking: string | null;
  /** 选中的全部图层（多选；layer 是其中最后点中的那个） */
  layers: string[];
  /** 最后点中的那个关键帧（右栏显示它的数值和缓动） */
  key: KeySelection | null;
  /** 选中的全部关键帧（多选、框选） */
  keys: KeyRef[];
  /** 选中的音效 id */
  sound: string | null;
  codeOpen: boolean;
  /** 代码面板显示哪一页：整份动画的文本，或者脚本 */
  codeTab: 'doc' | 'script';
  expanded: Record<string, boolean>;
  /** 大纲里折起来的图层 */
  folded: Record<string, boolean>;
  view: TimelineView;
  graphMode: GraphMode;
  cameraPath: boolean;
  recording: boolean;
  /** 曲线视图里每条曲线各自的纵轴 */
  graphSeparate: boolean;
  /** 拖动时吸附到帧、播放头、别的关键帧（按住 Alt 临时关掉） */
  snap: boolean;
  clipboard: KeyClipboard | null;
  /** 时间轴的可见范围（缩放、滚动；null 是整段）。关键帧视图和曲线视图共用 */
  zoom: TimeView | null;
  /** 双击进入的整组合成：时间轴只列它的子孙，并显示组内时刻（null 是最外层） */
  inside: string | null;
  setInside(id: string | null): void;
  setZoom(zoom: TimeView | null): void;
  select(sel: { layer: string | null; key: KeySelection | null }): void;
  /** 选中一组关键帧；additive 时加进现有的选择（再点一次已选中的就取消它） */
  selectKeys(keys: readonly KeyRef[], mode?: 'replace' | 'add' | 'toggle'): void;
  selectSound(id: string | null): void;
  /** 选中图层：replace 只选这些，toggle 加选或取消（Ctrl），range 从上一个选到这个（Shift，order 是显示顺序） */
  selectLayers(ids: readonly string[], mode?: 'replace' | 'toggle' | 'range', order?: readonly string[]): void;
  setCodeOpen(open: boolean): void;
  toggleExpanded(layer: string): void;
  toggleFolded(layer: string): void;
  setView(view: TimelineView): void;
  setGraphMode(mode: GraphMode): void;
  setGraphSeparate(on: boolean): void;
  setSnap(on: boolean): void;
  setClipboard(clip: KeyClipboard | null): void;
}

export const useAnimationUi = create<AnimationUiState>((set) => ({
  layer: null,
  shapePoint: null,
  pose: null,
  picking: null,
  layers: [],
  key: null,
  keys: [],
  sound: null,
  codeOpen: false,
  codeTab: 'doc',
  expanded: {},
  folded: {},
  view: 'keys',
  graphMode: 'value',
  cameraPath: false,
  recording: false,
  graphSeparate: false,
  snap: true,
  clipboard: null,
  zoom: null,
  inside: null,
  setInside: (inside) => set({ inside, pose: null, picking: null, shapePoint: null, zoom: null, layer: null, layers: [], key: null, keys: [], sound: null }),
  setZoom: (zoom) => set({ zoom }),
  select: (sel) => set({ ...sel, pose: null, picking: null, layers: sel.layer ? [sel.layer] : [], keys: sel.key ? [sel.key] : [], sound: null }),
  selectLayers: (ids, mode = 'replace', order = []) =>
    set((s) => {
      let next: string[];
      if (mode === 'toggle') {
        next = [...s.layers];
        for (const id of ids) next = next.includes(id) ? next.filter((x) => x !== id) : [...next, id];
      } else if (mode === 'range' && s.layer && ids[0] && order.includes(s.layer) && order.includes(ids[0])) {
        const [a, b] = [order.indexOf(s.layer), order.indexOf(ids[0])].sort((x, y) => x - y);
        next = order.slice(a!, b! + 1);
      } else next = [...ids];
      const last = mode === 'range' ? (ids[0] ?? null) : (next.at(-1) ?? null);
      return { pose: null, picking: null, layers: next, layer: last, key: null, keys: [], sound: null };
    }),
  selectKeys: (keys, mode = 'replace') =>
    set((s) => {
      let next: KeyRef[];
      if (mode === 'replace') next = [...keys];
      else if (mode === 'add') next = [...s.keys, ...keys.filter((k) => !s.keys.some((x) => sameKey(x, k)))];
      else {
        next = [...s.keys];
        for (const k of keys) {
          const i = next.findIndex((x) => sameKey(x, k));
          if (i >= 0) next.splice(i, 1);
          else next.push(k);
        }
      }
      const last = next.at(-1) ?? null;
      return { keys: next, key: last, layer: last?.layer ?? s.layer, layers: last ? [last.layer] : s.layers, sound: null };
    }),
  // 音频与图层互斥。否则复制、拆分、裁切等快捷键会修改上一次点过的图层。
  selectSound: (sound) => set({ sound, key: null, keys: [], layer: null, layers: [], pose: null, picking: null, shapePoint: null }),
  setCodeOpen: (codeOpen) => set({ codeOpen }),
  toggleExpanded: (layer) => set((s) => ({ expanded: { ...s.expanded, [layer]: !s.expanded[layer] } })),
  toggleFolded: (layer) => set((s) => ({ folded: { ...s.folded, [layer]: !s.folded[layer] } })),
  setView: (view) => set({ view }),
  setGraphMode: (graphMode) => set({ graphMode }),
  setGraphSeparate: (graphSeparate) => set({ graphSeparate }),
  setSnap: (snap) => set({ snap }),
  setClipboard: (clipboard) => set({ clipboard }),
}));
