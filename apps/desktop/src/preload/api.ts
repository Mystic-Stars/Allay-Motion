import type { UserVideoInfo, VideoFrame, ImportVideoResult } from '../shared/videos';
import type { ShaderDimension, ShaderPackData, ShaderPackInfo, SkinValue } from '@allay/template-sdk';
import type { ImportModelResult, UserModelInfo, ModelReplacementRequest, ModelReplacementDecision, ModelReplacementPreview, ModelReplacementResult } from '../shared/models';
import type { ImportMotionsResult, MotionEntry, MotionPatch, SaveMotion, SaveMotionResult } from '../shared/motions';
import type { ExportMotionPackResult, ImportMotionPackResult, MotionPack } from '../shared/motion-pack';
import type { UserSkinInfo, ImportSkinResult } from '../shared/skins';
import type { ChannelStyleEntry, ChannelStyleSummary, SaveChannelStyle } from '../shared/channel-styles';
import type { AnimationFileChange, CodeEditorKind, CodeWindowDown, CodeWindowUp, EditorInfo, OpenExternalResult } from '../shared/code-window';
import type {
  ChooseFolderResult,
  ExportFinishResult,
  ExportStartRequest,
  ExportStartResult,
  ExportStepResult,
  ReplayFrameResult,
  FfmpegInfo,
  H264Probe,
} from '../shared/export';
import type { ResumeEntry, ResumeStatus, ResumeUpdate } from '../shared/export-resume';
import type { AppInfo, PickedFile, SupporterCopyTarget, TitleBarColors } from '../shared/ipc-contract';
import type { AssembleRequest, AssembleResult, VanillaPools, ExportStructureResult, StructureExportFormat, ImportStructureResult, SaveStructureRequest, SaveStructureResult, ReadStructure, StructureInfo, StructureList, UserStructureInfo } from '../shared/structures';
import type { ImportWorldResult, InspectWorldResult, OpenWorldResult, WorldBoxRequest, WorldTile, WorldTileRequest } from '../shared/worlds';
import type { RecipeList } from '../shared/recipes';
import type { CoverBatch, CoverBatchResult, CoverSaveRequest, CoverSaveResult } from '../shared/cover';
import type { DraftInfo, DraftSlot, EditorDraft, ModelDraftResult, StoredEditorDraft } from '../shared/editor-drafts';
import type { HostCommandRequest, HostCommandResult } from '../shared/host-commands';
import type { ServiceAction, ServiceInfo } from '../shared/local-services';
import type { ServiceActivity } from '../shared/service-activity';
import type {
  AddPackResult,
  CacheUsage,
  ChooseGameDirResult,
  DownloadResult,
  FontProvidersResult,
  GameLang,
  ImportSoundsResult,
  LocalPackFolderInfo,
  RemoteVersionsResult,
  ImportFontResult,
  ResourceState,
  SoundFilesResult,
  SoundLibrary,
  SoundVariantInfo,
  StackCatalog,
  VanillaSourceArg,
  VersionCatalog,
  UnihexOverrideInfo,
  UnihexTablesInfo,
  UserFontData,
  UserFontInfo,
} from '../shared/resources';
import type { ArchiveRequest, ArchiveResult } from '../shared/project-archive';
import type { ProjectData, ProjectOpenResult, ProjectRecoverResult, ProjectSaveResult, ProjectVersion, RecentProject, RecoveryInfo } from '../shared/project';
import type { ExportSpace } from '../shared/export-space';
import type { QueueOperation, QueueResult } from '../shared/export-queue';
import type { UiSettings, UiSettingsPatch } from '../shared/settings';
import type { FolderChooseResult, FolderInfo, FolderKind, FoldersInfo } from '../shared/folders';
import type { ModelToolAction, ModelToolBounds, ModelToolFinishResult, ModelToolOpenResult, ModelToolState } from '../shared/model-tool';
import type { MediaImageState, MediaFolderTarget, MediaFolderResult } from '../shared/project-media';
import type { UpdateState } from '../shared/updates';
import type { SupporterState, DeviceReply, LocalActivationReply } from '../shared/supporters';
import type {
  CreateFromAnimationResult,
  ReadAnimationResult,
  ReadSourceResult,
  WriteSourceRequest,
  WriteSourceResult,
  CommitResult,
  CopyBuiltinRequest,
  ExportFileResult,
  InstallReport,
  PresetEntry,
  PresetImportResult,
  SaveDerivedRequest,
  SavePresetRequest,
  StageResult,
  TemplateBundle,
  TemplateDevChange,
  TemplateDevResult,
  TemplateEntry,
} from '../shared/templates';

/** 渲染进程能看到的唯一接口：window.allay（docs/01-product-architecture.md 1.8） */
export interface AllayApi {
  supporters: {
    get(): Promise<SupporterState>;
    deviceCode(): Promise<DeviceReply>;
    activate(text:string): Promise<LocalActivationReply>;
    removeLocal(grantId:string): Promise<LocalActivationReply>;
    recover(confirm:'archive-damaged'): Promise<SupporterState>;
    copy(what: SupporterCopyTarget): Promise<boolean>;
  };
  app: {
    info(): Promise<AppInfo>;
  };
  settings: {
    get(): Promise<UiSettings>;
    set(patch: UiSettingsPatch): Promise<UiSettings>;
    /** 返回取消订阅的函数 */
    onChanged(callback: (settings: UiSettings) => void): () => void;
  };
  window: {
    setTitleBarColors(colors: TitleBarColors): Promise<void>;
    /** 重新载入界面（错误页用；未保存的改动从恢复文件找回） */
    reload(): Promise<void>;
    /** 现在关掉窗口会不会丢东西；主进程据此决定关之前问不问 */
    setUnsaved(unsaved: boolean): Promise<void>;
    /** 主进程请界面确认关闭（命令 window.confirmClose）之后，用户的选择 */
    closeAnswer(answer: 'close' | 'stay'): Promise<void>;
  };
  files: {
    /** 弹出主进程的文件对话框；取消时为 null */
    pickImage(): Promise<PickedFile | null>;
    /** 只能读 pickImage 授权过的引用 */
    read(ref: string): Promise<Uint8Array | null>;
  };
  export: {
    /** 启动 FFmpeg；还没选过输出文件夹时先弹主进程的文件夹对话框，用户取消时 canceled 为真 */
    start(req: ExportStartRequest): Promise<ExportStartResult>;
    /** 写一帧直通 alpha 的 RGBA8；数据进了 FFmpeg（必要时等到 drain）才返回 */
    writeFrame(jobId: string, pixels: Uint8Array): Promise<ExportStepResult>;
    /** 只允许顺序重放本次任务核验过的缓存前缀，像素不离开主进程。 */
    replayFrame(jobId: string, index: number): Promise<ReplayFrameResult>;
    updateResume(jobId: string, update: ResumeUpdate): Promise<ResumeStatus>;
    listResumes(): Promise<ResumeEntry[] | null>;
    discardResume(id: string): Promise<boolean>;
    /** 有音轨的任务（start 时 audio 为真）：交来混好的 48 kHz 立体声 16 位 WAV，主进程随后启动 FFmpeg。在第一帧之前调用 */
    writeAudio(jobId: string, wav: Uint8Array): Promise<ExportStepResult>;
    finish(jobId: string): Promise<ExportFinishResult>;
    cancel(jobId: string): Promise<void>;
    ffmpegInfo(): Promise<FfmpegInfo>;
    /** H.264 编码器探测（5.3）；force 为真时忽略缓存重新试编码。FFmpeg 不能用时为 null */
    probeEncoders(force: boolean): Promise<H264Probe | null>;
    /** 当前的输出文件夹（显示用）；还没选过时为 null */
    outputFolder(): Promise<string | null>;
    /** 已授权的输出文件夹和临时目录的可用字节数，网页演示为 null。 */
    freeSpace(): Promise<ExportSpace | null>;
    /** 用户主动保存的本机导出队列。网页演示不保存。 */
    queue(request: QueueOperation): Promise<QueueResult | null>;
    /** 弹出主进程的文件夹对话框，选中的记进设置 */
    chooseFolder(): Promise<ChooseFolderResult>;
    /** 在文件夹中显示这个任务的输出（只认导出完成的任务） */
    reveal(jobId: string): Promise<void>;
    /** 把诊断信息写进系统剪贴板 */
    copyDiagnostics(text: string): Promise<void>;
  };
  cover: {
    /** 保存一张编码好的封面：主进程弹保存对话框（缺省在导出文件夹），原子写入；取消时 canceled 为真 */
    save(req: CoverSaveRequest): Promise<CoverSaveResult>;
    beginBatch(plan: CoverBatch): Promise<CoverBatchResult>;
    writeBatch(id: string, req: CoverSaveRequest): Promise<CoverSaveResult>;
    finishBatch(id: string): Promise<void>;
    /** 在文件夹中显示（只认这个进程里保存成功的封面） */
    reveal(id: string): Promise<void>;
  };
  /** 网页演示不写本机草稿。 */
  editorDrafts?: {
    list(): Promise<DraftInfo[]>;
    write(draft: EditorDraft): Promise<DraftInfo | null>;
    clear(slot: DraftSlot): Promise<void>;
    read(id: string): Promise<StoredEditorDraft | null>;
    resume(id: string): Promise<boolean>;
    discard(id: string): Promise<boolean>;
    recordModel(): Promise<ModelDraftResult>;
  } | null;
  resources: {
    /** 资源栈的完整状态（各层、原版层来源、下载进度、resourceStamp） */
    layers(): Promise<ResourceState>;
    stamp(): Promise<string>;
    /** 资源栈里的一个文件（例如 assets/minecraft/textures/block/stone.png）；没有时为 null */
    read(path: string): Promise<Uint8Array | null>;
    /** 贴图 PNG 和同一层的 .mcmeta */
    readTexture(id: string): Promise<{ png: Uint8Array; mcmeta: string | null } | null>;
    /** 批量读方块状态、物品定义、方块与物品模型 JSON，最多 512 个，按入参顺序返回。 */
    readMany(paths: readonly string[]): Promise<(Uint8Array | null)[]>;
    /** 这些贴图资源栈里有没有，按入参顺序返回；最多 4096 个 */
    hasTextures(ids: readonly string[]): Promise<boolean[]>;
    /** 资源栈语言文件里方块的名字（键是 block.minecraft.<路径>）；没有这个语言文件时为 null */
    blockNames(): Promise<{ zh: Record<string, string> | null; en: Record<string, string> | null }>;
    /** 桌面端提供资源栈中白名单内的游戏翻译键，按 stamp 刷新。 */
    gameLang?(): Promise<GameLang>;
    /** 选择器的完整清单：资源栈里的全部物品和方块，各自来自哪一层；按 stamp 缓存 */
    catalog(): Promise<StackCatalog>;
    /** 音效事件的全部变体（资源栈里合并后的 sounds.json）；没有这个事件时为 null */
    soundVariants(eventId: string): Promise<SoundVariantInfo[] | null>;
    /** 音效选择器的库：资源栈合并后的 sounds.json 里的全部事件和可用状态 */
    soundLibrary(): Promise<SoundLibrary>;
    /**
     * 音效文件（音效名）的状态；fetch 为真时联网取回下载缓存的原版层里还没取的对象。
     * 只在用户试听、选中音效，或导出前确认取回时调用
     */
    soundFiles(files: string[], fetch: boolean): Promise<SoundFilesResult>;
    list(prefix: string): Promise<string[]>;
    fontProviders(fontId: string): Promise<FontProvidersResult | null>;
    /** unihex 提供器的字形表（Unifont）：file 是 fontProviders 给的 zip 路径 */
    unihexTables(file: string, overrides: UnihexOverrideInfo[]): Promise<UnihexTablesInfo | null>;
    /** 重新离线探测本机游戏和下载缓存 */
    detectMinecraft(): Promise<ResourceState>;
    setVanilla(patch: { consent?: boolean; enabled?: boolean }): Promise<ResourceState>;
    /** 弹出主进程的目录对话框选游戏目录 */
    chooseGameDir(): Promise<ChooseGameDirResult>;
    /** 联网：从 Mojang 官方服务器下载最新正式版客户端 jar。只在用户点了按钮后调用 */
    downloadVanilla(): Promise<DownloadResult>;
    cancelDownload(): Promise<void>;
    /** 弹出主进程的对话框添加资源包 */
    addPack(kind: 'zip' | 'folder'): Promise<AddPackResult>;
    /** 拖进窗口的资源包：只接收 File 对象，路径由 preload 取 */
    addDroppedPack(file: File): Promise<AddPackResult>;
    removeLayer(id: string): Promise<ResourceState>;
    /** 资源包从下往上的新顺序 */
    reorder(ids: string[]): Promise<ResourceState>;
    setEnabled(id: string, enabled: boolean): Promise<ResourceState>;
    /** 版本检索：本机、已下载、（取过的话）Mojang 版本清单。离线 */
    versions(): Promise<VersionCatalog>;
    /** 联网：取 Mojang 版本清单。只在用户点了“获取版本列表”后调用 */
    fetchRemoteVersions(): Promise<RemoteVersionsResult>;
    /** 把本机或已下载的某个版本加进资源栈，放在原版层最上面（成为基底） */
    addVanillaSource(source: VanillaSourceArg): Promise<ResourceState>;
    /** 联网：下载指定版本。只在用户点了按钮后调用 */
    downloadVanillaVersion(versionId: string): Promise<DownloadResult>;
    /** 本机 Minecraft 启动器的资源包文件夹和其中的资源包（只读） */
    localPacks(): Promise<LocalPackFolderInfo[]>;
    /** 把 localPacks 列出的某个资源包加进资源栈（zip 原地引用、不复制） */
    addLocalPack(path: string): Promise<AddPackResult>;
    /** 本机 Minecraft 启动器 shaderpacks 文件夹里的光影包（只读）。读不了的带 error 代码，见 main/resources/shader-packs.ts */
    shaderPacks(): Promise<ShaderPackInfo[]>;
    /** 读出 shaderPacks 列出的某个光影包交给引擎；不在扫描结果里、读不了或扫描后被改过时为 null */
    readShaderPack(id: string): Promise<ShaderPackData | null>;
    /** 弹出主进程的文件对话框导入 .ogg / .wav 音效 */
    importSounds(): Promise<ImportSoundsResult>;
    removeImportedSound(eventId: string): Promise<ResourceState>;
    onChanged(callback: (state: ResourceState) => void): () => void;
  };
  templates: {
    /** 内置和已安装的全部模板 */
    list(): Promise<TemplateEntry[]>;
    /** 装载需要的 manifest（派生模板已套上 overrides）和代码；不存在或基模板缺失时为 null */
    read(id: string, version: string): Promise<TemplateBundle | null>;
    /** 模板包 assets/ 里的文件（asset: 引用） */
    readAsset(source: { id: string; version: string } | { stagingId: string }, path: string): Promise<Uint8Array | null>;
    /** 弹出主进程的对话框选 .allaytpl，做 4.8 的第 1–3 步并解压到暂存区 */
    install(): Promise<StageResult>;
    /** 拖进窗口的模板包：只接收 File 对象，路径由 preload 取 */
    installDropped(file: File): Promise<StageResult>;
    /** 文件关联（M8）：主进程经命令通道发来的令牌换成暂存的模板包；令牌不认识或用过了时 rejected */
    installRequested(token: string): Promise<StageResult>;
    /** 试运行之后：把暂存的包装上，记下试运行的警告 */
    commitInstall(stagingId: string, report: InstallReport): Promise<CommitResult>;
    cancelInstall(stagingId: string): Promise<void>;
    /** 只能删用户模板 */
    remove(id: string, version: string): Promise<boolean>;
    /** 弹出主进程的保存对话框，导出成 .allaytpl */
    exportPackage(id: string, version: string): Promise<ExportFileResult>;
    /** 另存为派生模板（4.7） */
    saveDerived(req: SaveDerivedRequest): Promise<{ ok: true; entry: TemplateEntry } | { ok: false; error: string }>;
    // ---- 模板开发模式（MD）：界面接线在 MD-b ----
    /** 把内置模板复制成可编辑的用户模板（新 id，版本 1.0.0），并写好 template-api.d.ts 和 jsconfig.json */
    copyBuiltin(req: CopyBuiltinRequest): Promise<TemplateDevResult<{ entry: TemplateEntry }>>;
    /** 往用户模板的文件夹写 template-api.d.ts 和 jsconfig.json */
    writeDevFiles(id: string, version: string): Promise<TemplateDevResult>;
    /** 在系统文件管理器里打开用户模板的文件夹 */
    openFolder(id: string, version: string): Promise<TemplateDevResult>;
    // ---- 2026-11：内嵌代码编辑与自建动画 ----
    /** 读模板的 template.js 和内容版本；内置模板只读 */
    readSource(id: string, version: string): Promise<ReadSourceResult>;
    /** 写用户模板的 template.js（内容版本对不上时返回 conflict）；写完监视服务照常发现、走热重载 */
    writeSource(req: WriteSourceRequest): Promise<WriteSourceResult>;
    /** 把动画文档转成一个新的用户模板（manifest.json、template.js、animation.json） */
    createFromAnimation(req: { text: string; assetSource?: { id: string; version: string } }): Promise<CreateFromAnimationResult>;
    readAnimation(id: string, version: string): Promise<ReadAnimationResult>;
    updateFromAnimation(req: { id: string; version: string; text: string }): Promise<CreateFromAnimationResult>;
    /** 用户模板文件夹在应用之外被改动（应用自己的写入不触发）；返回取消订阅的函数 */
    onChanged(callback: (change: TemplateDevChange) => void): () => void;
  };
  channelStyles: {
    list(): Promise<ChannelStyleSummary[]>;
    read(id: string): Promise<ChannelStyleEntry | null>;
    save(req: SaveChannelStyle): Promise<ChannelStyleEntry>;
    remove(id: string): Promise<boolean>;
    skinTexture(id: string): Promise<string | null>;
    pickImages(): Promise<PickedFile[] | null>;
  };
  presets: {
    list(): Promise<PresetEntry[]>;
    save(req: SavePresetRequest): Promise<PresetEntry>;
    remove(id: string): Promise<boolean>;
    /** 弹出主进程的对话框导入 .allaypreset */
    importFile(): Promise<PresetImportResult>;
    /** 弹出主进程的保存对话框导出 */
    exportFile(id: string): Promise<ExportFileResult>;
  };
  /** 个人动作库（docs/animation-editor.md 6.22.1） */
  motions: {
    list(): Promise<MotionEntry[]>;
    save(motion: SaveMotion): Promise<SaveMotionResult>;
    /** 改名、改分类；不在库里时为 null */
    update(id: string, patch: MotionPatch): Promise<SaveMotionResult | null>;
    remove(id: string): Promise<boolean>;
    /** 弹出主进程的对话框导入 .allaymotion */
    importFile(): Promise<ImportMotionsResult>;
    /** 弹出主进程的保存对话框，把这几个动作导出成一个文件 */
    exportFile(ids: readonly string[]): Promise<ExportFileResult>;
    importPack(): Promise<ImportMotionPackResult>;
    exportPack(pack: MotionPack): Promise<ExportMotionPackResult>;
  };
  project: {
    archive(request: ArchiveRequest): Promise<ArchiveResult>;
    /** 弹出主进程的打开对话框 */
    open(): Promise<ProjectOpenResult>;
    /** 文件关联（M8）：主进程经命令通道发来的令牌换成打开的工程；令牌不认识或用过了时 missing */
    openRequested(token: string): Promise<ProjectOpenResult>;
    openRecent(id: string): Promise<ProjectOpenResult>;
    /** 保存到句柄对应的文件；句柄为 null 时弹出保存对话框 */
    save(handle: string | null, data: ProjectData, grant?: string): Promise<ProjectSaveResult>;
    /** 弹出保存对话框。grant 是外部客户端的授权编号：写盘前授权已收回时不写，按取消返回 */
    saveAs(data: ProjectData, grant?: string): Promise<ProjectSaveResult>;
    recents(): Promise<RecentProject[]>;
    inspectImages(ids: string[]): Promise<MediaImageState[]>;
    relinkFolder(targets: MediaFolderTarget[]): Promise<MediaFolderResult>;
    versions(handle: string): Promise<ProjectVersion[]>;
    openVersion(handle: string, versionId: string): Promise<ProjectRecoverResult>;
    /** 写一份没保存的工程的副本；data 为 null 是已经不需要了，删掉 */
    writeRecovery(handle: string | null, data: ProjectData | null): Promise<void>;
    /** 上次没有正常退出时留下的副本；没有时为 null */
    recoveryInfo(): Promise<RecoveryInfo | null>;
    /** 保存历史里的待处理记录，最多三份，按新到旧排列 */
    recoveryList(): Promise<RecoveryInfo[]>;
    /** 读取或清理指定副本，不接受文件路径。读出后仍保留，直到界面确认已接住才清理。 */
    restoreRecovery(id: string): Promise<ProjectRecoverResult>;
    discardRecovery(id: string): Promise<boolean>;
  };
  host: {
    /** 主进程请界面执行命令（H11）；请求在界面一侧再按 schema 校验。返回取消订阅的函数 */
    onCommand(callback: (request: HostCommandRequest) => void): () => void;
    /** 交回命令的结果；主进程按 schema 校验 */
    commandResult(result: HostCommandResult): Promise<boolean>;
    services(): Promise<ServiceInfo[]>;
    serviceAction(id: string, action: ServiceAction): Promise<void>;
    onServicesChanged(callback: () => void): () => void;
    onServiceActivity(callback: (event: ServiceActivity) => void): () => void;
    /** 界面就绪：首屏画完、初始模板装好、命令通道接好之后调用一次（M8） */
    ready(): Promise<void>;
  };
  /** 默认文件夹（6.11）：只传“哪一个”，路径由主进程的文件夹对话框选，回来的路径只用于显示 */
  folders: {
    get(): Promise<FoldersInfo>;
    choose(kind: FolderKind): Promise<FolderChooseResult>;
    reset(kind: FolderKind): Promise<FolderInfo>;
  };
  gl: {
    /** 打开独立的 OpenGL 渲染进程。成功时端口随后以 window 的 message 事件送到，id 相同 */
    connect(id: number, packId: string, options: Record<string, string>, dimension?: ShaderDimension): Promise<{ ok: true } | { ok: false; reason: string }>;
  };
  /** 自动更新：联网、下载和安装都在主进程，界面只看状态、发指令 */
  updates: {
    state(): Promise<UpdateState>;
    /** 手动检查（设置页的“检查更新”） */
    check(): Promise<UpdateState>;
    /** 下载并校验这台机器的安装包 */
    download(): Promise<UpdateState>;
    cancel(): Promise<void>;
    /** 运行下好的安装包并退出应用 */
    install(): Promise<UpdateState>;
    onChanged(callback: (state: UpdateState) => void): () => void;
  };
  /** 桌面端从启用的原版基底读配方；网页宿主没有这个命名空间。 */
  recipes?: { list(): Promise<RecipeList> };
  /** 从 Java 版存档取一块区域（docs/structures.md 第 15 节）；网页宿主没有 */
  worlds?: {
    /** 弹出主进程的对话框选存档文件夹或 zip；之前开着的存档会关掉 */
    open(kind: 'folder' | 'zip'): Promise<OpenWorldResult>;
    /** 一块俯视图；存档已经关了为 null */
    tile(request: WorldTileRequest): Promise<WorldTile | null>;
    inspect(request: WorldBoxRequest): Promise<InspectWorldResult>;
    import(request: WorldBoxRequest, name: string): Promise<ImportWorldResult>;
    close(world: string): Promise<void>;
  };
  /** 结构（docs/structures.md 4）：原版结构（只读用户的游戏文件）和导入的 .litematic、.schem、.nbt */
  structures: {
    vanillaPools?(): Promise<VanillaPools>;
    assemble?(request: AssembleRequest): Promise<AssembleResult>;
    list(): Promise<StructureList>;
    /** 尺寸、方块数（原版结构第一次查时解析）；没有时为 null */
    info(id: string): Promise<StructureInfo | null>;
    read(id: string): Promise<ReadStructure | null>;
    /** 弹出主进程的文件对话框导入 */
    import(): Promise<ImportStructureResult>;
    importDropped(file: File): Promise<ImportStructureResult>;
    remove(id: string): Promise<UserStructureInfo[]>;
    /** 把编辑器里的结构存成用户结构（.nbt，带搭建顺序）；ID 按内容哈希 */
    onChanged?(callback: (ids: string[]) => void): () => void;
    export?(id: string, format: StructureExportFormat): Promise<ExportStructureResult>;
    rename?(id: string, name: string): Promise<UserStructureInfo | null>;
    /** 外部客户端写的结构：用到的留下，没用上的删掉（只删还是草稿的） */
    keep?(ids: string[]): Promise<void>;
    removeDrafts?(ids: string[]): Promise<void>;
    save(request: SaveStructureRequest): Promise<SaveStructureResult>;
  };
  videos?: {
    import(): Promise<ImportVideoResult>;
    list(): Promise<UserVideoInfo[]>;
    frame(id: string, frameIndex: number, maxEdge: number): Promise<VideoFrame>;
    remove(id: string): Promise<boolean>;
    rename(id: string, name: string): Promise<UserVideoInfo | null>;
    onChanged(callback: (ids: [string]) => void): () => void;
  };
  /** 桌面版提供本机皮肤库；官网共用此宿主类型。 */
  /** 用户画过的纹理：存一张返回 ID，读不到为 null */
  textures?: {
    save(png: Uint8Array): Promise<string | null>;
    read(id: string): Promise<Uint8Array | null>;
  };
  skins?: {
    import(): Promise<ImportSkinResult>;
    /** 把画好的皮肤（PNG）存成库里的一张；和已有的一模一样时返回那一张 */
    save(name: string, png: Uint8Array): Promise<ImportSkinResult>;
    list(): Promise<UserSkinInfo[]>;
    read(id: string): Promise<Uint8Array | null>;
    readDefault(model: SkinValue['model']): Promise<Uint8Array | null>;
    remove(id: string): Promise<boolean>;
    /** 这些现在只有撤销记录还用得到，退出时再删；每次给全部 */
    removeOnQuit(ids: string[]): Promise<void>;
    rename(id: string, name: string): Promise<UserSkinInfo | null>;
    onChanged(callback: (ids: [string]) => void): () => void;
  };
  /** 桌面版提供模型库（docs/model-editor.md）；官网没有 */
  models?: {
    import(): Promise<ImportModelResult>;
    /** 只选文件和检查，确认前不更改库里的文件。 */
    previewReplacement(request: ModelReplacementRequest): Promise<ModelReplacementPreview>;
    /** 只在明确确认共用范围后才原位更新，默认给当前工程导入独立条目。 */
    replace(decision: ModelReplacementDecision): Promise<ModelReplacementResult>;
    /** 存一份编辑器里做好的 .bbmodel，返回新的（内容相同时是已有的）那一个 */
    save(name: string, file: Uint8Array): Promise<ImportModelResult>;
    list(): Promise<UserModelInfo[]>;
    read(id: string): Promise<Uint8Array | null>;
    remove(id: string): Promise<boolean>;
    /** 这些现在只有撤销记录还用得到，退出时再删；每次给全部 */
    removeOnQuit(ids: string[]): Promise<void>;
    rename(id: string, name: string): Promise<UserModelInfo | null>;
    onChanged(callback: (ids: [string]) => void): () => void;
  };
  /** 内嵌的建模组件（docs/model-editor.md 第 6 节）；下载、隔离的视图都在主进程。官网没有 */
  modelTool?: {
    /** 这次构建没有带、或组件还没有发布时为 null */
    state(): Promise<ModelToolState | null>;
    act(action: ModelToolAction): Promise<ModelToolState | null>;
    /** 在主窗口里打开模型库里的一个模型；装载好了才返回，这时还没有显示 */
    open(request: { model: string; language: 'zh-CN' | 'en' }): Promise<ModelToolOpenResult>;
    /** 放在窗口里的哪一块（CSS 像素）；null 是先藏起来，让对话框露出来 */
    place(bounds: ModelToolBounds | null): Promise<void>;
    dirty(): Promise<boolean>;
    /** 取回改好的模型并存成模型库里新的一个；组件还开着，由 close 关 */
    finish(): Promise<ModelToolFinishResult>;
    close(): Promise<void>;
    onChanged(callback: (state: ModelToolState) => void): () => void;
    onCrashed(callback: (reason: string) => void): () => void;
  };
  /** 用户导入的字体（复制在应用数据目录里，按内容哈希登记） */
  fonts: {
    list(): Promise<UserFontInfo[]>;
    /** 弹出主进程的文件对话框导入字体文件 */
    import(): Promise<ImportFontResult>;
    remove(id: string): Promise<UserFontInfo[]>;
    read(id: string): Promise<UserFontData | null>;
    /** 随应用内嵌的 Unifont 的字形表（第一次调用时主进程解析，之后给同一份）；读不了时为 null */
    embeddedUnifont(): Promise<UnihexTablesInfo | null>;
  };
  /** 代码窗口（2026-11 第二轮反馈）。两个窗口用同一个 preload；代码窗口的调用只有 send 会被主进程接受 */
  codeWindow: {
    open(): Promise<void>;
    close(): Promise<void>;
    /** 主窗口 → 代码窗口 */
    publish(message: CodeWindowDown): Promise<void>;
    /** 代码窗口 → 主窗口 */
    send(message: CodeWindowUp): Promise<void>;
    /** 代码窗口收主窗口的消息 */
    onDown(callback: (message: CodeWindowDown) => void): () => void;
    /** 主窗口收代码窗口的消息 */
    onUp(callback: (message: CodeWindowUp) => void): () => void;
  };
  /** 打开动画代码用的编辑器：应用自带 / 系统默认 / 指定程序（程序由主进程的对话框选，界面只看到文件名） */
  editors: {
    get(): Promise<EditorInfo>;
    setKind(kind: CodeEditorKind): Promise<EditorInfo>;
    chooseProgram(): Promise<EditorInfo & { canceled: boolean }>;
  };
  /** 动画文档文件：外部编辑器打开的就是它，改了推回主窗口 */
  animations: {
    openExternal(req: { key: string; text: string }): Promise<OpenExternalResult>;
    syncFile(req: { key: string; text: string }): Promise<void>;
    /** 这段动画脚本同意过没有（docs/animation-editor.md 15.5） */
    scriptTrusted(code: string): Promise<boolean>;
    /** 同意它；keep 是现在就记进文件，不然等工程存盘 */
    trustScript(code: string, keep: boolean): Promise<void>;
    onFileChanged(callback: (change: AnimationFileChange) => void): () => void;
  };
  cache: {
    getThumb(stamp: string, key: string): Promise<Uint8Array | null>;
    putThumb(stamp: string, key: string, png: Uint8Array): Promise<void>;
    clear(): Promise<void>;
    usage(): Promise<CacheUsage>;
  };
}
