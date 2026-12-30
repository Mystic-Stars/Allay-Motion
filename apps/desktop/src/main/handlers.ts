import { realpath, writeFile } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { app, dialog, type BrowserWindow } from 'electron';
import type { AppInfo, PickedFile } from '../shared/ipc-contract';
import type { AddPackResult, ChooseGameDirResult, ImportFontResult, ImportSoundsResult, UserFontData } from '../shared/resources';
import { IPC } from '../shared/ipc-channels';
import { TITLEBAR_OVERLAY_HEIGHT } from '../shared/theme-colors';
import { UnknownJobError, type ExportService } from './export/export-service';
import { ExportQueueStore } from './export/queue-store';
import type { FileGrants } from './file-grants';
import { MediaFolderResultSchema, MediaImageStatesSchema } from '../shared/project-media';
import { MAX_IMAGE_BYTES, ordinaryImage } from './project/image-links';
import { relinkMediaFolder } from './project/media-folder';
import { readBounded } from './resources/png-file';
import { IpcRejected, type createIpcRegistrar } from './ipc';
import type { EmbeddedUnifont, UserFontStore } from './resources/fonts';
import { z } from 'zod';
import { type UserVideoStore, VIDEO_EXTENSIONS } from './resources/videos';
import { ImportVideoResultSchema, UserVideoInfoSchema, VideoFrameSchema } from '../shared/videos';
import type { UserTextureStore } from './resources/user-textures';
import { TextureReadResultSchema, TextureSaveResultSchema } from '../shared/textures';
import type { UserModelStore } from './resources/models';
import type { UserSkinStore } from './resources/skins';
import { ImportModelResultSchema, ModelListSchema, ModelReadResultSchema, UserModelInfoSchema, ModelReplacementPreviewSchema, ModelReplacementResultSchema } from '../shared/models';
import { ImportSkinResultSchema, SkinListSchema, SkinReadResultSchema, SkinRemoveResultSchema, SkinRenameResultSchema } from '../shared/skins';
import type { ResourceService } from './resources/service';
import type { StructureService } from './resources/structures';
import type { WorldService } from './resources/worlds';
import type { OpenWorldResult } from '../shared/worlds';
import { AssembleResultSchema, VanillaPoolsSchema, type ImportStructureResult } from '../shared/structures';
import type { SettingsStore } from './settings-store';
import type { ThumbCache } from './thumb-cache';
import type { ExportFileResult, StageResult } from '../shared/templates';
import type { PresetStore } from './templates/preset-store';
import { ChannelStyleStore } from './templates/channel-style-store';
import type { CloseGuard } from './close-guard';
import type { ProjectService } from './project/service';
import { ProjectArchive } from './project/archive';
import { ARCHIVE_EXTENSION } from '../shared/project-archive';
import { PROJECT_EXTENSION, type ProjectOpenResult, type ProjectSaveResult } from '../shared/project';
import type { TemplateService } from './templates/service';
import type { TemplateDevService } from './templates/dev-service';
import { OversizedResultError, type HostCommandChannel } from './host-commands';
import type { OpenFileQueue } from './open-files';
import type { FolderService } from './folders';
import type { TrustedScripts } from './trusted-scripts';
import type { GlHost } from './gl-host';
import type { UpdateService } from './updates/service';

import type { CodeWindowService } from './code-window';
import type { ExternalEditorService } from './external-editor';
import type { ModelToolService } from './model-tool';
import { readMotionPack, writeMotionPack, type MotionStore } from './motion-store';
import { MOTION_PACK_EXT, type ExportMotionPackResult, type ImportMotionPackResult } from '../shared/motion-pack';
import { MOTION_EXT, type ImportMotionsResult } from '../shared/motions';
import { ModelToolFinishResultSchema, ModelToolOpenResultSchema, ModelToolStateSchema } from '../shared/model-tool';
import { UnknownCoverError, type CoverService } from './export/cover-service';

export interface HandlerDeps {
  registrar: ReturnType<typeof createIpcRegistrar>;
  settings: SettingsStore;
  grants: FileGrants;
  exports: ExportService;
  /** 封面的保存（docs/cover-maker.md 6） */
  covers: CoverService;
  resources: ResourceService;
  /** 用户导入的字体（2026-11） */
  fonts: UserFontStore;
  skins: UserSkinStore;
  textures: UserTextureStore;
  models: UserModelStore;
  videos: UserVideoStore;
  /** 结构（docs/structures.md 4） */
  structures: StructureService;
  /** 从存档导入一块区域 */
  worlds: WorldService;
  /** 内嵌的 Unifont（不给时 fonts.embeddedUnifont 返回 null） */
  embeddedUnifont?: EmbeddedUnifont;
  thumbs: ThumbCache;
  templates: TemplateService;
  templateDev: TemplateDevService;
  hostCommands: HostCommandChannel;
  /** 文件关联与第二实例参数（M8）：令牌换路径 */
  openFiles: OpenFileQueue;
  /** 默认文件夹（界面增强） */
  folders: FolderService;
  trustedScripts: TrustedScripts;
  /** 自动更新（docs/decisions.md“自动更新”） */
  updates: UpdateService;
  glHost: GlHost;
  /** 界面就绪（host.ready） */
  onRendererReady(): void;
  presets: PresetStore;
  /** 个人动作库（docs/animation-editor.md 6.22.1） */
  motions: MotionStore;
  projects: ProjectService;
  closeGuard: CloseGuard;
  /** 外部客户端的这次编辑授权还有没有效（local-services.ts） */
  editGranted(grant: string): boolean;
  /** 测试开关：工程的打开、保存对话框不弹出，直接用这个路径（只在未打包时非空） */
  projectPathForTests: string | null;
  testHooks: boolean;
  /** 启动时先显示“新建”页：没有要打开的文件 */
  startPage(): boolean;
  /** 代码窗口与外部编辑器（2026-11 第二轮反馈） */
  codeWindow: CodeWindowService;
  externalEditor: ExternalEditorService;
  modelTool: ModelToolService;
  getMainWindow(): BrowserWindow | null;
}

/** 主进程的保存对话框；取消时为 null */
async function pickSavePath(win: BrowserWindow | null, defaultName: string, ext: string): Promise<string | null> {
  if (!win) return null;
  const result = await dialog.showSaveDialog(win, { defaultPath: defaultName, filters: [{ name: ext, extensions: [ext] }] });
  return result.canceled || !result.filePath ? null : result.filePath;
}

/** 未知的任务 ID 是调用方的错，拒绝这次调用，不当成主进程内部错误 */
async function knownJob<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof UnknownJobError) throw new IpcRejected('unknown export job');
    throw error;
  }
}

export function registerHandlers({ registrar, settings, grants, exports, covers, resources, fonts, skins, textures, models, videos, structures, worlds, embeddedUnifont, thumbs, templates, templateDev, hostCommands, openFiles, folders, trustedScripts, updates, glHost, onRendererReady, presets, motions, projects, closeGuard, editGranted, projectPathForTests, testHooks, getMainWindow, startPage, codeWindow, externalEditor, modelTool }: HandlerDeps): void {
  const { handle } = registrar;

  handle(IPC.app.info, (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    userDataDir: app.getPath('userData'),
    systemLocale: app.getPreferredSystemLanguages()[0] ?? app.getLocale(),
    testHooks,
    startPage: startPage(),
  }));

  handle(IPC.settings.get, () => settings.ui);
  handle(IPC.settings.set, (_event, patch) => settings.updateUi(patch));

  handle(IPC.window.setTitleBarColors, (_event, colors) => {
    const win = getMainWindow();
    // macOS 的窗口按钮（红绿灯）由系统绘制，颜色不可设（setTitleBarOverlay 只在 Windows、Linux 上有效）
    if (!win || win.isDestroyed() || process.platform === 'darwin') return;
    win.setTitleBarOverlay({ color: colors.color, symbolColor: colors.symbolColor, height: TITLEBAR_OVERLAY_HEIGHT });
  });

  // 只重新载入发起请求的那个窗口的页面（同一个 app:// 地址，不经导航拦截之外的任何路）
  handle(IPC.window.reload, (event) => {
    event.sender.reload();
  });
  handle(IPC.window.setUnsaved, (_event, unsaved) => closeGuard.setUnsaved(unsaved));
  handle(IPC.window.closeAnswer, (_event, answer) => closeGuard.answer(answer === 'close'));

  handle(IPC.files.pickImage, async (): Promise<PickedFile | null> => {
    const win = getMainWindow();
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    const path = result.filePaths[0];
    if (result.canceled || !path) return null;
    // 用户可能通过目录联接选择图片。在签发时就固定真实文件，之后联接改指向不会扩大授权。
    const actual = await realpath(path).catch(() => null);
    return actual && await ordinaryImage(actual) ? { ref: grants.grant(actual), name: basename(path) } : null;
  });

  handle(IPC.files.read, async (_event, ref) => {
    if (projects.images.isOffline(ref)) return null;
    const path = grants.resolve(ref);
    if (!path) throw new IpcRejected('unknown file reference');
    if (!(await ordinaryImage(path))) return null;
    const bytes = await readBounded(path, MAX_IMAGE_BYTES);
    return bytes ? new Uint8Array(bytes) : null;
  });

  // ---- resources（03-assets.md）----
  handle(IPC.resources.layers, async () => {
    await resources.whenOpened();
    return resources.state();
  });
  handle(IPC.resources.stamp, async () => {
    await resources.whenOpened();
    return resources.resourceStamp;
  });
  handle(IPC.resources.read, (_event, path) => resources.read(path));
  handle(IPC.resources.readTexture, (_event, id) => resources.readTexture(id));
  handle(IPC.resources.list, (_event, prefix) => resources.list(prefix));
  handle(IPC.resources.soundVariants, (_event, id) => resources.soundVariants(id));
  handle(IPC.resources.soundLibrary, () => resources.soundLibrary());
  handle(IPC.resources.soundFiles, (_event, files, fetch) => resources.soundFiles(files, fetch));
  handle(IPC.resources.fontProviders, (_event, id) => resources.fontProviders(id));
  handle(IPC.resources.unihexTables, (_event, file, overrides) => resources.unihexTables(file, overrides));
  handle(IPC.resources.blockNames, () => resources.blockNames());
  handle(IPC.resources.gameLang, () => resources.gameLang());
  handle(IPC.resources.catalog, () => resources.catalog());
  handle(IPC.resources.readMany, (_event, paths) => resources.readMany(paths));
  handle(IPC.resources.hasTextures, (_event, ids) => resources.hasTextures(ids));

  handle(IPC.recipes.list, () => resources.listRecipes());

  // ---- structures：原版结构和用户导入的结构（docs/structures.md 4）----
  handle(IPC.structures.vanillaPools, async () => {
    await resources.whenOpened();
    return VanillaPoolsSchema.parse(await structures.vanillaPools());
  });
  handle(IPC.structures.assemble, async (_event, request) => {
    await resources.whenOpened();
    return AssembleResultSchema.parse(await structures.assemble(request));
  });
  handle(IPC.structures.list, async () => {
    await resources.whenOpened();
    return structures.list();
  });
  handle(IPC.structures.info, (_event, id) => structures.info(id));
  handle(IPC.structures.read, (_event, id) => structures.read(id));
  handle(IPC.structures.import, async (): Promise<ImportStructureResult> => {
    const win = getMainWindow();
    if (!win) return { canceled: true };
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Structures', extensions: ['litematic', 'schem', 'nbt'] }] });
    const path = result.filePaths[0];
    if (result.canceled || !path) return { canceled: true };
    return structures.store.importFile(path);
  });
  // 拖放：路径由 preload 用 webUtils.getPathForFile 从真实的 File 取得（1.6 第 6 条）
  handle(IPC.structures.importDropped, (_event, path) => {
    if (!isAbsolute(path)) throw new IpcRejected('dropped file has no path');
    return structures.store.importFile(path);
  });
  handle(IPC.structures.export, (_event, id, format) => structures.exportFile(id, format, (name) => pickSavePath(getMainWindow(), name, format)));
  handle(IPC.structures.rename, (_event, id, name) => structures.store.rename(id, name));
  handle(IPC.structures.keep, (_event, ids) => structures.store.keep(ids));
  handle(IPC.structures.removeDrafts, (_event, ids) => structures.store.removeDrafts(ids));
  handle(IPC.structures.save, (_event, request) => structures.store.saveData(request));
  handle(IPC.structures.remove, async (_event, id) => {
    await structures.remove(id);
    return structures.store.list();
  });

  // 存档：路径只来自这里的对话框，不进日志，也不交给渲染进程（docs/structures.md 第 15 节）
  handle(IPC.worlds.open, async (_event, kind): Promise<OpenWorldResult> => {
    const win = getMainWindow();
    if (!win) return { canceled: true };
    const result = await dialog.showOpenDialog(win, kind === 'folder' ? { properties: ['openDirectory'] } : { properties: ['openFile'], filters: [{ name: 'ZIP', extensions: ['zip'] }] });
    const path = result.filePaths[0];
    return result.canceled || !path ? { canceled: true } : worlds.open(path);
  });
  handle(IPC.worlds.tile, (_event, request) => worlds.tile(request));
  handle(IPC.worlds.inspect, (_event, request) => worlds.inspect(request));
  handle(IPC.worlds.import, (_event, request, name) => worlds.import(request, name));
  handle(IPC.worlds.close, (_event, id) => worlds.close(id));

  handle(IPC.videos.import, async () => {
    const win = getMainWindow();
    const result = win ? await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'MP4 / WebM / MOV / MKV', extensions: VIDEO_EXTENSIONS }] }) : null;
    const path = result?.canceled ? null : result?.filePaths[0];
    return ImportVideoResultSchema.parse(path ? await videos.importFile(path) : { canceled: true });
  });
  handle(IPC.videos.list, async () => UserVideoInfoSchema.array().parse(await videos.list()));
  handle(IPC.videos.remove, async (_event, id) => z.boolean().parse(await videos.remove(id)));
  handle(IPC.videos.rename, async (_event, id, name) => UserVideoInfoSchema.nullable().parse(await videos.rename(id, name)));
  handle(IPC.videos.frame, async (_event, id, index, edge) => VideoFrameSchema.parse(await videos.frame(id, index, edge)));

  handle(IPC.textures.save, async (_event, png) => TextureSaveResultSchema.parse(await textures.save(png)));
  handle(IPC.textures.read, async (_event, id) => TextureReadResultSchema.parse(await textures.read(id)));
  handle(IPC.skins.import, async () => {
    const win = getMainWindow();
    const result = win ? await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'PNG', extensions: ['png'] }] }) : null;
    const path = result?.canceled ? null : result?.filePaths[0];
    return ImportSkinResultSchema.parse(path ? await skins.importFile(path) : { canceled: true });
  });
  handle(IPC.skins.save, async (_event, name, png) => ImportSkinResultSchema.parse(await skins.save(name, png)));
  handle(IPC.skins.list, async () => SkinListSchema.parse(await skins.list()));
  handle(IPC.skins.read, async (_event, id) => SkinReadResultSchema.parse(await skins.read(id)));
  handle(IPC.skins.readDefault, async (_event, model) => SkinReadResultSchema.parse(await resources.readDefaultSkin(model)));
  handle(IPC.skins.remove, async (_event, id) => SkinRemoveResultSchema.parse(await skins.remove(id)));
  handle(IPC.skins.removeOnQuit, (_event, ids) => skins.removeOnQuit(ids));
  handle(IPC.skins.rename, async (_event, id, name) => SkinRenameResultSchema.parse(await skins.rename(id, name)));

  // ---- models：模型库（docs/model-editor.md）----
  const pickModel = async () => {
    const win = getMainWindow();
    const result = win ? await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Blockbench', extensions: ['bbmodel'] }] }) : null;
    return result?.canceled ? undefined : result?.filePaths[0];
  };
  handle(IPC.models.import, async () => {
    const path = await pickModel();
    return ImportModelResultSchema.parse(path ? await models.importFile(path) : { canceled: true });
  });
  const modelOwners = new WeakSet<Electron.WebContents>();
  handle(IPC.models.previewReplacement, async ({ sender }, request) => {
    models.discardReplacement();
    if (!modelOwners.has(sender)) {
      modelOwners.add(sender);
      const release = () => models.discardReplacement();
      sender.on('did-start-loading', release);
      sender.on('render-process-gone', release);
      sender.once('destroyed', release);
    }
    const frame = sender.mainFrame;
    const path = await pickModel();
    return ModelReplacementPreviewSchema.parse(path && !sender.isDestroyed() && sender.mainFrame === frame
      ? await models.previewReplacement(request, path)
      : { canceled: true });
  });
  handle(IPC.models.replace, async (_event, decision) => ModelReplacementResultSchema.parse(await models.decideReplacement(decision)));
  handle(IPC.models.save, async (_event, name, file) => ImportModelResultSchema.parse(await models.save(name, file)));
  handle(IPC.models.list, async () => ModelListSchema.parse(await models.list()));
  handle(IPC.models.read, async (_event, id) => ModelReadResultSchema.parse(await models.read(id)));
  handle(IPC.models.remove, async (_event, id) => z.boolean().parse(await models.remove(id)));
  handle(IPC.models.removeOnQuit, (_event, ids) => models.removeOnQuit(ids));
  handle(IPC.models.rename, async (_event, id, name) => UserModelInfoSchema.nullable().parse(await models.rename(id, name)));
  handle(IPC.modelTool.state, async () => ModelToolStateSchema.nullable().parse(await modelTool.state()));
  handle(IPC.modelTool.act, async (_event, action) => ModelToolStateSchema.nullable().parse(await modelTool.act(action)));
  handle(IPC.modelTool.open, async (_event, { model, language }) => ModelToolOpenResultSchema.parse(await modelTool.open(model, language)));
  handle(IPC.modelTool.place, (_event, bounds) => modelTool.place(bounds));
  handle(IPC.modelTool.dirty, async () => z.boolean().parse(await modelTool.dirty()));
  handle(IPC.modelTool.finish, async () => ModelToolFinishResultSchema.parse(await modelTool.finish()));
  handle(IPC.modelTool.close, () => modelTool.leave());

  // ---- fonts：用户导入的字体（docs/decisions.md“2026-11 反馈：原版动画还原与字体”）----
  handle(IPC.fonts.list, () => fonts.list());
  handle(IPC.fonts.embeddedUnifont, () => embeddedUnifont?.get() ?? null);
  handle(IPC.fonts.import, async (): Promise<ImportFontResult> => {
    const win = getMainWindow();
    if (!win) return { canceled: true };
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Fonts', extensions: ['ttf', 'otf', 'woff', 'woff2', 'bdf'] }] });
    const path = result.filePaths[0];
    if (result.canceled || !path) return { canceled: true };
    return fonts.importFile(path);
  });
  handle(IPC.fonts.remove, async (_event, id) => {
    await fonts.remove(id);
    return fonts.list();
  });
  handle(IPC.fonts.read, async (_event, id): Promise<UserFontData | null> => {
    const font = await fonts.read(id);
    if (!font) return null;
    return font.kind === 'bdf' ? { kind: 'bdf', ...font.tables } : font;
  });
  handle(IPC.resources.detectMinecraft, () => resources.detectMinecraft());
  handle(IPC.resources.setVanilla, (_event, patch) => resources.setVanilla(patch));
  handle(IPC.resources.chooseGameDir, async (): Promise<ChooseGameDirResult> => {
    const win = getMainWindow();
    if (!win) return { canceled: true };
    const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    const dir = result.filePaths[0];
    if (result.canceled || !dir) return { canceled: true };
    return resources.useGameDir(dir);
  });
  handle(IPC.resources.downloadVanilla, () => resources.downloadVanilla());
  handle(IPC.resources.cancelDownload, () => resources.cancelDownload());
  handle(IPC.resources.addPack, async (_event, kind): Promise<AddPackResult> => {
    const win = getMainWindow();
    if (!win) return { canceled: true };
    const result = await dialog.showOpenDialog(
      win,
      kind === 'zip' ? { properties: ['openFile'], filters: [{ name: 'Resource pack', extensions: ['zip', 'jar'] }] } : { properties: ['openDirectory'] },
    );
    const path = result.filePaths[0];
    if (result.canceled || !path) return { canceled: true };
    return resources.addPackFromPath(path);
  });
  // 拖放：路径由 preload 用 webUtils.getPathForFile 从真实的 File 取得（1.6 第 6 条）
  handle(IPC.resources.addDroppedPack, (_event, path) => {
    if (!isAbsolute(path)) throw new IpcRejected('dropped file has no path');
    return resources.addPackFromPath(path);
  });
  handle(IPC.resources.removeLayer, (_event, id) => resources.removeLayer(id));
  handle(IPC.resources.reorder, (_event, ids) => resources.reorder(ids));
  handle(IPC.resources.setEnabled, (_event, id, enabled) => resources.setEnabled(id, enabled));
  handle(IPC.resources.versions, async () => {
    await resources.whenOpened();
    return resources.versions();
  });
  // 联网只在用户点了按钮后（M2a 的下载例外：只访问 Mojang 的三个主机，边界写死在 download.ts）
  handle(IPC.resources.fetchRemoteVersions, () => resources.fetchRemoteVersions());
  handle(IPC.resources.addVanillaSource, (_event, source) => resources.addVanillaSource(source));
  handle(IPC.resources.downloadVanillaVersion, (_event, versionId) => resources.downloadVanilla(versionId));
  handle(IPC.resources.localPacks, () => resources.localPacks());
  handle(IPC.resources.addLocalPack, (_event, path) => {
    if (!isAbsolute(path)) throw new IpcRejected('local pack path must be absolute');
    return resources.addLocalPack(path);
  });
  handle(IPC.resources.shaderPacks, () => resources.shaderPacks());
  handle(IPC.resources.readShaderPack, (_event, id) => resources.readShaderPack(id));
  handle(IPC.resources.importSounds, async (): Promise<ImportSoundsResult> => {
    const win = getMainWindow();
    if (!win) return { canceled: true };
    const result = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: ['ogg', 'wav'] }] });
    if (result.canceled || result.filePaths.length === 0) return { canceled: true };
    return resources.importSounds(result.filePaths.slice(0, 100));
  });
  handle(IPC.resources.removeImportedSound, (_event, id) => resources.removeImportedSound(id));

  // ---- templates（04-templates.md 4.7–4.9）----
  handle(IPC.templates.list, () => templates.list());
  handle(IPC.templates.read, (_event, id, version) => templates.read(id, version));
  handle(IPC.templates.readAsset, (_event, source, path) => templates.readAsset(source, path));
  handle(IPC.templates.install, async (): Promise<StageResult> => {
    const win = getMainWindow();
    if (!win) return { canceled: true };
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Template', extensions: ['allaytpl'] }] });
    const path = result.filePaths[0];
    if (result.canceled || !path) return { canceled: true };
    return templates.stage(path);
  });
  // 拖放：路径由 preload 用 webUtils.getPathForFile 从真实的 File 取得（1.6 第 6 条）
  handle(IPC.templates.installDropped, (_event, path) => {
    if (!isAbsolute(path)) throw new IpcRejected('dropped file has no path');
    return templates.stage(path);
  });
  // 文件关联（M8）：路径只在主进程，界面拿主进程签发的一次性令牌来换（1.6 第 6 条）
  handle(IPC.templates.installRequested, (_event, token): Promise<StageResult> | StageResult => {
    const path = openFiles.take(token, 'template');
    return path ? templates.stage(path) : { ok: false, error: { code: 'staging-expired', detail: 'open request is unknown or already used' } };
  });
  handle(IPC.templates.commitInstall, (_event, stagingId, report) => templates.commit(stagingId, report));
  handle(IPC.templates.cancelInstall, (_event, stagingId) => templates.cancel(stagingId));
  handle(IPC.templates.remove, (_event, id, version) => templates.remove(id, version));
  handle(IPC.templates.exportPackage, async (_event, id, version): Promise<ExportFileResult> => {
    const bytes = await templates.exportPackage(id, version);
    if (!bytes) throw new IpcRejected('unknown template');
    const path = await pickSavePath(getMainWindow(), `${id}-${version}.allaytpl`, 'allaytpl');
    if (!path) return { canceled: true };
    await writeFile(path, bytes);
    return { ok: true, path };
  });
  // 另存为派生模板：用户选的图片（file: 引用）由主进程按引用读出、复制进模板的 assets/（4.7）
  handle(IPC.templates.saveDerived, (_event, req) => templates.saveDerived(req, (ref) => grants.resolve(ref)));
  // 模板开发模式（MD）：路径全由主进程按 id 和版本决定，只认用户模板目录里的文件夹（1.6 第 6 条）
  handle(IPC.templates.copyBuiltin, (_event, req) => templateDev.copyBuiltin(req));
  handle(IPC.templates.writeDevFiles, (_event, id, version) => templateDev.writeDevFiles({ id, version }));
  handle(IPC.templates.openFolder, (_event, id, version) => templateDev.openFolder({ id, version }));
  // 内嵌代码编辑（只写用户模板的 template.js）与自建动画转为模板（2026-11）
  handle(IPC.templates.readSource, (_event, id, version) => templateDev.readSource({ id, version }));
  handle(IPC.templates.writeSource, (_event, req) => templateDev.writeSource(req));
  handle(IPC.templates.createFromAnimation, (_event, req) => templateDev.createFromAnimation(req.text, (ref) => grants.resolve(ref), req.assetSource));
  handle(IPC.templates.readAnimation, (_event, id, version) => templateDev.readAnimation({ id, version }));
  handle(IPC.templates.updateFromAnimation, (_event, req) => templateDev.updateFromAnimation(req, (ref) => grants.resolve(ref)));

  // ---- 代码窗口（来源：open/close/publish 只认主窗口，send 只认代码窗口，见 ipc-guard.ts）----
  handle(IPC.codeWindow.open, () => codeWindow.open());
  handle(IPC.codeWindow.close, () => codeWindow.close());
  handle(IPC.codeWindow.publish, (_event, message) => codeWindow.publish(message));
  handle(IPC.codeWindow.send, (_event, message) => codeWindow.receive(message));
  // ---- 外部编辑器与动画文档文件：程序路径只来自主进程的对话框，文件在应用自己的目录里（1.6 第 6 条）----
  handle(IPC.editors.get, () => externalEditor.info());
  handle(IPC.editors.setKind, (_event, kind) => externalEditor.setKind(kind));
  handle(IPC.editors.chooseProgram, () => externalEditor.chooseProgram());
  handle(IPC.animations.openExternal, (_event, req) => externalEditor.openExternal(req.key, req.text));
  handle(IPC.animations.syncFile, (_event, req) => externalEditor.syncFile(req.key, req.text));
  handle(IPC.animations.scriptTrusted, (_event, code) => trustedScripts.has(code));
  handle(IPC.animations.trustScript, (_event, code, keep) => trustedScripts.trust(code, keep));

  // ---- 主进程到界面的命令通道（H11）：界面交回结果 ----
  handle(IPC.host.commandResult, (_event, result) => {
    try {
      return hostCommands.receive(result);
    } catch (error) {
      if (error instanceof OversizedResultError) throw new IpcRejected('invalid arguments');
      throw error;
    }
  });
  handle(IPC.host.ready, () => onRendererReady());

  // ---- project（1.9）----
  let archive: ProjectArchive | undefined;
  handle(IPC.project.archive, (_event, request) => {
    const testPath = projectPathForTests && testHooks ? projectPathForTests + '.' + ARCHIVE_EXTENSION : null;
    archive ??= new ProjectArchive({
      userDataDir: app.getPath('userData'), appVersion: app.getVersion(), grants, images: projects.images,
      models, skins, videos, structures: structures.store, fonts, resources, templates,
      save: async (name) => testPath ?? pickSavePath(getMainWindow(), await folders.projectSavePath(name), ARCHIVE_EXTENSION),
      choose: async () => {
        if (testPath) return testPath;
        const win = getMainWindow();
        if (!win) return null;
        const defaultPath = await folders.projectOpenPath();
        const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: ARCHIVE_EXTENSION, extensions: [ARCHIVE_EXTENSION] }], ...(defaultPath ? { defaultPath } : {}) });
        return result.canceled ? null : result.filePaths[0] ?? null;
      },
    });
    return archive.run(request);
  });
  const pickProjectToOpen = async (): Promise<string | null> => {
    if (projectPathForTests) return projectPathForTests;
    const win = getMainWindow();
    if (!win) return null;
    const defaultPath = await folders.projectOpenPath();
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Project', extensions: [PROJECT_EXTENSION] }], ...(defaultPath ? { defaultPath } : {}) });
    const path = result.filePaths[0];
    return result.canceled || !path ? null : path;
  };
  // 新工程的“保存”“另存为”：对话框从默认保存文件夹开始（能用时，6.11）
  const pickProjectToSave = async (name: string): Promise<string | null> => {
    if (projectPathForTests) return projectPathForTests;
    return pickSavePath(getMainWindow(), await folders.projectSavePath(`${name.replace(/[\\/:*?"<>|]/g, '_')}.${PROJECT_EXTENSION}`), PROJECT_EXTENSION);
  };
  handle(IPC.project.open, async (): Promise<ProjectOpenResult> => {
    const path = await pickProjectToOpen();
    return path ? projects.openPath(path) : { canceled: true };
  });
  handle(IPC.project.openRequested, (_event, token): Promise<ProjectOpenResult> | ProjectOpenResult => {
    const path = openFiles.take(token, 'project');
    return path ? projects.openPath(path) : { ok: false, error: 'missing' };
  });
  handle(IPC.project.openRecent, (_event, id) => projects.openRecent(id));
  handle(IPC.project.save, async (_event, handle, data, grant): Promise<ProjectSaveResult> => {
    const known = handle ? projects.pathOf(handle) : null;
    if (handle && !known) throw new IpcRejected('unknown project handle');
    return projects.savePicked(() => known ?? pickProjectToSave(data.name), data, () => grant === undefined || editGranted(grant));
  });
  handle(IPC.project.saveAs, (_event, data, grant): Promise<ProjectSaveResult> =>
    projects.savePicked(() => pickProjectToSave(data.name), data, () => grant === undefined || editGranted(grant)));
  handle(IPC.project.recents, () => projects.recents());
  handle(IPC.project.inspectImages, async (_event, ids) => MediaImageStatesSchema.parse(await projects.images.inspect(ids)));
  handle(IPC.project.relinkFolder, async (_event, targets) => {
    const win = getMainWindow();
    if (!win) return { canceled: true } as const;
    const choice = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    const dir = choice.filePaths[0];
    if (choice.canceled || !dir) return { canceled: true } as const;
    return MediaFolderResultSchema.parse(await relinkMediaFolder({ projects, grants, structures, skins, models, textures, videos, fonts, resources }, dir, targets));
  });
  handle(IPC.project.versions, (_event, handle) => projects.versions(handle));
  handle(IPC.project.openVersion, (_event, handle, id) => projects.openVersion(handle, id));
  handle(IPC.project.writeRecovery, (_event, handle, data) => {
    if (handle && !projects.pathOf(handle)) throw new IpcRejected('unknown project handle');
    return projects.writeRecovery(handle, data);
  });
  handle(IPC.project.recoveryInfo, () => projects.recoveryInfo());
  handle(IPC.project.recoveryList, () => projects.recoveryList());
  handle(IPC.project.restoreRecovery, (_event, id) => projects.restoreRecovery(id));
  handle(IPC.project.discardRecovery, (_event, id) => projects.discardRecovery(id));

  const styles = new ChannelStyleStore(app.getPath('userData'), grants, skins);
  handle(IPC.channelStyles.list, () => styles.list());
  handle(IPC.channelStyles.read, (_event, id) => styles.read(id));
  handle(IPC.channelStyles.save, (_event, req) => styles.save(req));
  handle(IPC.channelStyles.remove, (_event, id) => styles.remove(id));
  handle(IPC.channelStyles.skinTexture, (_event, id) => styles.skinTexture(id));
  handle(IPC.channelStyles.pickImages, async () => {
    const win = getMainWindow();
    if (!win) return null;
    const picked = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    return picked.canceled ? null : styles.grantImages(picked.filePaths);
  });

  // ---- presets（4.7）----
  handle(IPC.presets.list, () => presets.list());
  handle(IPC.presets.save, (_event, req) => presets.save(req));
  handle(IPC.presets.remove, (_event, id) => presets.remove(id));
  handle(IPC.presets.importFile, async () => {
    const win = getMainWindow();
    if (!win) return { canceled: true } as const;
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Preset', extensions: ['allaypreset'] }] });
    const path = result.filePaths[0];
    if (result.canceled || !path) return { canceled: true } as const;
    return presets.importFrom(path);
  });
  handle(IPC.presets.exportFile, async (_event, id): Promise<ExportFileResult> => {
    const text = await presets.contents(id);
    if (text === null) throw new IpcRejected('unknown preset');
    const path = await pickSavePath(getMainWindow(), 'preset.allaypreset', 'allaypreset');
    if (!path) return { canceled: true };
    await writeFile(path, text, 'utf8');
    return { ok: true, path };
  });

  // ---- motions（个人动作库，docs/animation-editor.md 6.22.1）----
  handle(IPC.motions.list, () => motions.list());
  handle(IPC.motions.importPack, async (): Promise<ImportMotionPackResult> => {
    const win = getMainWindow();
    if (!win) return { canceled: true };
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Motion pack', extensions: [MOTION_PACK_EXT] }] });
    const path = result.filePaths[0];
    return result.canceled || !path ? { canceled: true } : readMotionPack(path);
  });
  handle(IPC.motions.exportPack, async (_event, pack): Promise<ExportMotionPackResult> => {
    const path = await pickSavePath(getMainWindow(), `motions.${MOTION_PACK_EXT}`, MOTION_PACK_EXT);
    return path ? writeMotionPack(path, pack) : { canceled: true };
  });
  handle(IPC.motions.save, (_event, motion) => motions.save(motion));
  handle(IPC.motions.update, (_event, id, patch) => motions.update(id, patch));
  handle(IPC.motions.remove, (_event, id) => motions.remove(id));
  handle(IPC.motions.importFile, async (): Promise<ImportMotionsResult> => {
    const win = getMainWindow();
    if (!win) return { canceled: true };
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Motion', extensions: [MOTION_EXT] }] });
    const path = result.filePaths[0];
    return result.canceled || !path ? { canceled: true } : motions.importFile(path);
  });
  handle(IPC.motions.exportFile, async (_event, ids): Promise<ExportFileResult> => {
    const text = await motions.contents(ids);
    if (text === null) throw new IpcRejected('unknown motion');
    const path = await pickSavePath(getMainWindow(), `motion.${MOTION_EXT}`, MOTION_EXT);
    if (!path) return { canceled: true };
    await writeFile(path, text, 'utf8');
    return { ok: true, path };
  });

  // ---- cache（缩略图，3.10）----
  handle(IPC.cache.getThumb, (_event, stamp, key) => thumbs.get(stamp, key));
  handle(IPC.cache.putThumb, async (_event, stamp, key, png) => {
    // 资源栈已经变了：渲染进程里在途的旧封面、旧缩略图不再写（写进旧 stamp 的目录会把当前 stamp 的目录当成“旧的”删掉）
    if (stamp !== resources.resourceStamp) return;
    if (!(await thumbs.put(stamp, key, png))) throw new IpcRejected('thumbnail is not a PNG');
  });
  handle(IPC.cache.clear, () => thumbs.clear());
  handle(IPC.cache.usage, () => thumbs.usage());

  // ---- folders（6.11）：渲染进程只说哪一个，路径来自主进程的文件夹对话框 ----
  handle(IPC.folders.get, () => folders.all());
  handle(IPC.folders.choose, (_event, kind) => folders.choose(kind));
  handle(IPC.folders.reset, (_event, kind) => folders.reset(kind));

  // ---- gl：光影的独立渲染进程 ----
  handle(IPC.gl.connect, async (event, id, packId, options, dimension) => {
    try {
      // 着色器源码只从主进程自己扫描到的包里来，不经过引擎 Worker（1.6）
      const data = await resources.readShaderPack(packId);
      if (!data) throw new Error('the shader pack is no longer available');
      const port = await glHost.connect({ data, options, dimension });
      event.sender.postMessage(IPC.gl.port, id, [port]);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: String(error instanceof Error ? error.message : error).slice(0, 1024) };
    }
  });

  // ---- updates：联网只在主进程（docs/decisions.md“自动更新”）----
  handle(IPC.updates.state, () => updates.current);
  handle(IPC.updates.check, () => updates.check(true));
  handle(IPC.updates.download, () => updates.download());
  handle(IPC.updates.cancel, () => updates.cancel());
  handle(IPC.updates.install, () => updates.install());

  handle(IPC.export.ffmpegInfo, () => exports.ffmpegInfo());
  handle(IPC.export.start, (_event, req) => exports.start(req));
  handle(IPC.export.writeFrame, (_event, jobId, pixels) => knownJob(() => exports.writeFrame(jobId, pixels)));
  handle(IPC.export.replayFrame, (_event, jobId, index) => knownJob(() => exports.replayFrame(jobId, index)));
  handle(IPC.export.updateResume, (_event, jobId, update) => knownJob(() => exports.updateResume(jobId, update, (id) => videos.resumeStamp(id))));
  handle(IPC.export.listResumes, () => exports.listResumes());
  handle(IPC.export.discardResume, (_event, id) => exports.discardResume(id));
  handle(IPC.export.writeAudio, (_event, jobId, wav) => knownJob(() => exports.writeAudio(jobId, wav)));
  handle(IPC.export.finish, (_event, jobId) => knownJob(() => exports.finish(jobId)));
  // 取消一个已经结束或不存在的任务不算错
  handle(IPC.export.cancel, (_event, jobId) => exports.cancel(jobId));
  handle(IPC.export.probeEncoders, (_event, force) => exports.probeEncoders(force));
  handle(IPC.export.outputFolder, () => exports.outputFolder());
  handle(IPC.export.freeSpace, () => exports.freeSpace());
  const exportQueue = new ExportQueueStore(app.getPath('userData'));
  handle(IPC.export.queue, (_event, request) => exportQueue.run(request));
  handle(IPC.export.chooseFolder, () => exports.chooseFolder());
  handle(IPC.export.reveal, (_event, jobId) => knownJob(async () => exports.reveal(jobId)));
  handle(IPC.export.copyDiagnostics, (_event, text) => exports.copyDiagnostics(text));

  handle(IPC.cover.save, (_event, req) => covers.save(req));
  handle(IPC.cover.beginBatch, (_event, plan) => covers.beginBatch(plan));
  handle(IPC.cover.writeBatch, async (_event, id, req) => {
    try {
      return await covers.writeBatch(id, req);
    } catch (error) {
      if (error instanceof UnknownCoverError) throw new IpcRejected('unknown cover batch');
      throw error;
    }
  });
  handle(IPC.cover.finishBatch, (_event, id) => {
    if (!covers.finishBatch(id)) throw new IpcRejected('unknown cover batch');
  });
  handle(IPC.cover.reveal, (_event, id) => {
    try {
      covers.reveal(id);
    } catch (error) {
      if (error instanceof UnknownCoverError) throw new IpcRejected('unknown cover');
      throw error;
    }
  });
}
