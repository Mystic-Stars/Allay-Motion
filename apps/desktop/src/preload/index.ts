import type { AnimationFileChange, CodeWindowDown, CodeWindowUp } from '../shared/code-window';
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { IPC, type InvokeChannel } from '../shared/ipc-channels';
import { subscribeTo } from './subscribe';
import type { AllayApi } from './api';
import type { ResourceState } from '../shared/resources';
import type { UiSettings } from '../shared/settings';
import type { TemplateDevChange } from '../shared/templates';
import type { HostCommandRequest } from '../shared/host-commands';
import type { ServiceActivity } from '../shared/service-activity';
import type { ModelToolState } from '../shared/model-tool';
import type { UpdateState } from '../shared/updates';

// preload 只做转发，不做判断：所有参数原样交给主进程，由主进程的 zod schema 校验。
// 不暴露 ipcRenderer 本身，也不暴露任何通用的“发消息”函数。

function invoke(channel: InvokeChannel) {
  return (...args: unknown[]): Promise<unknown> => ipcRenderer.invoke(channel, ...args);
}

function subscribe<T>(channel: string) {
  return subscribeTo<T>(ipcRenderer, channel);
}

const api = {
  supporters: {
    get: invoke(IPC.supporters.get),
    deviceCode: invoke(IPC.supporters.deviceCode),
    activate: invoke(IPC.supporters.activate),
    removeLocal: invoke(IPC.supporters.removeLocal),
    recover: invoke(IPC.supporters.recover),
    copy: invoke(IPC.supporters.copy),
  },
  app: {
    info: invoke(IPC.app.info),
  },
  settings: {
    get: invoke(IPC.settings.get),
    set: invoke(IPC.settings.set),
    onChanged: subscribe<UiSettings>(IPC.settings.changed),
  },
  window: {
    setTitleBarColors: invoke(IPC.window.setTitleBarColors),
    reload: invoke(IPC.window.reload),
    setUnsaved: invoke(IPC.window.setUnsaved),
    closeAnswer: invoke(IPC.window.closeAnswer),
  },
  files: {
    pickImage: invoke(IPC.files.pickImage),
    read: invoke(IPC.files.read),
  },
  export: {
    start: invoke(IPC.export.start),
    writeFrame: invoke(IPC.export.writeFrame),
    replayFrame: invoke(IPC.export.replayFrame),
    updateResume: invoke(IPC.export.updateResume),
    listResumes: invoke(IPC.export.listResumes),
    discardResume: invoke(IPC.export.discardResume),
    writeAudio: invoke(IPC.export.writeAudio),
    finish: invoke(IPC.export.finish),
    cancel: invoke(IPC.export.cancel),
    ffmpegInfo: invoke(IPC.export.ffmpegInfo),
    probeEncoders: invoke(IPC.export.probeEncoders),
    outputFolder: invoke(IPC.export.outputFolder),
    freeSpace: invoke(IPC.export.freeSpace),
    queue: invoke(IPC.export.queue),
    chooseFolder: invoke(IPC.export.chooseFolder),
    reveal: invoke(IPC.export.reveal),
    copyDiagnostics: invoke(IPC.export.copyDiagnostics),
  },
  cover: {
    save: invoke(IPC.cover.save),
    beginBatch: invoke(IPC.cover.beginBatch),
    writeBatch: invoke(IPC.cover.writeBatch),
    finishBatch: invoke(IPC.cover.finishBatch),
    reveal: invoke(IPC.cover.reveal),
  },
  editorDrafts: {
    list: invoke(IPC.editorDrafts.list),
    write: invoke(IPC.editorDrafts.write),
    clear: invoke(IPC.editorDrafts.clear),
    read: invoke(IPC.editorDrafts.read),
    resume: invoke(IPC.editorDrafts.resume),
    discard: invoke(IPC.editorDrafts.discard),
    recordModel: invoke(IPC.editorDrafts.recordModel),
  },
  resources: {
    layers: invoke(IPC.resources.layers),
    stamp: invoke(IPC.resources.stamp),
    read: invoke(IPC.resources.read),
    readTexture: invoke(IPC.resources.readTexture),
    soundVariants: invoke(IPC.resources.soundVariants),
    soundLibrary: invoke(IPC.resources.soundLibrary),
    soundFiles: invoke(IPC.resources.soundFiles),
    list: invoke(IPC.resources.list),
    fontProviders: invoke(IPC.resources.fontProviders),
    unihexTables: invoke(IPC.resources.unihexTables),
    detectMinecraft: invoke(IPC.resources.detectMinecraft),
    setVanilla: invoke(IPC.resources.setVanilla),
    chooseGameDir: invoke(IPC.resources.chooseGameDir),
    downloadVanilla: invoke(IPC.resources.downloadVanilla),
    cancelDownload: invoke(IPC.resources.cancelDownload),
    addPack: invoke(IPC.resources.addPack),
    removeLayer: invoke(IPC.resources.removeLayer),
    reorder: invoke(IPC.resources.reorder),
    setEnabled: invoke(IPC.resources.setEnabled),
    versions: invoke(IPC.resources.versions),
    fetchRemoteVersions: invoke(IPC.resources.fetchRemoteVersions),
    addVanillaSource: invoke(IPC.resources.addVanillaSource),
    downloadVanillaVersion: invoke(IPC.resources.downloadVanillaVersion),
    localPacks: invoke(IPC.resources.localPacks),
    addLocalPack: invoke(IPC.resources.addLocalPack),
    shaderPacks: invoke(IPC.resources.shaderPacks),
    readShaderPack: invoke(IPC.resources.readShaderPack),
    importSounds: invoke(IPC.resources.importSounds),
    removeImportedSound: invoke(IPC.resources.removeImportedSound),
    readMany: invoke(IPC.resources.readMany),
    hasTextures: invoke(IPC.resources.hasTextures),
    blockNames: invoke(IPC.resources.blockNames),
    gameLang: invoke(IPC.resources.gameLang),
    catalog: invoke(IPC.resources.catalog),
    // 1.6 第 6 条：页面只能交来 File 对象，路径在这里用 webUtils 取。
    // 页面自己构造的 File 没有路径（返回空串），主进程会拒绝。
    addDroppedPack: (file: unknown): Promise<unknown> => {
      if (!(file instanceof File)) return Promise.reject(new TypeError('expected a File'));
      return ipcRenderer.invoke(IPC.resources.addDroppedPack, webUtils.getPathForFile(file));
    },
    onChanged: subscribe<ResourceState>(IPC.resources.changed),
  },
  templates: {
    list: invoke(IPC.templates.list),
    read: invoke(IPC.templates.read),
    readAsset: invoke(IPC.templates.readAsset),
    install: invoke(IPC.templates.install),
    // 1.6 第 6 条：同 addDroppedPack，只接受 File，路径由 webUtils 取
    installRequested: invoke(IPC.templates.installRequested),
    installDropped: (file: unknown): Promise<unknown> => {
      if (!(file instanceof File)) return Promise.reject(new TypeError('expected a File'));
      return ipcRenderer.invoke(IPC.templates.installDropped, webUtils.getPathForFile(file));
    },
    commitInstall: invoke(IPC.templates.commitInstall),
    cancelInstall: invoke(IPC.templates.cancelInstall),
    remove: invoke(IPC.templates.remove),
    exportPackage: invoke(IPC.templates.exportPackage),
    saveDerived: invoke(IPC.templates.saveDerived),
    copyBuiltin: invoke(IPC.templates.copyBuiltin),
    writeDevFiles: invoke(IPC.templates.writeDevFiles),
    openFolder: invoke(IPC.templates.openFolder),
    readSource: invoke(IPC.templates.readSource),
    writeSource: invoke(IPC.templates.writeSource),
    createFromAnimation: invoke(IPC.templates.createFromAnimation),
    readAnimation: invoke(IPC.templates.readAnimation),
    updateFromAnimation: invoke(IPC.templates.updateFromAnimation),
    onChanged: subscribe<TemplateDevChange>(IPC.templates.changed),
  },
  channelStyles: {
    list: invoke(IPC.channelStyles.list),
    read: invoke(IPC.channelStyles.read),
    save: invoke(IPC.channelStyles.save),
    remove: invoke(IPC.channelStyles.remove),
    skinTexture: invoke(IPC.channelStyles.skinTexture),
    pickImages: invoke(IPC.channelStyles.pickImages),
  },
  presets: {
    list: invoke(IPC.presets.list),
    save: invoke(IPC.presets.save),
    remove: invoke(IPC.presets.remove),
    importFile: invoke(IPC.presets.importFile),
    exportFile: invoke(IPC.presets.exportFile),
  },
  motions: {
    list: invoke(IPC.motions.list),
    save: invoke(IPC.motions.save),
    update: invoke(IPC.motions.update),
    remove: invoke(IPC.motions.remove),
    importFile: invoke(IPC.motions.importFile),
    exportFile: invoke(IPC.motions.exportFile),
    importPack: invoke(IPC.motions.importPack),
    exportPack: invoke(IPC.motions.exportPack),
  },
  project: {
    archive: invoke(IPC.project.archive),
    open: invoke(IPC.project.open),
    openRequested: invoke(IPC.project.openRequested),
    openRecent: invoke(IPC.project.openRecent),
    save: invoke(IPC.project.save),
    saveAs: invoke(IPC.project.saveAs),
    recents: invoke(IPC.project.recents),
    inspectImages: invoke(IPC.project.inspectImages),
    relinkFolder: invoke(IPC.project.relinkFolder),
    versions: invoke(IPC.project.versions),
    openVersion: invoke(IPC.project.openVersion),
    writeRecovery: invoke(IPC.project.writeRecovery),
    recoveryInfo: invoke(IPC.project.recoveryInfo),
    recoveryList: invoke(IPC.project.recoveryList),
    restoreRecovery: invoke(IPC.project.restoreRecovery),
    discardRecovery: invoke(IPC.project.discardRecovery),
  },
  host: {
    onCommand: subscribe<HostCommandRequest>(IPC.host.command),
    commandResult: invoke(IPC.host.commandResult),
    services: invoke(IPC.host.services),
    serviceAction: invoke(IPC.host.serviceAction),
    onServicesChanged: subscribe<void>(IPC.host.servicesChanged),
    onServiceActivity: subscribe<ServiceActivity>(IPC.host.serviceActivity),
    ready: invoke(IPC.host.ready),
  },
  folders: {
    get: invoke(IPC.folders.get),
    choose: invoke(IPC.folders.choose),
    reset: invoke(IPC.folders.reset),
  },
  gl: {
    connect: invoke(IPC.gl.connect),
  },
  updates: {
    state: invoke(IPC.updates.state),
    check: invoke(IPC.updates.check),
    download: invoke(IPC.updates.download),
    cancel: invoke(IPC.updates.cancel),
    install: invoke(IPC.updates.install),
    onChanged: subscribe<UpdateState>(IPC.updates.changed),
  },
  recipes: { list: invoke(IPC.recipes.list) },
  worlds: {
    open: invoke(IPC.worlds.open),
    tile: invoke(IPC.worlds.tile),
    inspect: invoke(IPC.worlds.inspect),
    import: invoke(IPC.worlds.import),
    close: invoke(IPC.worlds.close),
  },
  structures: {
    vanillaPools: invoke(IPC.structures.vanillaPools),
    assemble: invoke(IPC.structures.assemble),
    list: invoke(IPC.structures.list),
    info: invoke(IPC.structures.info),
    read: invoke(IPC.structures.read),
    import: invoke(IPC.structures.import),
    // 1.6 第 6 条：同 addDroppedPack，只接受 File，路径由 webUtils 取
    importDropped: (file: unknown): Promise<unknown> => {
      if (!(file instanceof File)) return Promise.reject(new TypeError('expected a File'));
      return ipcRenderer.invoke(IPC.structures.importDropped, webUtils.getPathForFile(file));
    },
    remove: invoke(IPC.structures.remove),
    save: invoke(IPC.structures.save),
    rename: invoke(IPC.structures.rename),
    keep: invoke(IPC.structures.keep),
    removeDrafts: invoke(IPC.structures.removeDrafts),
    export: invoke(IPC.structures.export),
    onChanged: subscribe<string[]>(IPC.structures.changed),
  },
  fonts: {
    list: invoke(IPC.fonts.list),
    import: invoke(IPC.fonts.import),
    remove: invoke(IPC.fonts.remove),
    read: invoke(IPC.fonts.read),
    embeddedUnifont: invoke(IPC.fonts.embeddedUnifont),
  },
  videos: {
    import: invoke(IPC.videos.import),
    list: invoke(IPC.videos.list),
    frame: invoke(IPC.videos.frame),
    rename: invoke(IPC.videos.rename),
    remove: invoke(IPC.videos.remove),
    onChanged: subscribe<[string]>(IPC.videos.changed),
  },
  textures: {
    save: invoke(IPC.textures.save),
    read: invoke(IPC.textures.read),
  },
  skins: {
    import: invoke(IPC.skins.import),
    save: invoke(IPC.skins.save),
    list: invoke(IPC.skins.list),
    read: invoke(IPC.skins.read),
    readDefault: invoke(IPC.skins.readDefault),
    remove: invoke(IPC.skins.remove),
    removeOnQuit: invoke(IPC.skins.removeOnQuit),
    rename: invoke(IPC.skins.rename),
    onChanged: subscribe<[string]>(IPC.skins.changed),
  },
  models: {
    import: invoke(IPC.models.import),
    previewReplacement: invoke(IPC.models.previewReplacement),
    replace: invoke(IPC.models.replace),
    save: invoke(IPC.models.save),
    list: invoke(IPC.models.list),
    read: invoke(IPC.models.read),
    remove: invoke(IPC.models.remove),
    removeOnQuit: invoke(IPC.models.removeOnQuit),
    rename: invoke(IPC.models.rename),
    onChanged: subscribe<[string]>(IPC.models.changed),
  },
  modelTool: {
    state: invoke(IPC.modelTool.state),
    act: invoke(IPC.modelTool.act),
    open: invoke(IPC.modelTool.open),
    onChanged: subscribe<ModelToolState>(IPC.modelTool.changed),
    place: invoke(IPC.modelTool.place),
    dirty: invoke(IPC.modelTool.dirty),
    finish: invoke(IPC.modelTool.finish),
    close: invoke(IPC.modelTool.close),
    onCrashed: subscribe<string>(IPC.modelTool.crashed),
  },
  codeWindow: {
    open: invoke(IPC.codeWindow.open),
    close: invoke(IPC.codeWindow.close),
    publish: invoke(IPC.codeWindow.publish),
    send: invoke(IPC.codeWindow.send),
    onDown: subscribe<CodeWindowDown>(IPC.codeWindow.down),
    onUp: subscribe<CodeWindowUp>(IPC.codeWindow.up),
  },
  editors: {
    get: invoke(IPC.editors.get),
    setKind: invoke(IPC.editors.setKind),
    chooseProgram: invoke(IPC.editors.chooseProgram),
  },
  animations: {
    openExternal: invoke(IPC.animations.openExternal),
    syncFile: invoke(IPC.animations.syncFile),
    scriptTrusted: invoke(IPC.animations.scriptTrusted),
    trustScript: invoke(IPC.animations.trustScript),
    onFileChanged: subscribe<AnimationFileChange>(IPC.animations.fileChanged),
  },
  cache: {
    getThumb: invoke(IPC.cache.getThumb),
    putThumb: invoke(IPC.cache.putThumb),
    clear: invoke(IPC.cache.clear),
    usage: invoke(IPC.cache.usage),
  },
} as unknown as AllayApi;

contextBridge.exposeInMainWorld('allay', api);

// 端口过不了 contextBridge，只能用 postMessage 交给同源的页面
const page = globalThis as unknown as { postMessage(message: unknown, origin: '/', ports: readonly unknown[]): void };
ipcRenderer.on(IPC.gl.port, (event, id: unknown) => {
  page.postMessage({ type: 'allay:gl-port', id }, '/', event.ports);
});
