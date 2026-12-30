import type { SkinValue, VideoValue } from '@allay/template-sdk';
import { createContext, useContext, type ComponentType, type ReactNode } from 'react';

// 编辑器控件需要应用提供的东西：翻译、方块与物品目录、缩略图、图片选择、最近使用、连续操作的起止（撤销合并）。
// ui 包不依赖引擎和 Electron（1.4），这些都由渲染进程经这个 context 交进来。

export interface CatalogEntry {
  id: string;
  /** 两种语言的显示名（搜索时都参与匹配） */
  names: { 'zh-CN': string; en: string };
  group: string;
  /**
   * 来自哪儿（docs/03-assets.md 3.7.2）：vanilla 原版（及应用自带目录里的），builtin 默认包，pack 用户资源包新增的。
   * 默认包的条目没有原版素材也画得出来；不写当原版
   */
  origin?: 'vanilla' | 'builtin' | 'pack';
}

export interface CatalogGroup {
  key: string;
  label: string;
  /** 按来源层分的组（资源包、默认包新增的）：label 是包名，格子的提示里也写上 */
  source?: boolean;
}

/** 音效库里的一个事件：local 能直接放；remote 在下载缓存里还没取回（试听、选中时按需取）；missing 放不出来 */
export interface SoundLibraryItem {
  id: string;
  state: 'local' | 'remote' | 'missing';
  /**
   * 来源（2026-11 反馈）：vanilla 原版；overridden 资源包改过定义或替换了文件；added 资源包新增；imported 用户导入。
   * 缺省按 vanilla
   */
  origin?: 'vanilla' | 'overridden' | 'added' | 'imported';
  /** overridden、added：相关资源包的名字，最上面的在前 */
  packs?: readonly string[];
  /** 选择器的分类（ambient、block、music…）；缺省按 ID 的第一段 */
  category?: string;
  /** 从语言文件推出的显示名 */
  names?: { 'zh-CN'?: string; en?: string };
}

/** 字体参数可选的字体族（font 参数，4.4）：game 是资源栈里的游戏字体，builtin 是应用内置的开放许可字体，user 是用户导入的 */
export interface FontFamilyOption {
  id: string;
  label: string;
  group: 'game' | 'embedded' | 'builtin' | 'user';
  /** 悬停说明 */
  hint?: string;
  /**
   * 这个字体族的“强制 Unicode 字体”模式对应的另一个字体族 ID（内嵌 Unifont：embedded:default ↔ embedded:uniform）。
   * 给了时下拉里只列这一项，选中后字段下面多一个开关，在两个 ID 之间切换
   */
  forceUnicodeId?: string;
}

export type RecentKind = 'color' | 'block' | 'item' | 'texture';

/** 一张缩略图此刻要不要：now 正看着，soon 预先挂上还没看到，never 不要了（格子滚走、弹层关了），还没开始取的就不取了 */
export type ThumbnailDemand = 'now' | 'soon' | 'never';

export interface EditorServices {
  /** 翻译：键是相对 editor. 的路径 */
  t(key: string, vars?: Record<string, string | number>): string;
  locale: string;
  /** 当前工程的帧率（DurationField 吸附到 1 / fps） */
  fps: number;
  blocks: readonly CatalogEntry[];
  items: readonly CatalogEntry[];
  blockGroups: readonly CatalogGroup[];
  itemGroups: readonly CatalogGroup[];
  /** 资源栈里有没有素材层；没有时缩略图显示占位和引导 */
  hasAssets: boolean;
  /** 资源栈的版本：变了以后缩略图重新取 */
  resourceStamp: string;
  /** 方块或物品的缩略图（blob: URL）；没有素材或失败时为 null */
  thumbnail(kind: 'block' | 'item', id: string, demand?: () => ThumbnailDemand): Promise<string | null>;
  /** 已经取到过的缩略图，立刻能用；没取到过是 undefined（选择器翻回来、改搜索词时不再闪骨架块） */
  thumbnailNow(kind: 'block' | 'item', id: string): string | undefined;
  /** 贴图的预览（资源 ID、asset:、file:）；拿不到时为 null */
  texturePreview(value: string): Promise<string | null>;
  /** 主进程的图片对话框；返回 file: 引用 */
  pickImage(): Promise<{ value: string; name: string } | null>;
  /** 资源栈里可选的贴图 ID（目录里方块和物品用到的贴图） */
  textureIds: readonly string[];
  /**
   * 音效选择器的库（M6b）：library 是资源栈合并后的 sounds.json 里的全部事件（按 ID 排序）；
   * common 是规格 3.8 的常用事件（置顶，只显示库里有的）。没有素材层时 library 为空
   */
  sounds: { library: readonly SoundLibraryItem[]; common: readonly string[]; loading: boolean };
  /** 试听；未提供时试听按钮禁用 */
  previewSound?(id: string): void;
  /** 正在试听的长音频。宿主未提供时保留原来的单次试听按钮。 */
  playingSound?: { id: string; stopLabel: string; stop(): void };
  /** 用户在选择器里选中了一个音效（宿主按需取回还没下载的文件） */
  prepareSound?(id: string): void;
  /** 导入音效文件（宿主弹文件对话框）；返回新事件的 ID。未提供时不显示导入按钮 */
  importSounds?(): Promise<string[]>;
  /** 删除一个导入的音效 */
  removeImportedSound?(id: string): void;
  /** 空间音效开关（音效参数区）；未提供时不显示 */
  spatialAudio?: { value: boolean; onChange(value: boolean): void };
  recent(kind: RecentKind): readonly string[];
  addRecent(kind: RecentKind, value: string): void;
  /** 一次连续操作（拖滑块、拖数字）开始和结束：之间的改动只算一条撤销记录（1.7） */
  gesture(phase: 'start' | 'end'): void;
  /** 引导用户添加素材（缩略图占位旁的按钮） */
  openResources?(): void;
  /** 字体参数的字体族列表；importFont 弹出主进程的对话框导入字体文件，返回新字体族的 ID（取消或失败为 null） */
  fonts?: { families: readonly FontFamilyOption[]; importFont?(): Promise<string | null> };
  /** 皮肤参数（skin）：皮肤库里的皮肤、导入、每个皮肤的脸；未提供时只能选默认皮肤 */
  skins?: SkinServices;
  /** 视频库和解码器只在桌面应用提供。官网继续使用媒体框的图片来源。 */
  VideoField?: ComponentType<{ value: VideoValue; onChange(value: VideoValue): void; label: string; testId: string }>;
  /** 选择器网格的缩略图还没好时，盖在网格上的加载编排（docs/07-allay-mascot.md 7.5 第 4 项）；不提供时只有每格的骨架 */
  pickerLoader?(loading: boolean): ReactNode;
  /** 结构选择器（docs/structures.md 6.4）；未提供时结构控件只显示 ID */
  structures?: StructureServices;
  /**
   * 结构编辑器最后的视角（相机位置、看向点，以结构中心为原点，格；docs/structures.md 13.4），相机路径点的“从结构编辑器的视角添加”用；
   * 没开过结构编辑器时为 null。未提供时不能从编辑器添加
   */
  structureEditorView?(): { pos: [number, number, number]; look: [number, number, number] } | null;
}

/** 皮肤选择器要的数据和操作（宿主经主进程的 skins IPC 实现） */
export interface SkinServices {
  /** 随资源包提供的可选皮肤，不在可改名、删除的用户库里 */
  presets?: { texture: string; name: string; model?: SkinValue['model'] }[];
  /** 皮肤库里导入的皮肤 */
  library: readonly { id: string; name: string }[];
  /** 宿主弹文件对话框导入一张皮肤 PNG；返回新皮肤的 ID，取消或失败为 null（失败的提示由宿主给） */
  importSkin?(): Promise<string | null>;
  /** 皮肤库里的皮肤改名、删除；未提供时没有“管理皮肤库…” */
  renameSkin?(id: string, name: string): Promise<void>;
  removeSkin?(id: string): Promise<void>;
  /** 这个皮肤的脸（8 × 8 的脸加帽子那一层，blob: URL）；取不到时为 null。默认皮肤从资源栈里的原版素材取 */
  face(value: SkinValue): Promise<string | null>;
}

/** 一种画不全的方块（和 @allay/assets 的 BlockReportEntry 同形） */
export interface BlockReportEntry {
  id: string;
  count: number;
  problem: 'no-blockstate' | 'missing-model' | 'missing-texture' | 'code-rendered';
  drawn: 'placeholder' | 'particle' | 'partial' | 'nothing';
  missing: readonly string[];
}

/** 哪些方块画不全（docs/structures.md 5.7.1） */
export interface BlockReport {
  total: number;
  kinds: number;
  problems: readonly BlockReportEntry[];
  untinted: readonly { id: string; count: number }[];
}

/** 结构选择器要的数据和操作（宿主经主进程的 structures IPC 实现） */
/** 选择器里显示的尺寸和方块数；unknown 是认不出、当成空气的格数 */
export interface StructureSummary {
  size: readonly [number, number, number];
  solid: number;
  unknown: number;
}

export interface StructureServices {
  /** 原版结构：只来自用户的游戏文件；没有原版素材时 available 为 false */
  vanilla: { available: boolean; gameVersion: string | null; ids: readonly string[] };
  /** 用户导入的结构 */
  user: readonly { id: string; name: string; size: readonly [number, number, number]; solid: number; unknown?: number }[];
  loading: boolean;
  /** 尺寸和方块数（原版结构第一次查时宿主要解析一遍）；没有时为 null */
  info(id: string): Promise<StructureSummary | null>;
  /** 哪些方块画不出来、为什么（docs/structures.md 5.7.1）；没有这个结构时为 null。未提供时不显示 */
  report?(id: string): Promise<BlockReport | null>;
  /** 宿主弹文件对话框导入；返回新结构的 ID，取消或失败为 null（失败的提示由宿主给） */
  importStructure(): Promise<string | null>;
  /** 从 Java 版存档里取一块区域（docs/structures.md 第 15 节）；返回新结构的 ID，取消为 null。未提供时没有这个按钮 */
  importFromWorld?(): Promise<string | null>;
  /** 拖进选择器的文件；未提供时不接受拖放 */
  importDropped?(file: File): Promise<string | null>;
  remove(id: string): Promise<void>;
  /** 改名（后端有这个接口时才提供；不改内容、不换 ID） */
  rename?(id: string, name: string): Promise<void>;
  /**
   * 打开结构编辑器：id 为 null 时新建一个空结构，否则打开这个结构（原版的打开的是副本）。未提供时选择器里没有这两个按钮。
   * 编辑器里存好、点“用在动画里”以后，结构参数会换成存下的那个
   */
  openEditor?(id: string | null): void;
}

const EditorContext = createContext<EditorServices | null>(null);

export const EditorProvider = EditorContext.Provider;

export function useEditor(): EditorServices {
  const ctx = useContext(EditorContext);
  if (!ctx) throw new Error('EditorProvider is missing');
  return ctx;
}

/** 连续操作的起止：按下时开始，在 window 上等松开（拖出控件外松开也算） */
export function beginGesture(services: EditorServices): void {
  services.gesture('start');
  const end = () => {
    window.removeEventListener('pointerup', end, true);
    window.removeEventListener('pointercancel', end, true);
    // 控件自己可能在松开时再提交一次最终值（在 window 的捕获阶段之后才处理）：排到这次松开事件的最后再结束。
    // 不能只靠定时器：界面忙时它会晚到，松手后马上撤销会被当成还在拖动而忽略。事件被拦下时才由定时器兜底
    let ended = false;
    const finish = () => {
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      if (ended) return;
      ended = true;
      services.gesture('end');
    };
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    setTimeout(finish, 0);
  };
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
}
