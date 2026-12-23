// 封面的命令和菜单项（docs/cover-maker.md 2）：新建封面、导出封面、从当前帧新建封面、把封面帧设为播放头。
// 封面就是带 cover 字段的动画文档，编辑全部沿用动画编辑器（features/animation）。
import { FrameCorners, ImageSquare } from '@phosphor-icons/react';
import i18next from 'i18next';
import { z } from 'zod';
import { coverFromAnimation, coverName, newCoverDoc, snapCoverTime } from '../../../shared/animation/cover';
import { docDuration } from '../../../shared/animation/resolve';
import { COVER_MAX_EDGE, DEFAULT_COVER_SIZE } from '../../../shared/cover';
import { MIN_DIMENSION } from '../../../shared/export';
import { defineCommand, type AnyCommand, type MenuItemDef } from '../../app/registry';
import { clearHistory, DEFAULT_OUTPUT, useProjectStore } from '../../stores/projectStore';
import { usePreviewStore } from '../../stores/previewStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { currentAnimation, draftRef, editDoc, sourceFromDoc } from '../animation/source';
import { useAnimationUi } from '../animation/uiState';
import { confirmDiscard } from '../project/actions';
import { previewEngine } from '../preview/previewEngine';

const t = (key: string): string => i18next.t(key);

const Dimension = z.int().min(MIN_DIMENSION).max(COVER_MAX_EDGE).refine((v) => v % 2 === 0, { message: 'must be even' });
const NewCover = z.strictObject({
  name: z.string().trim().min(1).max(60).optional(),
  width: Dimension.optional(),
  height: Dimension.optional(),
  blank: z.boolean().optional(),
});

/** 当前工程是不是封面 */
export function isCoverActive(): boolean {
  return !!useProjectStore.getState().template?.animation?.doc.cover;
}

export function useCoverActive(): boolean {
  return useProjectStore((s) => !!s.template?.animation?.doc.cover);
}

/** 打开一份封面文档作为新工程（等于新建工程，调用方先问过要不要丢弃改动） */
function openCover(doc: ReturnType<typeof newCoverDoc>, output: { width: number; height: number; fps: number }): void {
  useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), doc), output, name: doc.name, handle: null, locale: i18next.language });
  clearHistory();
  useTransportStore.getState().setPlaying(false);
  useTransportStore.getState().setTime(doc.cover?.t ?? 0);
  useAnimationUi.setState({ zoom: null, view: 'keys', expanded: {}, inside: null, recording: false });
  useAnimationUi.getState().select({ layer: doc.layers.at(-1)?.id ?? null, key: null });
  previewEngine.retry();
}

/** 新建封面：有未保存的改动时先问一句 */
export async function newCover({ name = t('cover.defaultName'), width = DEFAULT_COVER_SIZE.width, height = DEFAULT_COVER_SIZE.height, blank = false }: z.infer<typeof NewCover> = {}): Promise<boolean> {
  if (!(await confirmDiscard())) return false;
  const output = { width, height, fps: DEFAULT_OUTPUT.fps };
  const doc = newCoverDoc(name, output, {
    background: t('cover.layers.background'),
    block: t('anim.layerTypes.block'),
    title: t('cover.layers.title'),
    titleText: t('cover.layers.titleText'),
  }, { blank });
  openCover(doc, output);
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
    doc.cover = { t: snapCoverTime(time, output.fps, docDuration(doc)) };
  });
}

const previewReady = () => usePreviewStore.getState().status.kind === 'ready' && useProjectStore.getState().template !== null;

export const COVER_COMMANDS: AnyCommand[] = [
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
  { id: 'file.coverFromFrame', menu: 'file', group: 0, order: 1.6, command: 'coverFromFrame', testId: 'menu-cover-from-frame' },
  { id: 'file.exportCover', menu: 'file', group: 2, order: 5, command: 'coverExport', testId: 'menu-cover-export' },
];
