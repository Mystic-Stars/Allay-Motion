import { create } from 'zustand';
import { sameValue } from '@allay/template-sdk';
import {
  defaultEditorPrefs,
  defaultUiSettings,
  MAX_GROUP_TEMPLATES,
  RECENT_MAX,
  type EditorPrefs,
  type PanelState,
  type RecentKind,
  type Theme,
  type UiSettings,
  type UiSettingsPatch,
} from '../../shared/settings';
import type { AnimLayout } from '../../shared/anim-layout';
import type { ExportPreset } from '../../shared/export';
import { NO_FILTERS, type CategoryTab, type GalleryFilters, type GroupFilter } from '../features/gallery/library';

// uiStore（1.7）：面板宽度、折叠状态、主题、语言，以及编辑器偏好（预览背景、参考线、分组折叠、最近使用）。
// 真正的持久化在主进程的 settings.json（1.6 第 10 条：不用 localStorage）。
// 另外放几个不持久化的界面状态：哪个对话框开着。

export type Side = 'left' | 'right';
export type DialogName = 'newAnimation' | 'animationCanvas' | 'newCover' | 'coverCinematic' | 'coverExport' | 'export' | 'settings' | 'palette' | 'saveTemplate' | 'savePreset' | 'modelTool'
  | 'saveHistory' | 'projectMedia' | 'projectArchive' | 'editorDrafts' | 'dialogue' | 'quality' | 'channelStyle' | 'itemIntro' | null;

interface UiState {
  settings: UiSettings;
  dialog: DialogName;
  /** “新建”页开着（6.17）：launch 是启动时自己出现的，open 是用户叫出来的（可以回到当前工程） */
  startPage: 'launch' | 'open' | null;
  resourcesOpen: boolean;
  /** 设置对话框打开时的页（注册表里设置页的 id，6.11） */
  settingsPage: string;
  /** 首次启动引导开着（第一次启动，或设置里点了“重新运行引导”，6.10） */
  onboardingOpen: boolean;
  /** 新手引导开着（帮助菜单、设置里点了“新手引导”；首次启动引导之后自动出现的那次见 tourVisible，6.14） */
  tourOpen: boolean;
  /** 左右面板当前的标签页（注册表里面板的 id） */
  leftTab: string;
  rightTab: string;
  /** 模板库的搜索词 */
  galleryQuery: string;
  /** 模板库的类别标签和分组筛选（换到“预设”页再回来时保留；不持久化） */
  galleryTab: CategoryTab;
  galleryGroup: GroupFilter;
  galleryFilters: GalleryFilters;
  /** 预设保存、导入后加一，让各处的预设列表重新取 */
  presetsVersion: number;
  /** 模板库的搜索框是否展开（Ctrl+F 或搜索图标） */
  searchOpen: boolean;
  /** 从“导出”分体按钮的下拉里选的格式：打开导出对话框时预先选中 */
  exportPreset: ExportPreset | null;
  /** 导出正在进行（状态栏显示“导出中”） */
  exporting: boolean;
  /** 主进程推来的完整设置（启动、或其他地方改了设置） */
  replace(settings: UiSettings): void;
  setTheme(theme: Theme): void;
  update(patch: Omit<UiSettingsPatch, 'layout' | 'editor'>): void;
  setPanel(side: Side, state: PanelState): void;
  /** 动画时间轴的高度（像素） */
  setTimelineHeight(height: number): void;
  /** 动画编辑器的工作区和各区域大小 */
  setAnimLayout(patch: Partial<AnimLayout>): void;
  setEditor(patch: Partial<Omit<EditorPrefs, 'groups' | 'recent'>>): void;
  /** 记下全局光影设定（跨重启保持，null 是不用光影）。拖滑块时会连续变，合并后再写 */
  setShader(shader: UiSettings['shader']): void;
  setGroupCollapsed(templateId: string, group: string, collapsed: boolean): void;
  addRecent(kind: RecentKind, value: string): void;
  openDialog(dialog: DialogName, page?: string): void;
  /** 打开引导（关掉别的对话框） */
  openOnboarding(): void;
  /** 引导走完或跳过：记进设置，之后不再自动出现 */
  finishOnboarding(): void;
  /** 打开新手引导（关掉别的对话框、弹层） */
  openTour(): void;
  /** 新手引导看完或跳过：记进设置，之后不再自动出现 */
  finishTour(): void;
  setResourcesOpen(open: boolean): void;
  bumpPresets(): void;
  setSearchOpen(open: boolean): void;
  openExport(preset?: ExportPreset): void;
  setExporting(exporting: boolean): void;
}

const SAVE_DELAY = 150;
type LayoutPatch = NonNullable<UiSettingsPatch['layout']>;
let layoutTimer: ReturnType<typeof setTimeout> | undefined;
let pendingLayout: LayoutPatch = {};
const sendingLayout = new Map<keyof LayoutPatch, LayoutPatch>();
let editorTimer: ReturnType<typeof setTimeout> | undefined;
let pendingEditor: NonNullable<UiSettingsPatch['editor']> = {};
let shaderTimer: ReturnType<typeof setTimeout> | undefined;
let pendingShader: UiSettings['shader'] | undefined;

/** 关闭窗口时也把最后一次拖动的值交给主进程。null 表示清除选择。 */
export function flushShaderSettings(): void {
  if (pendingShader === undefined) return;
  clearTimeout(shaderTimer);
  const shader = pendingShader;
  pendingShader = undefined;
  persist({ shader });
}

function persist(patch: UiSettingsPatch) {
  return window.allay.settings.set(patch).catch((error: unknown) => {
    console.error('failed to save settings', error);
  });
}

/** 主进程每次广播整份设置。其他设置的旧快照不能覆盖本地正在合并或已发送、还没回显的布局。 */
function receiveLayout(incoming: UiSettings['layout']): UiSettings['layout'] {
  const layout = { ...incoming };
  for (const [key, patch] of sendingLayout) {
    // 回显先于写盘完成。此处就解除保护，让之后其他地方改同一字段也能马上同步。
    if (sameValue(incoming[key], patch[key])) sendingLayout.delete(key);
    else Object.assign(layout, { [key]: patch[key] });
  }
  return { ...layout, ...pendingLayout };
}

/** 拖动分栏、时间轴高度时会连续触发，合并后再写 */
function saveLayout(patch: LayoutPatch): void {
  pendingLayout = { ...pendingLayout, ...patch };
  clearTimeout(layoutTimer);
  layoutTimer = setTimeout(() => {
    const layout = pendingLayout;
    pendingLayout = {};
    const keys = Object.keys(layout) as (keyof LayoutPatch)[];
    for (const key of keys) sendingLayout.set(key, layout);
    void persist({ layout }).finally(() => {
      // 请求失败或没有回显时也要解除保护。旧请求完成不能清除后来发送的改动。
      for (const key of keys) if (sendingLayout.get(key) === layout) sendingLayout.delete(key);
    });
  }, SAVE_DELAY);
}

/** 编辑器偏好会连续变（最近使用、折叠），合并后再写 */
function persistEditor(patch: NonNullable<UiSettingsPatch['editor']>): void {
  pendingEditor = { ...pendingEditor, ...patch };
  clearTimeout(editorTimer);
  editorTimer = setTimeout(flushEditorSettings, SAVE_DELAY);
}

/** 刚收藏就关窗口时也交给主进程。 */
export function flushEditorSettings(): void {
  clearTimeout(editorTimer);
  if (Object.keys(pendingEditor).length === 0) return;
  const editor = pendingEditor;
  pendingEditor = {};
  persist({ editor });
}

export const useUiStore = create<UiState>((set, get) => ({
  settings: defaultUiSettings(),
  dialog: null,
  startPage: null,
  onboardingOpen: false,
  tourOpen: false,
  resourcesOpen: false,
  settingsPage: 'general',
  leftTab: 'templates',
  rightTab: 'props',
  galleryQuery: '',
  galleryTab: 'all',
  galleryGroup: 'all',
  galleryFilters: NO_FILTERS,
  presetsVersion: 0,
  searchOpen: false,
  exportPreset: null,
  exporting: false,
  replace: (settings) => set({ settings: {
    ...settings,
    layout: receiveLayout(settings.layout),
    editor: { ...(settings.editor ?? defaultEditorPrefs()), ...pendingEditor },
  } }),
  setTheme: (theme) => {
    set({ settings: { ...get().settings, theme } });
    persist({ theme });
  },
  update: (patch) => {
    set({ settings: { ...get().settings, ...patch } });
    persist(patch);
  },
  setPanel: (side, state) => {
    const current = get().settings;
    const prev = current.layout[side];
    if (prev.size === state.size && prev.collapsed === state.collapsed) return;
    set({ settings: { ...current, layout: { ...current.layout, [side]: state } } });
    saveLayout({ [side]: state });
  },
  setTimelineHeight: (timeline) => {
    const current = get().settings;
    if (current.layout.timeline === timeline) return;
    set({ settings: { ...current, layout: { ...current.layout, timeline } } });
    saveLayout({ timeline });
  },
  setAnimLayout: (patch) => {
    const current = get().settings;
    const anim = { ...current.layout.anim, ...patch };
    set({ settings: { ...current, layout: { ...current.layout, anim } } });
    saveLayout({ anim });
  },
  setEditor: (patch) => {
    const current = get().settings;
    set({ settings: { ...current, editor: { ...current.editor, ...patch } } });
    persistEditor(patch);
  },
  setShader: (shader) => {
    const current = get().settings;
    set({ settings: { ...current, shader } });
    // 主进程可能在等待期间推来旧设置，单独保留最新一次改动。
    pendingShader = shader;
    clearTimeout(shaderTimer);
    shaderTimer = setTimeout(flushShaderSettings, SAVE_DELAY);
  },
  setGroupCollapsed: (templateId, group, collapsed) => {
    const current = get().settings;
    const groups = { ...current.editor.groups, [templateId]: { ...current.editor.groups[templateId], [group]: collapsed } };
    // 记录的模板太多时丢掉最早的
    const ids = Object.keys(groups);
    if (ids.length > MAX_GROUP_TEMPLATES) for (const id of ids.slice(0, ids.length - MAX_GROUP_TEMPLATES)) delete groups[id];
    set({ settings: { ...current, editor: { ...current.editor, groups } } });
    persistEditor({ groups });
  },
  addRecent: (kind, value) => {
    const current = get().settings;
    const list = [value, ...current.editor.recent[kind].filter((v) => v !== value)].slice(0, RECENT_MAX);
    if (list.join('\n') === current.editor.recent[kind].join('\n')) return;
    const recent = { ...current.editor.recent, [kind]: list };
    set({ settings: { ...current, editor: { ...current.editor, recent } } });
    persistEditor({ recent });
  },
  openDialog: (dialog, page) => set((s) => ({ dialog, settingsPage: page ?? s.settingsPage })),
  openOnboarding: () => set({ onboardingOpen: true, dialog: null, resourcesOpen: false }),
  finishOnboarding: () => {
    set({ onboardingOpen: false });
    if (!get().settings.onboardingCompleted) get().update({ onboardingCompleted: true });
  },
  openTour: () => set({ tourOpen: true, dialog: null, resourcesOpen: false }),
  finishTour: () => {
    set({ tourOpen: false });
    if (!get().settings.tourCompleted) get().update({ tourCompleted: true });
  },
  setResourcesOpen: (resourcesOpen) => set({ resourcesOpen }),
  bumpPresets: () => set((s) => ({ presetsVersion: s.presetsVersion + 1 })),
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  openExport: (preset) => set({ dialog: 'export', exportPreset: preset ?? null }),
  setExporting: (exporting) => set({ exporting }),
}));

/** “新建”页显示着：引导走完才轮到它 */
export function startPageVisible(s: OverlayState & Pick<UiState, 'startPage'>): boolean {
  return s.startPage !== null && !onboardingVisible(s) && !tourVisible(s);
}

type OverlayState = Pick<UiState, 'onboardingOpen' | 'tourOpen'> & { settings: Pick<UiSettings, 'onboardingCompleted' | 'tourCompleted'> };

/** 首次启动引导显示着（新装时自动出现，或重新运行，6.10） */
export function onboardingVisible(s: OverlayState): boolean {
  return s.onboardingOpen || !s.settings.onboardingCompleted;
}

/** 新手引导显示着：首次启动引导之后、还没看过时自动出现，或者从帮助菜单打开（6.14）。和首次启动引导不同时出现 */
export function tourVisible(s: OverlayState): boolean {
  return !onboardingVisible(s) && (s.tourOpen || !s.settings.tourCompleted);
}
