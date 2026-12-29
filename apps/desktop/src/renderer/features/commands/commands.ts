// 应用的核心命令表：快捷键（6.7）、命令面板（6.4，Ctrl+K）和顶栏菜单都从注册表读，这张表在启动时注册进去（app/core.tsx）。
// 命令的形状见 app/registry.ts（docs/code-editing-and-mcp-plan.md H2）：带参数的命令声明 input 的 zod schema，
// 执行一律经 dispatch（先校验参数）。
import { isCoverActive } from '../cover/commands';
import { editTime, seekEditTime } from '../animation/composition';
import { nextCue, prevCue, randomSeed } from '@allay/ui/editor';
import {
  ArrowUUpLeft,
  ArrowUUpRight,
  ClockCounterClockwise,
  Archive,
  FileZip,
  Images,
  Palette,
  CircleHalf,
  Command,
  Compass,
  Cube,
  CubeFocus,
  DiceFive,
  Export,
  FilePlus,
  FloppyDisk,
  FloppyDiskBack,
  FolderOpen,
  FrameCorners,
  GearSix,
  MagnifyingGlass,
  MapTrifold,
  Play,
  Repeat,
  Scissors,
  SidebarSimple,
  SkipBack,
  SkipForward,
  SpeakerSimpleSlash,
  Stack,
  CaretDoubleLeft,
  CaretDoubleRight,
  SquaresFour,
} from '@phosphor-icons/react';
import i18next from 'i18next';
import { z } from 'zod';
import { defineCommand, SettingsPageIdSchemaSource, trigger, type AnyCommand } from '../../app/registry';
import { redo, undo, useProjectStore } from '../../stores/projectStore';
import { usePreviewStore } from '../../stores/previewStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { openStartPage } from '../start/open';
import { newProject, openProject, saveProject } from '../project/actions';
import { openProjectMedia } from '../project/media';
import { openStructureEditor } from '../structure-editor/store';

/** Workspace 注册的布局控制（折叠、展开左栏） */
export const layout = { toggleLeft: () => undefined as void, showLeft: () => undefined as unknown };

export function focusTemplateSearch(): void {
  layout.showLeft();
  // 封面库里的搜索框始终可见，不改普通模板库的展开状态。
  const cover = useProjectStore.getState().template?.animation?.doc.cover;
  useUiStore.setState(cover ? { leftTab: 'covers', startPage: null } : { leftTab: 'templates', searchOpen: true, startPage: null });
  requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('gallery-search')?.focus()));
}

const ready = () => usePreviewStore.getState().status.kind === 'ready';

export function togglePlay(): void {
  const s = useTransportStore.getState();
  if (!ready()) return;
  if (!s.playing && s.time >= s.duration) s.setTime(0);
  s.setPlaying(!s.playing);
}

export function stepFrames(n: number): void {
  const s = useTransportStore.getState();
  const fps = useProjectStore.getState().output.fps;
  s.setPlaying(false);
  seekEditTime(Math.round((editTime() + n / fps) * fps) / fps);
}

/** 预览的音效 cue（秒）；预览没就绪时为空 */
function cueTimes(): number[] {
  return ready() ? usePreviewStore.getState().audioCues.map((c) => c.at) : [];
}

/** 跳到当前时间之后（dir = 1）或之前（dir = -1）最近的音效；没有就不动 */
export function seekCue(dir: 1 | -1, from = useTransportStore.getState().time): void {
  const fps = useProjectStore.getState().output.fps;
  const t = dir === 1 ? nextCue(cueTimes(), from, fps) : prevCue(cueTimes(), from, fps);
  if (t === null) return;
  const s = useTransportStore.getState();
  s.setPlaying(false);
  s.setTime(Math.round(t * fps) / fps);
}

export function toggleMute(): void {
  const ui = useUiStore.getState();
  ui.setEditor({ muted: !ui.settings.editor.muted });
}

export function seekCut(): void {
  const s = useTransportStore.getState();
  if (s.cutTime === null) return;
  const fps = useProjectStore.getState().output.fps;
  s.setPlaying(false);
  s.setTime(Math.round(s.cutTime * fps) / fps);
}

export function rerollSeed(): void {
  const { template } = useProjectStore.getState();
  const def = template?.params.find((p) => p.type === 'seed' && !template.hidden.includes(p.key));
  if (def) useProjectStore.getState().setParams({ [def.key]: randomSeed() }, i18next.language);
}

/** 设置页的 id（注册表里的分类，6.11）；不认识的页在打开时退回第一页 */
const SettingsInput = z.strictObject({ page: z.string().regex(SettingsPageIdSchemaSource) }).optional();

const key = (id: string) => `command.items.${id}`;

/** 核心命令。顺序就是命令面板里的顺序 */
export const CORE_COMMANDS: AnyCommand[] = [
  { id: 'playPause', titleKey: key('playPause'), shortcut: 'Space', category: 'playback', icon: Play, effect: 'read', run: togglePlay, enabled: ready },
  { id: 'toStart', titleKey: key('toStart'), shortcut: 'Home', category: 'playback', icon: SkipBack, effect: 'read', run: () => useTransportStore.getState().setTime(0) },
  { id: 'toEnd', titleKey: key('toEnd'), shortcut: 'End', category: 'playback', icon: SkipForward, effect: 'read', run: () => useTransportStore.getState().setTime(useTransportStore.getState().duration) },
  { id: 'loop', titleKey: key('loop'), shortcut: 'L', category: 'playback', icon: Repeat, effect: 'read', run: () => useTransportStore.getState().setLoop(!useTransportStore.getState().loop) },
  // 时间轴右键菜单里也有这几条（docs/decisions.md“2026-11 反馈：时间线与曲线编辑”）
  { id: 'prevCue', titleKey: key('prevCue'), category: 'playback', icon: CaretDoubleLeft, effect: 'read', run: () => seekCue(-1), enabled: () => cueTimes().length > 0 },
  { id: 'nextCue', titleKey: key('nextCue'), category: 'playback', icon: CaretDoubleRight, effect: 'read', run: () => seekCue(1), enabled: () => cueTimes().length > 0 },
  { id: 'toCut', titleKey: key('toCut'), category: 'playback', icon: Scissors, effect: 'read', run: seekCut, enabled: () => ready() && useTransportStore.getState().cutTime !== null },
  { id: 'mute', titleKey: key('mute'), shortcut: 'M', category: 'playback', icon: SpeakerSimpleSlash, effect: 'write', run: toggleMute },
  {
    id: 'reroll',
    titleKey: key('reroll'),
    shortcut: 'R',
    category: 'edit',
    icon: DiceFive,
    effect: 'write',
    undoLabelKey: key('reroll'),
    run: rerollSeed,
    enabled: () => !!useProjectStore.getState().template?.params.some((p) => p.type === 'seed'),
  },
  { id: 'undo', titleKey: key('undo'), shortcut: 'Ctrl+Z', category: 'edit', icon: ArrowUUpLeft, effect: 'write', run: undo, enabled: () => useProjectStore.temporal.getState().pastStates.length > 0 },
  { id: 'redo', titleKey: key('redo'), shortcut: 'Ctrl+Shift+Z', category: 'edit', icon: ArrowUUpRight, effect: 'write', run: redo, enabled: () => useProjectStore.temporal.getState().futureStates.length > 0 },
  // “新建”页（6.17）只是选做哪一种，点了具体的卡片才换工程
  { id: 'newPage', titleKey: key('newPage'), shortcut: 'Ctrl+N', category: 'file', icon: FilePlus, effect: 'read', run: openStartPage },
  // 直接触发的菜单不等待。通过 dispatch 依次调用时，须等工程操作真正结束才能进行下一步。
  { id: 'newProject', titleKey: key('newProject'), category: 'file', icon: SquaresFour, effect: 'destructive', run: newProject },
  { id: 'openProject', titleKey: key('openProject'), shortcut: 'Ctrl+O', category: 'file', icon: FolderOpen, effect: 'destructive', run: async () => { await openProject(); } },
  { id: 'saveProject', titleKey: key('saveProject'), shortcut: 'Ctrl+S', category: 'file', icon: FloppyDisk, effect: 'write', run: async () => { await saveProject(); } },
  { id: 'saveProjectAs', titleKey: key('saveProjectAs'), shortcut: 'Ctrl+Shift+S', category: 'file', icon: FloppyDiskBack, effect: 'write', run: async () => { await saveProject(true); } },
  { id: 'saveHistory', titleKey: 'saveFlow.title', category: 'file', icon: ClockCounterClockwise, effect: 'read', run: () => useUiStore.getState().openDialog('saveHistory') },
  { id: 'itemIntro', titleKey: 'styleFlow.itemIntro.menu', category: 'templates', icon: CubeFocus, effect: 'read', run: () => useUiStore.getState().openDialog('itemIntro'), enabled: () => !!useProjectStore.getState().template && !useUiStore.getState().exporting },
  { id: 'channelStyle', titleKey: 'styleFlow.menu', category: 'templates', icon: Palette, effect: 'read', run: () => useUiStore.getState().openDialog('channelStyle'), enabled: () => {
    const template = useProjectStore.getState().template;
    return !!template && !template.animation;
  } },
  { id: 'projectMedia', titleKey: 'mediaFlow.title', category: 'file', icon: Images, effect: 'read', run: () => openProjectMedia(), enabled: () => !!useProjectStore.getState().template },
  { id: 'projectArchive', titleKey: 'archiveFlow.menu', category: 'file', icon: FileZip, effect: 'read', run: () => useUiStore.getState().openDialog('projectArchive') },
  { id: 'editorDrafts', titleKey: 'draftsFlow.title', category: 'file', icon: Archive, effect: 'read', run: () => useUiStore.getState().openDialog('editorDrafts'), enabled: () => !!window.allay.editorDrafts },
  { id: 'export', titleKey: key('export'), shortcut: 'Ctrl+E', category: 'export', icon: Export, effect: 'read', run: () => (isCoverActive() ? useUiStore.getState().openDialog('coverExport') : useUiStore.getState().openExport()), enabled: ready },
  { id: 'palette', titleKey: key('palette'), shortcut: 'Ctrl+K', category: 'view', icon: Command, effect: 'read', hideInPalette: true, run: () => useUiStore.getState().openDialog('palette') },
  { id: 'searchTemplates', titleKey: key('searchTemplates'), shortcut: 'Ctrl+F', category: 'templates', icon: MagnifyingGlass, effect: 'read', run: focusTemplateSearch },
  { id: 'toggleLeft', titleKey: key('toggleLeft'), shortcut: 'Ctrl+B', category: 'view', icon: SidebarSimple, effect: 'read', run: () => layout.toggleLeft() },
  defineCommand({
    id: 'settings',
    titleKey: key('settings'),
    shortcut: 'Ctrl+,',
    category: 'help',
    icon: GearSix,
    effect: 'read',
    input: SettingsInput,
    run: (input) => useUiStore.getState().openDialog('settings', input?.page ?? 'general'),
  }),
  { id: 'resources', titleKey: key('resources'), category: 'view', icon: Stack, effect: 'read', run: () => useUiStore.getState().setResourcesOpen(true) },
  // 结构编辑器（docs/structures.md 13.3）：新建一个空结构打开
  { id: 'structureEditor', titleKey: key('structureEditor'), category: 'view', icon: Cube, effect: 'read', run: () => void openStructureEditor() },
  {
    id: 'toggleTheme',
    titleKey: key('toggleTheme'),
    category: 'view',
    icon: CircleHalf,
    effect: 'write',
    run: () => {
      const ui = useUiStore.getState();
      ui.setTheme(ui.settings.theme === 'dark' ? 'light' : 'dark');
    },
  },
  {
    id: 'guides',
    titleKey: key('guides'),
    category: 'view',
    icon: FrameCorners,
    effect: 'write',
    run: () => {
      const ui = useUiStore.getState();
      ui.setEditor({ guides: !ui.settings.editor.guides });
    },
  },
  // 首次启动引导（6.10）：设置里的“重新运行引导”也是它
  // 一次性的整页流程，不能有快捷键（noShortcut），也就不出现在快捷键设置页
  { id: 'onboarding', titleKey: key('onboarding'), category: 'help', icon: Compass, effect: 'read', noShortcut: true, run: () => useUiStore.getState().openOnboarding() },
  // 新手引导（6.14）：帮助菜单、设置“通用”页、命令面板里都能再看一遍；同样不能有快捷键
  { id: 'tour', titleKey: key('tour'), category: 'help', icon: MapTrifold, effect: 'read', noShortcut: true, run: () => useUiStore.getState().openTour() },
];

/** 快捷键的显示文字（Space → 空格等），定义在 shortcutState.ts */
export { shortcutLabel } from './shortcutState';

/** 按 id 执行（界面上的按钮用；出错只记日志） */
export function runCommand(id: string, input?: unknown): void {
  trigger(id, input);
}
