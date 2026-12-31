// 交给编辑器控件（@allay/ui/editor）的服务：翻译、方块与物品目录、缩略图、贴图预览、图片选择、最近使用、连续操作的起止。
import { BLOCKS, ITEMS, SOUND_EVENTS, StackCatalogSchema, type StackCatalog } from '@allay/assets';
import { AllayLoader } from '@allay/mascot';
import { COVER_FONT_FAMILIES, EMBEDDED_DEFAULT_FONT_ID, EMBEDDED_SANS_FONT_ID, EMBEDDED_UNIFORM_FONT_ID, VANILLA_SKINS } from '@allay/template-sdk';
import { EditorProvider, type CatalogEntry, type CatalogGroup, type EditorServices, type FontFamilyOption, type SkinServices, type StructureServices } from '@allay/ui/editor';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { UserFontInfo } from '../../../shared/resources';
import { COVER_SKINS, coverSkin } from '../../../shared/animation/cover-poses';
import type { ImportStructureResult, StructureList } from '../../../shared/structures';
import { importSkin, refreshSkins, removeSkin, renameSkin, skinFace, useSkinLibrary } from '../skins/skinLibrary';
import { reportStructure } from '../../engine-host/structure-client';
import { structureLibrary } from '../structure-editor/library';
import { lastEditorView } from '../structure-editor/shared-state';
import { openStructureEditor } from '../structure-editor/store';
import { openWorldImport } from '../world-import/store';
import { notify } from '../../stores/noticeStore';
import { useTranslation } from 'react-i18next';
import { beginGesture, endGesture, useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { useUiStore } from '../../stores/uiStore';
import { previewAudio, useLongAudition } from '../../audio/app-audio';
import { importSounds, prepareSound, removeImportedSound, useSoundLibraryStore } from '../../audio/sound-library';
import { thumbnails } from '../thumbnails/thumbnails';
import { useGameLangTables } from '../structure-editor/item-names';
import { VideoField } from '../videos/VideoField';
import { BLOCK_GROUPS, buildBlockEntries, buildItemEntries, GAME_FONTS, ITEM_GROUPS, sourceGroups } from './picker-catalog';

/**
 * 选择器的完整清单（docs/03-assets.md 3.7.2）：资源栈一变就向主进程重新要（主进程按 stamp 缓存），
 * 名字跟着游戏语言表；条目和分组在 picker-catalog.ts
 */
function usePickerCatalog(stamp: string): { items: CatalogEntry[]; blocks: CatalogEntry[] } {
  const tables = useGameLangTables();
  const [stack, setStack] = useState<StackCatalog | null>(null);
  useEffect(() => {
    let alive = true;
    void window.allay.resources
      .catalog()
      .then((raw) => StackCatalogSchema.parse(raw))
      .catch(() => null)
      .then((next) => alive && setStack(next));
    return () => {
      alive = false;
    };
  }, [stamp]);
  return useMemo(() => ({ items: buildItemEntries(stack, tables), blocks: buildBlockEntries(stack, tables) }), [stack, tables]);
}

/** 目录里方块和物品用到的全部贴图 ID（TextureField 从资源栈按 ID 选） */
const TEXTURE_IDS = (() => {
  const set = new Set<string>();
  const add = (ref: string) => set.add(ref.includes(':') ? ref : `minecraft:${ref}`);
  for (const b of Object.values(BLOCKS)) for (const ref of Object.values(b.tex)) add(ref);
  for (const it of Object.values(ITEMS)) add(it.tex);
  return [...set].sort();
})();

// ---- 贴图预览（资源 ID、asset:、file:），按 stamp 缓存 ----

const previewCache = new Map<string, Promise<string | null>>();
let previewStamp = '';

async function loadTexturePreview(value: string, layer?: { id: string; version: string }): Promise<string | null> {
  let bytes: Uint8Array | null;
  if (value.startsWith('file:')) bytes = await window.allay.files.read(value.slice(5)).catch(() => null);
  else if (value.startsWith('asset:')) {
    const t = useProjectStore.getState().template;
    const src = layer ?? t?.assets;
    bytes = src ? await window.allay.templates.readAsset(src, value.slice(6)).catch(() => null) : null;
  } else bytes = (await window.allay.resources.readTexture(value).catch(() => null))?.png ?? null;
  if (!bytes) return null;
  return URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
}

export function texturePreview(value: string, layer?: { id: string; version: string }, revision = ''): Promise<string | null> {
  const stamp = useResourceStore.getState().state?.stamp ?? '';
  if (stamp !== previewStamp) {
    for (const p of previewCache.values()) void p.then((u) => u && URL.revokeObjectURL(u));
    previewCache.clear();
    previewStamp = stamp;
  }
  const scope = layer ? `${layer.id}@${layer.version}:${revision}` : useProjectStore.getState().template?.ref.id;
  const key = value.startsWith('asset:') ? `${scope}|${value}` : value;
  let p = previewCache.get(key);
  if (!p) {
    p = loadTexturePreview(value, layer);
    previewCache.set(key, p);
  }
  return p;
}

/** 用户导入的字体列表（主进程的 fonts.list），导入后刷新 */
function useUserFonts(): [UserFontInfo[], () => Promise<string | null>] {
  const { t } = useTranslation();
  const [fonts, setFonts] = useState<UserFontInfo[]>([]);
  const managing = useUiStore((s) => s.dialog === 'projectMedia');
  useEffect(() => {
    // 素材管理器可以一次重连多张字体，关掉后统一刷新。
    if (managing) return;
    let alive = true;
    void window.allay.fonts
      .list()
      .then((list) => alive && setFonts(list))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [managing]);
  const importFont = useCallback(async (): Promise<string | null> => {
    const r = await window.allay.fonts.import().catch(() => null);
    if (!r || 'canceled' in r) return null;
    if (!r.ok) {
      notify('error', t(`editor.font.importError.${r.error}`));
      return null;
    }
    setFonts(await window.allay.fonts.list().catch(() => []));
    return r.font.id;
  }, [t]);
  return [fonts, importFont];
}

/**
 * 结构选择器的服务（docs/structures.md 6.4）：列表来自主进程的 structures.list，资源栈变了（原版基底换了）、导入或删除之后重新取
 */
function useStructureServices(stamp: string): StructureServices {
  const { t } = useTranslation();
  const [list, setList] = useState<StructureList | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    const next = await window.allay.structures.list().catch(() => null);
    if (next) setList(next);
    setLoading(false);
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh, stamp]);
  // 结构库变了（编辑器存了结构；后端有变更事件以后还有别处的导入、删除、改名）：重新取列表
  useEffect(() => structureLibrary.onChanged(() => void refresh()), [refresh]);
  const settle = useCallback(
    async (r: ImportStructureResult | null): Promise<string | null> => {
      if (!r || 'canceled' in r) return null;
      if (!r.ok) {
        notify('error', t(`editor.structure.importError.${r.error === 'too-large' ? 'tooLarge' : r.error}`));
        return null;
      }
      notify('info', t('editor.structure.imported', { name: r.structure.name }));
      await refresh();
      return r.structure.id;
    },
    [t, refresh],
  );
  return useMemo<StructureServices>(
    () => ({
      vanilla: list?.vanilla ?? { available: false, gameVersion: null, ids: [] },
      user: list?.user ?? [],
      loading,
      info: async (id) => {
        const info = await window.allay.structures.info(id);
        return info ? { size: info.size, solid: info.solid, unknown: info.unknown ?? 0 } : null;
      },
      report: reportStructure,
      importStructure: async () => settle(await window.allay.structures.import().catch(() => null)),
      ...(window.allay.worlds ? { importFromWorld: openWorldImport } : {}),
      importDropped: async (file) => settle(await window.allay.structures.importDropped(file).catch(() => null)),
      remove: async (id) => {
        const user = await window.allay.structures.remove(id).catch(() => null);
        if (user) setList((prev) => (prev ? { ...prev, user } : prev));
        else notify('error', t('editor.structure.removeFailed'));
      },
      // 改名：宿主有这个接口时才提供（library.ts）；改完重新取列表
      ...(structureLibrary.supports().rename
        ? {
            rename: async (id: string, name: string) => {
              await structureLibrary.rename(id, name).catch(() => null);
              await refresh();
            },
          }
        : {}),
      openEditor: (id) => void openStructureEditor(id),
    }),
    [list, loading, settle, refresh, t],
  );
}

/** 皮肤参数的服务：皮肤库的列表（导入、删除、改名后跟着变）、导入、每个皮肤的脸 */
function useSkinServices(): SkinServices {
  const { t } = useTranslation();
  const list = useSkinLibrary((s) => s.list);
  const cover = useProjectStore((s) => !!s.template?.animation?.doc.cover);
  useEffect(() => {
    void refreshSkins();
  }, []);
  return useMemo<SkinServices>(
    () => ({
      library: list.map((s) => ({ id: s.id, name: s.name })),
      presets: [
        ...VANILLA_SKINS.map((id) => ({ texture: `minecraft:entity/player/wide/${id}`, name: `${id[0]!.toUpperCase()}${id.slice(1)}` })),
        ...(cover ? COVER_SKINS.map((id) => ({ ...coverSkin(id), name: t(`cover.skins.${id}`) })) : []),
      ],
      importSkin: async () => {
        const r = await importSkin();
        if (r && 'error' in r) notify('error', t(`editor.skin.importError.${r.error}`));
        return r && 'id' in r ? r.id : null;
      },
      renameSkin: async (id, name) => {
        if (!(await renameSkin(id, name))) notify('error', t('editor.skin.renameFailed'));
      },
      removeSkin: async (id) => {
        if (!(await removeSkin(id))) notify('error', t('editor.skin.removeFailed'));
      },
      face: skinFace,
    }),
    [list, t, cover],
  );
}

export function EditorServicesProvider({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation();
  const [userFonts, importFont] = useUserFonts();
  const fps = useProjectStore((s) => s.output.fps);
  const hasAssets = useResourceStore((s) => s.state?.hasAssets ?? false);
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const recent = useUiStore((s) => s.settings.editor.recent);
  const soundEvents = useSoundLibraryStore((s) => s.events);
  const soundsLoading = useSoundLibraryStore((s) => s.loading);
  const playing = useLongAudition((s) => s.id);
  const spatial = useUiStore((s) => s.settings.editor.spatialAudio);
  const structures = useStructureServices(stamp);
  const skins = useSkinServices();
  const catalog = usePickerCatalog(stamp);
  const layers = useResourceStore((s) => s.state?.layers);
  const value = useMemo<EditorServices>(() => {
    // 原版的组在前；资源包、默认包新增的按来源层各成一组，最上面的包在前、默认包垫底（docs/03-assets.md 3.7.2）
    const builtinLabel = t('editor.picker.groups.defaultPack');
    const blockGroups: CatalogGroup[] = [
      ...BLOCK_GROUPS.map((key) => ({ key, label: t(`editor.picker.groups.${key}`) })),
      ...sourceGroups(catalog.blocks, layers ?? [], builtinLabel),
    ];
    const itemGroups: CatalogGroup[] = [
      ...ITEM_GROUPS.map((key) => ({ key, label: t(`editor.picker.groups.${key}`) })),
      ...sourceGroups(catalog.items, layers ?? [], builtinLabel),
    ];
    return {
      t: (key, vars) => t(`editor.${key}`, vars ?? {}),
      locale: i18n.language,
      fps,
      blocks: catalog.blocks,
      items: catalog.items,
      blockGroups,
      itemGroups,
      hasAssets,
      resourceStamp: stamp,
      thumbnail: (kind, id, demand) => thumbnails.url(kind, id, 64, { demand }),
      thumbnailNow: (kind, id) => thumbnails.peek(kind, id, 64),
      texturePreview,
      textureIds: TEXTURE_IDS,
      sounds: { library: soundEvents, common: SOUND_EVENTS, loading: soundsLoading },
      previewSound: (id) => void previewAudio.preview(id),
      ...(playing && { playingSound: { id: playing, stopLabel: t('audioEdit.stopPreview'), stop: () => previewAudio.stopPreview() } }),
      prepareSound: (id) => void prepareSound(id),
      importSounds,
      removeImportedSound: (id) => void removeImportedSound(id),
      // 空间音效：应用级偏好，保存工程时也记一份（2026-11 反馈）
      spatialAudio: { value: spatial, onChange: (v) => useUiStore.getState().setEditor({ spatialAudio: v }) },
      async pickImage() {
        const picked = await window.allay.files.pickImage();
        if (!picked) return null;
        const value = `file:${picked.ref}`;
        useProjectStore.getState().setFileName(value, picked.name);
        return { value, name: picked.name };
      },
      recent: (kind) => recent[kind],
      addRecent: (kind, v) => useUiStore.getState().addRecent(kind, v),
      gesture: (phase) => (phase === 'start' ? beginGesture() : endGesture()),
      openResources: () => useUiStore.getState().setResourcesOpen(true),
      // 缩略图未就绪：网格上一层骨架之上的飞舞（7.5 第 4 项）。整层不接收指针，点击落到下面的格子上
      fonts: {
        families: [
          ...GAME_FONTS.map((id): FontFamilyOption => ({ id, label: t(`editor.font.families.${id.slice('minecraft:'.length)}`), group: 'game', hint: t('editor.font.gameHint') })),
          // 内嵌 Unifont：一项加一个“强制 Unicode 字体”开关（docs/decisions.md“内嵌 Unifont 与两种字体模式”）
          { id: EMBEDDED_DEFAULT_FONT_ID, forceUnicodeId: EMBEDDED_UNIFORM_FONT_ID, label: t('editor.font.families.embedded'), group: 'embedded', hint: t('editor.font.embeddedHint') },
          // 内嵌的无衬线矢量字体（docs/template-catalog-dungeons.md P-D2）
          { id: EMBEDDED_SANS_FONT_ID, label: t('editor.font.families.sans'), group: 'embedded', hint: t('editor.font.sansHint') },
          ...COVER_FONT_FAMILIES.map((id): FontFamilyOption => ({ id, label: t(`editor.font.families.${id.slice('embedded:'.length)}`), group: 'embedded', hint: t('editor.font.coverHint') })),
          { id: 'system:sans', label: t('editor.font.families.system'), group: 'builtin', hint: t('editor.font.builtinHint') },
          ...userFonts.map((f): FontFamilyOption => ({ id: f.id, label: f.name, group: 'user' })),
        ],
        importFont,
      },
      structures,
      skins,
      ...(window.allay.videos && { VideoField }),
      structureEditorView: lastEditorView,
      pickerLoader: (loading) => (
        <div className="pointer-events-none absolute inset-0" data-testid="picker-loading-layer">
          <AllayLoader loading={loading} label={t('editor.picker.loading')} priority="picker" className="size-full" testId="picker-loader">
            {null}
          </AllayLoader>
        </div>
      ),
    };
  }, [t, i18n.language, fps, hasAssets, stamp, recent, soundEvents, soundsLoading, playing, spatial, userFonts, importFont, structures, skins, catalog, layers]);
  return <EditorProvider value={value}>{children}</EditorProvider>;
}
