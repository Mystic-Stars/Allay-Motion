// 封面的命令和菜单项（docs/cover-maker.md 2）：新建封面、导出封面、从当前帧新建封面、把封面帧设为播放头。
// 封面就是带 cover 字段的动画文档，编辑全部沿用动画编辑器（features/animation）。
import { FrameCorners, ImageSquare, Sparkle } from '@phosphor-icons/react';
import { SkinValueSchema } from '@allay/template-sdk';
import i18next from 'i18next';
import { z } from 'zod';
import { coverFromAnimation, coverName, newCoverDoc, snapCoverTime } from '../../../shared/animation/cover';
import { CINEMATIC_SCENES, CINEMATIC_STYLES, cinematicDoc, MAX_CAST, POSE_SETS, SHOT_COUNT } from '../../../shared/animation/cover-cinematic';
import { CoverLayoutIdSchema, DEFAULT_COVER_ID, layoutDoc } from '../../../shared/animation/cover-layouts';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { docDuration } from '../../../shared/animation/resolve';
import { COVER_MAX_EDGE, DEFAULT_COVER_SIZE } from '../../../shared/cover';
import { MIN_DIMENSION } from '../../../shared/export';
import { defineCommand, type AnyCommand, type MenuItemDef } from '../../app/registry';
import { userBusy } from '../../app/localEditor';
import { clearHistory, DEFAULT_OUTPUT, useProjectStore } from '../../stores/projectStore';
import { usePreviewStore } from '../../stores/previewStore';
import { currentStamp, useResourceStore } from '../../stores/resourceStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { commitDocument, currentAnimation, draftRef, editDoc, sourceFromDoc } from '../animation/source';
import { confirmDiscard } from '../project/actions';
import { previewEngine } from '../preview/previewEngine';
import { coverVanilla, placeLayout } from './layout-preview';
import { selectCover } from './selection';
import { CoverEditResult, CoverEditSchema, editCoverVersion } from './versions';

const t = (key: string): string => i18next.t(key);

const Dimension = z.int().min(MIN_DIMENSION).max(COVER_MAX_EDGE).refine((v) => v % 2 === 0, { message: 'must be even' });
const NewCover = z.strictObject({
  name: z.string().trim().min(1).max(60).optional(),
  width: Dimension.optional(),
  height: Dimension.optional(),
  blank: z.boolean().optional(),
  layout: CoverLayoutIdSchema.optional(),
});
const Cinematic = z.strictObject({
  style: z.enum(CINEMATIC_STYLES),
  scene: z.enum([...CINEMATIC_SCENES.meadow, ...CINEMATIC_SCENES.cave, ...CINEMATIC_SCENES.studio]),
  shot: z.int().min(0).max(SHOT_COUNT - 1),
  pose: z.int().min(0).max(POSE_SETS - 1),
  skins: z.array(SkinValueSchema).min(1).max(MAX_CAST),
  title: z.string().max(40),
  width: Dimension,
  height: Dimension,
}).refine((v) => (CINEMATIC_SCENES[v.style] as readonly string[]).includes(v.scene), { path: ['scene'], message: 'scene does not belong to this style' });
const ApplyLayout = z.strictObject({
  layout: CoverLayoutIdSchema,
  revision: z.int().nonnegative(),
  stamp: z.string().optional(),
  locale: z.string().optional(),
  mode: z.enum(['replace', 'keep', 'overlay']).default('replace'),
  keepSkin: z.boolean().default(false),
});

/** 当前工程是不是封面 */
export function isCoverActive(): boolean {
  return !!useProjectStore.getState().template?.animation?.doc.cover;
}

export function useCoverActive(): boolean {
  return useProjectStore((s) => !!s.template?.animation?.doc.cover);
}

/** 打开一份封面文档作为新工程（等于新建工程，调用方先问过要不要丢弃改动） */
function openCover(doc: AnimationDoc, output: { width: number; height: number; fps: number }): void {
  useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), doc), output, name: doc.name, handle: null, locale: i18next.language });
  clearHistory();
  selectCover(doc);
  previewEngine.retry();
}

/** 和新建工程不同：只换文档，保留当前工程、输出与历史。预览开着时换了工程或有外部编辑，不能盖掉新内容。 */
function applyCoverLayout(input: z.infer<typeof ApplyLayout>): boolean {
  const project = useProjectStore.getState();
  const current = project.template?.animation;
  const vanilla = coverVanilla(useResourceStore.getState().state);
  if (!current?.doc.cover || current.issues.length || project.revision !== input.revision || userBusy() || vanilla === null) return false;
  if (input.stamp !== undefined && input.stamp !== currentStamp()) return false;
  if (input.locale !== undefined && input.locale !== i18next.language) return false;
  let doc: AnimationDoc;
  try {
    doc = placeLayout(current.doc, project.output, { ...input, vanilla, locale: i18next.language });
  } catch {
    return false;
  }
  if (doc !== current.doc && commitDocument(doc)) return false;
  selectCover(doc, input.mode === 'overlay' ? current.doc.layers.length : 0);
  return true;
}

/** 原版层在后台探测，本机已授权的素材尚未装载时先等它完成，避免把离线替身写进工程。 */
function waitForVanilla(): Promise<void> {
  return new Promise((resolve) => {
    const stop = useResourceStore.subscribe(({ state }) => {
      if (coverVanilla(state) === null) return;
      stop();
      resolve();
    });
  });
}

/** 新建封面：有未保存的改动时先问一句 */
export async function newCover({ name = t('cover.defaultName'), width = DEFAULT_COVER_SIZE.width, height = DEFAULT_COVER_SIZE.height, blank = false, layout = DEFAULT_COVER_ID }: z.infer<typeof NewCover> = {}): Promise<boolean> {
  if (!blank && coverVanilla(useResourceStore.getState().state) === null) {
    const revision = useProjectStore.getState().revision;
    await waitForVanilla();
    if (revision !== useProjectStore.getState().revision) return false;
  }
  if (!(await confirmDiscard())) return false;
  const output = { width, height, fps: DEFAULT_OUTPUT.fps };
  const doc = blank ? newCoverDoc(name, output, {
    background: t('cover.layers.background'),
    block: t('anim.layerTypes.block'),
    title: t('cover.layers.title'),
    titleText: t('cover.layers.titleText'),
  }, { blank }) : layoutDoc(layout, name, output, t, { vanilla: !!coverVanilla(useResourceStore.getState().state) });
  openCover(doc, output);
  return true;
}

/** “大片画风”选好以后进封面工作区，灯光、镜头、姿势都是普通图层 */
async function newCinematicCover({ width, height, ...spec }: z.infer<typeof Cinematic>): Promise<boolean> {
  const vanilla = coverVanilla(useResourceStore.getState().state);
  if (vanilla === null || !(await confirmDiscard())) return false;
  const output = { width, height, fps: DEFAULT_OUTPUT.fps };
  openCover(cinematicDoc(spec, spec.title.trim() || t(`cover.cinematic.styles.${spec.style}`), output, t, { vanilla }), output);
  return true;
}

/** 从当前动画的播放头这一刻新建封面（复制，原动画不动） */
export async function coverFromCurrentFrame(): Promise<boolean> {
  const cur = currentAnimation();
  if (!cur) return false;
  const { output } = useProjectStore.getState();
  const time = useTransportStore.getState().time;
  if (!(await confirmDiscard())) return false;
  const doc = coverFromAnimation(cur.source.animation!.doc, time, output.fps, coverName(cur.doc.name, t('cover.nameSuffix')));
  openCover(doc, output);
  return true;
}

/** 把封面取的时刻设为播放头所在的帧（一步可撤销的编辑） */
export function setCoverTimeToPlayhead(): boolean {
  const { output } = useProjectStore.getState();
  const time = useTransportStore.getState().time;
  return editDoc((doc) => {
    if (!doc.cover) return;
    doc.cover.t = snapCoverTime(time, output.fps, docDuration(doc));
  });
}

const previewReady = () => usePreviewStore.getState().status.kind === 'ready' && useProjectStore.getState().template !== null;

export const COVER_COMMANDS: AnyCommand[] = [
  defineCommand({
    id: 'coverEditVersion',
    titleKey: 'coverFlow.versions',
    category: 'edit',
    effect: 'write',
    enabled: isCoverActive,
    hideInPalette: true,
    input: CoverEditSchema,
    output: CoverEditResult,
    run: editCoverVersion,
  }),
  defineCommand({
    id: 'coverApplyLayout',
    titleKey: 'cover.library.apply',
    category: 'edit',
    effect: 'write',
    enabled: isCoverActive,
    hideInPalette: true,
    input: ApplyLayout,
    output: z.boolean(),
    run: applyCoverLayout,
  }),
  defineCommand({ id: 'coverNewDialog', titleKey: 'cover.commands.new', category: 'file', icon: ImageSquare, effect: 'read', run: () => useUiStore.getState().openDialog('newCover') }),
  defineCommand({
    id: 'coverNew',
    titleKey: 'cover.commands.new',
    category: 'file',
    effect: 'write',
    hideInPalette: true,
    input: NewCover.optional(),
    output: z.boolean(),
    run: (input) => newCover(input),
  }),
  defineCommand({ id: 'coverCinematicDialog', titleKey: 'cover.cinematic.title', category: 'file', icon: Sparkle, effect: 'read', run: () => useUiStore.getState().openDialog('coverCinematic') }),
  defineCommand({
    id: 'coverCinematic',
    titleKey: 'cover.cinematic.title',
    category: 'file',
    effect: 'write',
    hideInPalette: true,
    input: Cinematic,
    output: z.boolean(),
    run: newCinematicCover,
  }),
  defineCommand({ id: 'coverExport', titleKey: 'cover.commands.export', category: 'export', icon: FrameCorners, effect: 'read', enabled: previewReady, run: () => useUiStore.getState().openDialog('coverExport') }),
  defineCommand({
    id: 'coverFromFrame',
    titleKey: 'cover.commands.fromFrame',
    category: 'file',
    effect: 'write',
    enabled: () => !!useProjectStore.getState().template?.animation,
    output: z.boolean(),
    run: () => coverFromCurrentFrame(),
  }),
  defineCommand({
    id: 'coverSetTime',
    titleKey: 'cover.commands.setTime',
    category: 'edit',
    effect: 'write',
    undoLabelKey: 'cover.history.setTime',
    enabled: isCoverActive,
    output: z.boolean(),
    run: () => setCoverTimeToPlayhead(),
  }),
];

export const COVER_MENU_ITEMS: MenuItemDef[] = [
  { id: 'file.newCover', menu: 'file', group: 0, order: 1.5, command: 'coverNewDialog', testId: 'menu-cover-new' },
  { id: 'file.coverCinematic', menu: 'file', group: 0, order: 1.55, command: 'coverCinematicDialog', testId: 'menu-cover-cinematic' },
  { id: 'file.coverFromFrame', menu: 'file', group: 0, order: 1.6, command: 'coverFromFrame', testId: 'menu-cover-from-frame' },
  { id: 'file.exportCover', menu: 'file', group: 2, order: 5, command: 'coverExport', testId: 'menu-cover-export' },
];
