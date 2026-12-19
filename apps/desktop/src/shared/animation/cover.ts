// 封面文档（docs/cover-maker.md 1、2、5）：封面就是一份带 cover 字段的动画文档。这里是新建和“从当前帧新建”的纯函数，
// 界面和测试共用。
import { stageSize } from './stage-geometry';
import { ANIMATION_FORMAT_VERSION, ANIMATION_KIND, AnimationDocSchema, type AnimationDoc } from './schema';

/** 新建封面的时长（秒）：封面只取一刻，时长只是让时间轴有地方放 */
export const COVER_DURATION = 1;

export interface CoverLabels {
  background: string;
  block: string;
  title: string;
  /** 标题文字的内容 */
  titleText: string;
}

/**
 * 新建封面。example 时放一个铺满舞台的渐变背景、一个斜放的草方块、一行带描边的标题——
 * 视频封面最常见的构图；blank 时只有空白画布。output 决定舞台的设计尺寸（短边 1080）。
 */
export function newCoverDoc(name: string, output: { width: number; height: number }, labels: CoverLabels, options: { blank?: boolean } = {}): AnimationDoc {
  const stage = stageSize(output);
  const wide = stage.width >= stage.height;
  const layers = options.blank
    ? []
    : [
        {
          id: 'background',
          name: labels.background,
          type: 'rect',
          width: Math.ceil(stage.width),
          height: Math.ceil(stage.height),
          color: '#3CB7F4',
          gradient: { type: 'linear', from: '#1D6FB8', to: '#7FD3FF', angle: 90 },
          props: {},
        },
        {
          id: 'block-1',
          name: labels.block,
          type: 'block',
          block: 'minecraft:grass_block',
          size: wide ? 420 : 520,
          props: { x: wide ? Math.round(-stage.width * 0.24) : 0, y: wide ? -40 : Math.round(-stage.height * 0.16), rotX: 25, rotY: 45 },
        },
        {
          id: 'title',
          name: labels.title,
          type: 'text',
          text: labels.titleText,
          size: wide ? 22 : 20,
          color: '#FFE14D',
          outline: '#1A1A1A',
          // 描边已经够醒目；原版式阴影再叠一层会发糊
          shadow: false,
          align: 'center',
          props: { x: wide ? Math.round(stage.width * 0.2) : 0, y: wide ? 40 : Math.round(stage.height * 0.22) },
        },
      ];
  return AnimationDocSchema.parse({
    kind: ANIMATION_KIND,
    formatVersion: ANIMATION_FORMAT_VERSION,
    name,
    category: 'overlay',
    duration: COVER_DURATION,
    cutTime: null,
    camera: { type: 'ortho' },
    layers,
    sounds: [],
    cover: { t: 0 },
  });
}

/** 时刻按帧对齐（与导出取帧的规则一致），保留 4 位小数 */
export function snapCoverTime(t: number, fps: number, duration: number): number {
  const snapped = Math.round(Math.max(0, t) * fps) / fps;
  return Math.round(Math.min(duration, snapped) * 10000) / 10000;
}

/**
 * 从动画的 t 这一刻新建封面：整份复制，只加 cover（原文档不动）。画面是时间的纯函数，
 * 封面在 cover.t 的画面与原动画同一时刻逐像素相同（T-COVER-4）。已经是封面的，换成新的时刻。
 */
export function coverFromAnimation(doc: AnimationDoc, t: number, fps: number, name: string): AnimationDoc {
  const duration = typeof doc.duration === 'number' ? doc.duration : Number.POSITIVE_INFINITY;
  const copy = structuredClone(doc);
  copy.name = name;
  copy.cover = { t: snapCoverTime(t, fps, duration) };
  return AnimationDocSchema.parse(copy);
}

/** 封面名：原名加后缀，截到 60 个字符（文档名称的上限） */
export function coverName(base: string, suffix: string): string {
  const full = `${base} ${suffix}`;
  return full.length <= 60 ? full : `${base.slice(0, Math.max(1, 59 - suffix.length))} ${suffix}`;
}
