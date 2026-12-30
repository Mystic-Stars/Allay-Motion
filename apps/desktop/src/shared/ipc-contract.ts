import { z } from 'zod';
import { QueueOperationSchema } from './export-queue';
import { ActivationTextSchema } from './supporters';
import { ChannelStyleId, SaveChannelStyleSchema } from './channel-styles';
import { shaderDimensionSchema, shaderOptionsSchema, shaderPackIdSchema, SkinIdSchema, SkinModelSchema, VideoIdSchema } from '@allay/template-sdk';
import { VideoEdgeSchema, VideoNameSchema } from './videos';
import { TextureBytesSchema, TextureIdSchema } from './textures';
import { MotionIdSchema, MotionIdsSchema, MotionPatchSchema, SaveMotionSchema } from './motions';
import { MotionPackSchema } from './motion-pack';
import { MAX_SKINS, SkinBytesSchema, SkinNameSchema } from './skins';
import { ModelToolActionSchema, ModelToolBoundsSchema, ModelToolOpenSchema } from './model-tool';
import { MAX_MODELS, ModelBytesSchema, ModelIdSchema, ModelNameSchema, ModelReplacementDecisionSchema, ModelReplacementRequestSchema } from './models';
import { AudioWavSchema, DiagnosticsTextSchema, ExportJobIdSchema, ExportStartSchema, FramePixelsSchema, MAX_EXPORT_FRAMES } from './export';
import { ResumeIdSchema, ResumeUpdateSchema } from './export-resume';
import { IPC, type InvokeChannel } from './ipc-channels';
import {
  AddPackKindSchema,
  DroppedPathSchema,
  ImportedSoundIdSchema,
  LocalPackPathSchema,
  VanillaSourceArgSchema,
  VersionIdArgSchema,
  LayerIdSchema,
  ResourceIdSchema,
  MAX_HAS_TEXTURES,
  ResourcePathSchema,
  ResourcePrefixSchema,
  ResourceStampSchema,
  SoundEventIdSchema,
  SoundFileNamesSchema,
  UnihexOverridesSchema,
  UserFontIdSchema,
  ThumbKeySchema,
  ThumbPngSchema,
  VanillaPatchSchema,
} from './resources';
import { HostCommandResultSchema } from './host-commands';
import { ServiceAction, ServiceId } from './local-services';
import { CoverBatchSchema, CoverSaveIdSchema, CoverSaveSchema } from './cover';
import { DraftIdSchema, DraftSlotSchema, EditorDraftSchema } from './editor-drafts';
import { AssembleRequestSchema, ModelJsonPathsSchema, SaveStructureRequestSchema, StructureNameSchema, StructureExportFormatSchema, StructureIdSchema, UserStructureIdSchema } from './structures';
import { WorldBoxRequestSchema, WorldIdSchema, WorldImportRequestSchema, WorldKindSchema, WorldTileRequestSchema } from './worlds';
import { CodeEditorKindSchema, CodeWindowDownSchema, CodeWindowUpSchema, OpenExternalSchema, SyncFileSchema } from './code-window';
import { ProjectDataSchema, ProjectHandleSchema, RecoveryIdSchema } from './project';
import { ArchiveRequestSchema } from './project-archive';
import { MediaImagesSchema, MediaFolderTargetsSchema } from './project-media';
import { UiSettingsPatchSchema } from './settings';
import { FolderKindSchema } from './folders';
import { MAX_SCRIPT_CHARS } from './animation/script';
import {
  AssetPathSchema,
  CopyBuiltinSchema,
  CreateFromAnimationSchema,
  UpdateFromAnimationSchema,
  WriteSourceSchema,
  InstallReportSchema,
  PresetIdSchema,
  SaveDerivedSchema,
  SavePresetSchema,
  StagingIdSchema,
  TemplateIdArgSchema,
  TemplateVersionArgSchema,
} from './templates';

// 每个 invoke 通道的入参 schema（整个参数列表是一个 tuple，多一个参数也拒绝）。
// 主进程的处理函数只接收经过这里校验的参数。

const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const TitleBarColorsSchema = z.strictObject({
  color: HexColor,
  symbolColor: HexColor,
});
export type TitleBarColors = z.infer<typeof TitleBarColorsSchema>;

const ScriptCodeSchema = z.string().max(MAX_SCRIPT_CHARS);

/** 文件引用：主进程发给渲染进程的不透明 ID，不是路径 */
export const FileRefSchema = z.uuid();

/** 文件关联的一次性令牌（M8）：主进程签发，换回的是主进程自己记着的路径 */
export const OpenRequestTokenSchema = z.uuid();

/** asset: 引用从哪个模板读：已安装的（id + 版本），或正在试运行的暂存包 */
export const AssetSourceSchema = z.union([
  z.strictObject({ id: TemplateIdArgSchema, version: TemplateVersionArgSchema }),
  z.strictObject({ stagingId: StagingIdSchema }),
]);

export const IPC_ARGS = {
  [IPC.app.info]: z.tuple([]),
  [IPC.supporters.get]: z.tuple([]),
  [IPC.supporters.deviceCode]: z.tuple([]),
  [IPC.supporters.activate]: z.tuple([ActivationTextSchema]),
  [IPC.supporters.removeLocal]: z.tuple([z.uuidv4()]),
  [IPC.supporters.recover]: z.tuple([z.literal('archive-damaged')]),
  [IPC.supporters.copy]: z.tuple([z.enum(['device', 'url', 'profile', 'creator'])]),
  [IPC.settings.get]: z.tuple([]),
  [IPC.settings.set]: z.tuple([UiSettingsPatchSchema]),
  [IPC.window.setTitleBarColors]: z.tuple([TitleBarColorsSchema]),
  [IPC.window.reload]: z.tuple([]),
  [IPC.window.setUnsaved]: z.tuple([z.boolean()]),
  [IPC.window.closeAnswer]: z.tuple([z.enum(['close', 'stay'])]),
  [IPC.files.pickImage]: z.tuple([]),
  [IPC.files.read]: z.tuple([FileRefSchema]),
  [IPC.export.start]: z.tuple([ExportStartSchema]),
  [IPC.export.writeFrame]: z.tuple([ExportJobIdSchema, FramePixelsSchema]),
  [IPC.export.replayFrame]: z.tuple([ExportJobIdSchema, z.int().min(0).lt(MAX_EXPORT_FRAMES)]),
  [IPC.export.updateResume]: z.tuple([ExportJobIdSchema, ResumeUpdateSchema]),
  [IPC.export.listResumes]: z.tuple([]),
  [IPC.export.discardResume]: z.tuple([ResumeIdSchema]),
  [IPC.export.writeAudio]: z.tuple([ExportJobIdSchema, AudioWavSchema]),
  [IPC.export.finish]: z.tuple([ExportJobIdSchema]),
  [IPC.export.cancel]: z.tuple([ExportJobIdSchema]),
  [IPC.export.ffmpegInfo]: z.tuple([]),
  /** force：忽略缓存重新试编码 */
  [IPC.export.probeEncoders]: z.tuple([z.boolean()]),
  [IPC.export.outputFolder]: z.tuple([]),
  [IPC.export.freeSpace]: z.tuple([]),
  [IPC.export.queue]: z.tuple([QueueOperationSchema]),
  [IPC.export.chooseFolder]: z.tuple([]),
  [IPC.export.reveal]: z.tuple([ExportJobIdSchema]),
  [IPC.export.copyDiagnostics]: z.tuple([DiagnosticsTextSchema]),
  [IPC.cover.save]: z.tuple([CoverSaveSchema]),
  [IPC.cover.beginBatch]: z.tuple([CoverBatchSchema]),
  [IPC.cover.writeBatch]: z.tuple([CoverSaveIdSchema, CoverSaveSchema]),
  [IPC.cover.finishBatch]: z.tuple([CoverSaveIdSchema]),
  [IPC.cover.reveal]: z.tuple([CoverSaveIdSchema]),
  [IPC.editorDrafts.list]: z.tuple([]),
  [IPC.editorDrafts.write]: z.tuple([EditorDraftSchema]),
  [IPC.editorDrafts.clear]: z.tuple([DraftSlotSchema]),
  [IPC.editorDrafts.read]: z.tuple([DraftIdSchema]),
  [IPC.editorDrafts.resume]: z.tuple([DraftIdSchema]),
  [IPC.editorDrafts.discard]: z.tuple([DraftIdSchema]),
  [IPC.editorDrafts.recordModel]: z.tuple([]),
  [IPC.resources.layers]: z.tuple([]),
  [IPC.resources.stamp]: z.tuple([]),
  [IPC.resources.read]: z.tuple([ResourcePathSchema]),
  [IPC.resources.readTexture]: z.tuple([ResourceIdSchema]),
  [IPC.resources.list]: z.tuple([ResourcePrefixSchema]),
  [IPC.resources.soundVariants]: z.tuple([SoundEventIdSchema]),
  [IPC.resources.soundLibrary]: z.tuple([]),
  [IPC.resources.soundFiles]: z.tuple([SoundFileNamesSchema, z.boolean()]),
  [IPC.resources.fontProviders]: z.tuple([ResourceIdSchema]),
  [IPC.resources.unihexTables]: z.tuple([ResourcePathSchema, UnihexOverridesSchema]),
  [IPC.resources.detectMinecraft]: z.tuple([]),
  [IPC.resources.setVanilla]: z.tuple([VanillaPatchSchema]),
  [IPC.resources.chooseGameDir]: z.tuple([]),
  [IPC.resources.downloadVanilla]: z.tuple([]),
  [IPC.resources.cancelDownload]: z.tuple([]),
  [IPC.resources.addPack]: z.tuple([AddPackKindSchema]),
  [IPC.resources.addDroppedPack]: z.tuple([DroppedPathSchema]),
  [IPC.resources.removeLayer]: z.tuple([LayerIdSchema]),
  [IPC.resources.reorder]: z.tuple([z.array(LayerIdSchema).max(256)]),
  [IPC.resources.setEnabled]: z.tuple([LayerIdSchema, z.boolean()]),
  [IPC.resources.versions]: z.tuple([]),
  [IPC.resources.fetchRemoteVersions]: z.tuple([]),
  [IPC.resources.addVanillaSource]: z.tuple([VanillaSourceArgSchema]),
  [IPC.resources.downloadVanillaVersion]: z.tuple([VersionIdArgSchema]),
  [IPC.resources.localPacks]: z.tuple([]),
  [IPC.resources.addLocalPack]: z.tuple([LocalPackPathSchema]),
  [IPC.resources.shaderPacks]: z.tuple([]),
  [IPC.resources.readShaderPack]: z.tuple([shaderPackIdSchema]),
  [IPC.resources.importSounds]: z.tuple([]),
  [IPC.resources.removeImportedSound]: z.tuple([ImportedSoundIdSchema]),
  [IPC.resources.readMany]: z.tuple([ModelJsonPathsSchema]),
  [IPC.resources.hasTextures]: z.tuple([z.array(ResourceIdSchema).max(MAX_HAS_TEXTURES)]),
  [IPC.resources.blockNames]: z.tuple([]),
  [IPC.resources.gameLang]: z.tuple([]),
  [IPC.resources.catalog]: z.tuple([]),
  [IPC.templates.list]: z.tuple([]),
  [IPC.templates.read]: z.tuple([TemplateIdArgSchema, TemplateVersionArgSchema]),
  [IPC.templates.readAsset]: z.tuple([AssetSourceSchema, AssetPathSchema]),
  [IPC.templates.install]: z.tuple([]),
  [IPC.templates.installDropped]: z.tuple([DroppedPathSchema]),
  [IPC.templates.installRequested]: z.tuple([OpenRequestTokenSchema]),
  [IPC.templates.commitInstall]: z.tuple([StagingIdSchema, InstallReportSchema]),
  [IPC.templates.cancelInstall]: z.tuple([StagingIdSchema]),
  [IPC.templates.remove]: z.tuple([TemplateIdArgSchema, TemplateVersionArgSchema]),
  [IPC.templates.exportPackage]: z.tuple([TemplateIdArgSchema, TemplateVersionArgSchema]),
  [IPC.templates.saveDerived]: z.tuple([SaveDerivedSchema]),
  [IPC.templates.copyBuiltin]: z.tuple([CopyBuiltinSchema]),
  [IPC.templates.writeDevFiles]: z.tuple([TemplateIdArgSchema, TemplateVersionArgSchema]),
  [IPC.templates.openFolder]: z.tuple([TemplateIdArgSchema, TemplateVersionArgSchema]),
  [IPC.templates.readSource]: z.tuple([TemplateIdArgSchema, TemplateVersionArgSchema]),
  [IPC.templates.writeSource]: z.tuple([WriteSourceSchema]),
  [IPC.templates.createFromAnimation]: z.tuple([CreateFromAnimationSchema]),
  [IPC.templates.readAnimation]: z.tuple([TemplateIdArgSchema, TemplateVersionArgSchema]),
  [IPC.templates.updateFromAnimation]: z.tuple([UpdateFromAnimationSchema]),
  [IPC.codeWindow.open]: z.tuple([]),
  [IPC.codeWindow.close]: z.tuple([]),
  [IPC.codeWindow.publish]: z.tuple([CodeWindowDownSchema]),
  [IPC.codeWindow.send]: z.tuple([CodeWindowUpSchema]),
  [IPC.editors.get]: z.tuple([]),
  [IPC.editors.setKind]: z.tuple([CodeEditorKindSchema]),
  [IPC.editors.chooseProgram]: z.tuple([]),
  [IPC.animations.openExternal]: z.tuple([OpenExternalSchema]),
  [IPC.animations.syncFile]: z.tuple([SyncFileSchema]),
  [IPC.animations.scriptTrusted]: z.tuple([ScriptCodeSchema]),
  /** 第二项：现在就记进文件 */
  [IPC.animations.trustScript]: z.tuple([ScriptCodeSchema, z.boolean()]),
  [IPC.channelStyles.list]: z.tuple([]),
  [IPC.channelStyles.read]: z.tuple([ChannelStyleId]),
  [IPC.channelStyles.save]: z.tuple([SaveChannelStyleSchema]),
  [IPC.channelStyles.remove]: z.tuple([ChannelStyleId]),
  [IPC.channelStyles.skinTexture]: z.tuple([SkinIdSchema]),
  [IPC.channelStyles.pickImages]: z.tuple([]),
  [IPC.presets.list]: z.tuple([]),
  [IPC.presets.save]: z.tuple([SavePresetSchema]),
  [IPC.presets.remove]: z.tuple([PresetIdSchema]),
  [IPC.presets.importFile]: z.tuple([]),
  [IPC.presets.exportFile]: z.tuple([PresetIdSchema]),
  [IPC.motions.list]: z.tuple([]),
  [IPC.motions.save]: z.tuple([SaveMotionSchema]),
  [IPC.motions.update]: z.tuple([MotionIdSchema, MotionPatchSchema]),
  [IPC.motions.remove]: z.tuple([MotionIdSchema]),
  [IPC.motions.importFile]: z.tuple([]),
  [IPC.motions.exportFile]: z.tuple([MotionIdsSchema]),
  [IPC.motions.importPack]: z.tuple([]),
  [IPC.motions.exportPack]: z.tuple([MotionPackSchema]),
  [IPC.project.archive]: z.tuple([ArchiveRequestSchema]),
  [IPC.project.open]: z.tuple([]),
  [IPC.project.openRequested]: z.tuple([OpenRequestTokenSchema]),
  [IPC.project.openRecent]: z.tuple([z.uuid()]),
  [IPC.project.save]: z.tuple([ProjectHandleSchema.nullable(), ProjectDataSchema, z.uuid().optional()]),
  [IPC.project.saveAs]: z.tuple([ProjectDataSchema, z.uuid().optional()]),
  [IPC.project.recents]: z.tuple([]),
  [IPC.project.inspectImages]: z.tuple([MediaImagesSchema]),
  [IPC.project.relinkFolder]: z.tuple([MediaFolderTargetsSchema]),
  [IPC.project.versions]: z.tuple([ProjectHandleSchema]),
  [IPC.project.openVersion]: z.tuple([ProjectHandleSchema, z.uuid()]),
  [IPC.project.writeRecovery]: z.tuple([ProjectHandleSchema.nullable(), ProjectDataSchema.nullable()]),
  [IPC.project.recoveryInfo]: z.tuple([]),
  [IPC.project.recoveryList]: z.tuple([]),
  [IPC.project.restoreRecovery]: z.tuple([RecoveryIdSchema]),
  [IPC.project.discardRecovery]: z.tuple([RecoveryIdSchema]),
  [IPC.host.commandResult]: z.tuple([HostCommandResultSchema]),
  [IPC.host.services]: z.tuple([]),
  [IPC.host.serviceAction]: z.tuple([ServiceId, ServiceAction]),
  [IPC.host.ready]: z.tuple([]),
  [IPC.folders.get]: z.tuple([]),
  [IPC.folders.choose]: z.tuple([FolderKindSchema]),
  [IPC.folders.reset]: z.tuple([FolderKindSchema]),
  [IPC.gl.connect]: z.tuple([z.int().min(1), shaderPackIdSchema, shaderOptionsSchema, shaderDimensionSchema.optional()]),
  [IPC.updates.state]: z.tuple([]),
  [IPC.updates.check]: z.tuple([]),
  [IPC.updates.download]: z.tuple([]),
  [IPC.updates.cancel]: z.tuple([]),
  [IPC.updates.install]: z.tuple([]),
  [IPC.recipes.list]: z.tuple([]),
  [IPC.worlds.open]: z.tuple([WorldKindSchema]),
  [IPC.worlds.tile]: z.tuple([WorldTileRequestSchema]),
  [IPC.worlds.inspect]: z.tuple([WorldBoxRequestSchema]),
  [IPC.worlds.import]: WorldImportRequestSchema,
  [IPC.worlds.close]: z.tuple([WorldIdSchema]),
  [IPC.structures.vanillaPools]: z.tuple([]),
  [IPC.structures.assemble]: z.tuple([AssembleRequestSchema]),
  [IPC.structures.list]: z.tuple([]),
  [IPC.structures.info]: z.tuple([StructureIdSchema]),
  [IPC.structures.read]: z.tuple([StructureIdSchema]),
  [IPC.structures.import]: z.tuple([]),
  [IPC.structures.importDropped]: z.tuple([DroppedPathSchema]),
  [IPC.structures.remove]: z.tuple([UserStructureIdSchema]),
  [IPC.structures.keep]: z.tuple([z.array(UserStructureIdSchema).min(1).max(10_000)]),
  [IPC.structures.removeDrafts]: z.tuple([z.array(UserStructureIdSchema).min(1).max(10_000)]),
  [IPC.structures.rename]: z.tuple([UserStructureIdSchema, StructureNameSchema]),
  [IPC.structures.export]: z.tuple([UserStructureIdSchema, StructureExportFormatSchema]),
  [IPC.structures.save]: z.tuple([SaveStructureRequestSchema]),
  [IPC.fonts.list]: z.tuple([]),
  [IPC.videos.import]: z.tuple([]),
  [IPC.videos.list]: z.tuple([]),
  [IPC.videos.frame]: z.tuple([VideoIdSchema, z.int().nonnegative(), VideoEdgeSchema]),
  [IPC.videos.remove]: z.tuple([VideoIdSchema]),
  [IPC.videos.rename]: z.tuple([VideoIdSchema, VideoNameSchema]),
  [IPC.textures.save]: z.tuple([TextureBytesSchema]),
  [IPC.textures.read]: z.tuple([TextureIdSchema]),
  [IPC.skins.import]: z.tuple([]),
  [IPC.skins.save]: z.tuple([SkinNameSchema, SkinBytesSchema]),
  [IPC.skins.list]: z.tuple([]),
  [IPC.skins.read]: z.tuple([SkinIdSchema]),
  [IPC.skins.readDefault]: z.tuple([SkinModelSchema]),
  [IPC.skins.remove]: z.tuple([SkinIdSchema]),
  [IPC.skins.removeOnQuit]: z.tuple([z.array(SkinIdSchema).max(MAX_SKINS)]),
  [IPC.skins.rename]: z.tuple([SkinIdSchema, SkinNameSchema]),
  [IPC.models.import]: z.tuple([]),
  [IPC.models.previewReplacement]: z.tuple([ModelReplacementRequestSchema]),
  [IPC.models.replace]: z.tuple([ModelReplacementDecisionSchema]),
  [IPC.models.save]: z.tuple([ModelNameSchema, ModelBytesSchema]),
  [IPC.models.list]: z.tuple([]),
  [IPC.models.read]: z.tuple([ModelIdSchema]),
  [IPC.models.remove]: z.tuple([ModelIdSchema]),
  [IPC.models.removeOnQuit]: z.tuple([z.array(ModelIdSchema).max(MAX_MODELS)]),
  [IPC.models.rename]: z.tuple([ModelIdSchema, ModelNameSchema]),
  [IPC.modelTool.state]: z.tuple([]),
  [IPC.modelTool.act]: z.tuple([ModelToolActionSchema]),
  [IPC.modelTool.open]: z.tuple([ModelToolOpenSchema]),
  [IPC.modelTool.place]: z.tuple([ModelToolBoundsSchema.nullable()]),
  [IPC.modelTool.dirty]: z.tuple([]),
  [IPC.modelTool.finish]: z.tuple([]),
  [IPC.modelTool.close]: z.tuple([]),
  [IPC.fonts.import]: z.tuple([]),
  [IPC.fonts.remove]: z.tuple([UserFontIdSchema]),
  [IPC.fonts.read]: z.tuple([UserFontIdSchema]),
  [IPC.fonts.embeddedUnifont]: z.tuple([]),
  [IPC.cache.getThumb]: z.tuple([ResourceStampSchema, ThumbKeySchema]),
  [IPC.cache.putThumb]: z.tuple([ResourceStampSchema, ThumbKeySchema, ThumbPngSchema]),
  [IPC.cache.clear]: z.tuple([]),
  [IPC.cache.usage]: z.tuple([]),
} as const satisfies Record<InvokeChannel, z.ZodTuple>;

export type IpcArgs<C extends InvokeChannel> = z.infer<(typeof IPC_ARGS)[C]>;
export type SupporterCopyTarget = IpcArgs<typeof IPC.supporters.copy>[0];

export interface AppInfo {
  version: string;
  platform: string;
  userDataDir: string;
  /** 只在未打包且设置了 ALLAY_E2E_HOOKS 时为真：渲染进程据此装上测试钩子（docs/decisions.md M1） */
  testHooks: boolean;
  /** 这次启动没有要打开的文件，可以先显示“新建”页（docs/06-ui-design.md 6.17） */
  startPage: boolean;
  /** 系统首选语言（BCP 47），用于“跟随系统” */
  systemLocale: string;
}

export interface PickedFile {
  ref: string;
  name: string;
}
