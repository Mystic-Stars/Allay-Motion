// 复制器的写入（docs/animation-editor.md 3.6）：共用随机的几个图层一起换种子。
import { RepeatSchema, type AnimationDoc, type Repeat } from './schema';

/** 和这个图层共用随机的其他图层的 id，按图层表的顺序 */
export function randomMates(doc: AnimationDoc, layer: string): string[] {
  const group = doc.layers.find((l) => l.id === layer)?.repeat?.randomGroup;
  return group === undefined ? [] : doc.layers.filter((l) => l.id !== layer && l.repeat?.randomGroup === group).map((l) => l.id);
}

/**
 * 换掉（null 是去掉）一个图层的复制器。randomWith：和哪个图层共用随机，跟着它的种子和抖动幅度，它自己的样子不变；null 是不再共用。
 * 找不到图层、对方没有复制器时返回 null。字段对不对由文档 schema 查。
 */
export function setLayerRepeat(doc: AnimationDoc, layer: string, repeat: unknown, randomWith?: string | null): AnimationDoc | null {
  const next = structuredClone(doc);
  const own = next.layers.find((l) => l.id === layer);
  if (!own) return null;
  if (repeat === null || repeat === undefined) {
    delete own.repeat;
    return next;
  }
  const parsed = RepeatSchema.safeParse(repeat);
  if (!parsed.success) {
    // 原样放进去：保存前的整份校验会拒绝它，并说出是哪个字段
    own.repeat = structuredClone(repeat) as Repeat;
    return next;
  }
  const r = parsed.data;
  own.repeat = r;
  if (randomWith === null) delete r.randomGroup;
  else if (randomWith !== undefined) {
    const lead = randomWith === layer ? undefined : next.layers.find((l) => l.id === randomWith)?.repeat;
    if (!lead) return null;
    // 组名用对方的 id：随机数的来源不变，对方的样子也就不变
    lead.randomGroup ??= randomWith;
    r.randomGroup = lead.randomGroup;
    r.seed = lead.seed;
    if (lead.jitter) r.jitter = { ...lead.jitter };
  }
  if (r.randomGroup !== undefined) for (const l of next.layers) if (l.repeat?.randomGroup === r.randomGroup) l.repeat.seed = r.seed;
  return next;
}
