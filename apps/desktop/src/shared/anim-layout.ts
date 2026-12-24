import { z } from 'zod';

// 动画编辑器的布局（docs/animation-editor.md 6.24）：几个工作区各自记住自己的区域大小和开合，重启后还在。
// 时间轴在“布局”工作区里的高度仍用旧字段 layout.timeline，老用户拖过的高度不丢。

/** 工作区：布局、动画、建模、灯光与渲染、代码 */
export const ANIM_WORKSPACES = ['layout', 'animate', 'model', 'light', 'code'] as const;
export type AnimWorkspaceId = (typeof ANIM_WORKSPACES)[number];

/** 属性编辑器的标签页。all 是把当前对象的全部设置排成一长条（重排之前的样子） */
export const DOCUMENT_TABS = ['document', 'camera', 'params', 'output'] as const;
export const LAYER_TABS = ['content', 'transform', 'action', 'look', 'modify'] as const;
export const PROPERTY_TABS = ['all', ...DOCUMENT_TABS, ...LAYER_TABS, 'keys', 'sound'] as const;
export type DocumentTab = (typeof DOCUMENT_TABS)[number] | 'all';
export type LayerTab = (typeof LAYER_TABS)[number] | 'all';
export type PropertyTab = (typeof PROPERTY_TABS)[number];

/** 时间轴列哪些图层：全部、有关键帧的、选中的。选中的始终列出来 */
export const TRACK_FILTERS = ['all', 'keyed', 'selected'] as const;
export type TrackFilter = (typeof TRACK_FILTERS)[number];

/** 右栏（大纲和属性）的宽度范围；大纲占右栏高度的比例范围 */
export const SIDE_WIDTH = { min: 300, max: 560 } as const;
export const OUTLINE_SHARE = { min: 0.15, max: 0.8 } as const;

const share = z.number().min(OUTLINE_SHARE.min).max(OUTLINE_SHARE.max);
const height = z.number().int().min(180).max(1200);

/** 一个工作区的布局 */
export interface AnimAreas {
  /** 左侧素材区（模板库、开发）开着 */
  left: boolean;
  /** 右栏开着、宽度（px）、大纲占的高度 */
  side: boolean;
  width: number;
  outline: number;
  /** 时间轴的高度（px）；收起时只留播放条 */
  timeline: number;
  tracks: boolean;
  /** 代码面板停靠在预览右边 */
  code: boolean;
  rows: TrackFilter;
  /** 选中图层时、没选图层时各自停在哪一页 */
  layerTab: LayerTab;
  documentTab: DocumentTab;
}

export const DEFAULT_ANIM_AREAS: Readonly<Record<AnimWorkspaceId, AnimAreas>> = {
  layout: { left: false, side: true, width: 360, outline: 0.44, timeline: 280, tracks: true, code: false, rows: 'all', layerTab: 'content', documentTab: 'document' },
  animate: { left: false, side: true, width: 350, outline: 0.44, timeline: 340, tracks: true, code: false, rows: 'keyed', layerTab: 'transform', documentTab: 'document' },
  model: { left: false, side: true, width: 360, outline: 0.42, timeline: 280, tracks: false, code: false, rows: 'all', layerTab: 'content', documentTab: 'document' },
  light: { left: false, side: true, width: 380, outline: 0.42, timeline: 280, tracks: false, code: false, rows: 'all', layerTab: 'look', documentTab: 'camera' },
  code: { left: false, side: true, width: 340, outline: 0.44, timeline: 220, tracks: true, code: true, rows: 'all', layerTab: 'content', documentTab: 'document' },
};

const DocumentTabSchema = z.enum(['all', ...DOCUMENT_TABS]);
const LayerTabSchema = z.enum(['all', ...LAYER_TABS]);

/** 读文件用：每个字段单独兜底 */
const areasFile = (id: AnimWorkspaceId) => {
  const d = DEFAULT_ANIM_AREAS[id];
  return z
    .object({
      left: z.boolean().catch(d.left),
      side: z.boolean().catch(d.side),
      width: z.number().min(SIDE_WIDTH.min).max(SIDE_WIDTH.max).catch(d.width),
      outline: share.catch(d.outline),
      timeline: height.catch(d.timeline),
      tracks: z.boolean().catch(d.tracks),
      code: z.boolean().catch(d.code),
      rows: z.enum(TRACK_FILTERS).catch(d.rows),
      layerTab: LayerTabSchema.catch(d.layerTab),
      documentTab: DocumentTabSchema.catch(d.documentTab),
    })
    .catch(() => ({ ...d }));
};

export const AnimLayoutSchema = z.object({
  workspace: z.enum(ANIM_WORKSPACES).catch('layout'),
  areas: z
    .object({ layout: areasFile('layout'), animate: areasFile('animate'), model: areasFile('model'), light: areasFile('light'), code: areasFile('code') })
    .catch(() => structuredClone(DEFAULT_ANIM_AREAS)),
});
export type AnimLayout = z.infer<typeof AnimLayoutSchema>;

export function defaultAnimLayout(): AnimLayout {
  return { workspace: 'layout', areas: structuredClone(DEFAULT_ANIM_AREAS) };
}

const areasPatch = z.strictObject({
  left: z.boolean(),
  side: z.boolean(),
  width: z.number().min(SIDE_WIDTH.min).max(SIDE_WIDTH.max),
  outline: share,
  timeline: height,
  tracks: z.boolean(),
  code: z.boolean(),
  rows: z.enum(TRACK_FILTERS),
  layerTab: LayerTabSchema,
  documentTab: DocumentTabSchema,
});

/** 界面发来的修改：整份替换，多一个键都拒绝 */
export const AnimLayoutPatchSchema = z.strictObject({
  workspace: z.enum(ANIM_WORKSPACES),
  areas: z.strictObject({ layout: areasPatch, animate: areasPatch, model: areasPatch, light: areasPatch, code: areasPatch }),
});
