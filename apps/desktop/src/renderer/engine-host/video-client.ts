// Worker 里有外来模板，只允许当前视频参数或动画图层中已经选择的来源。
// 工程和模板只存内容摘要，文件路径、视频库清单和容器都不跨 Worker 边界。
import { VideoIdSchema, VideoValueSchema, type LoadRequest, type ParamValues, type RgbaImage, type VideoPayload, type VideoValue } from '@allay/template-sdk';
import { z } from 'zod';
import { animationTemplateCode, draftTemplateCode, GENERATED_MARKER } from '../../shared/animation/compile';
import { AnimationDocSchema, DOC_PARAM } from '../../shared/animation/schema';
import { UserVideoInfoSchema, VideoEdgeSchema, VideoFrameSchema } from '../../shared/videos';
import { reading } from './read-failure';

const FrameRequest = z.tuple([VideoIdSchema, z.int().nonnegative(), VideoEdgeSchema]);
const VideoLayers = z.object({
  layers: z.array(z.object({
    type: z.string(), video: z.unknown().optional(), referenceOnly: z.boolean().optional(),
    template: z.object({ id: z.string(), version: z.string() }).optional(),
    params: z.record(z.string(), z.unknown()).optional(),
  })).max(1000),
});

let trustedDraft: string | undefined;

/** 不能仅凭一行注释给外来脚本开通动画图层权限。文档必须确实由本应用的解释器运行。 */
function embeddedDocument(code: string): string {
  const literal = /^const ANIMATION = ([^\r\n]+);\r?$/m.exec(code)?.[1];
  if (!literal || (!literal.includes('"video"') && !literal.includes('"loop"'))) return '';
  try {
    const doc = AnimationDocSchema.parse(JSON.parse(literal));
    return animationTemplateCode(doc).replaceAll('\r\n', '\n') === code.replaceAll('\r\n', '\n') ? literal : '';
  } catch {
    return '';
  }
}

/** 快速路径只看视频字段。动画文档仍由动画编辑器完整校验，绝不执行源码。 */
export class VideoAccess {
  private readonly ids = new Set<string>();
  private readonly defaults = new Map<string, VideoValue>();
  private readonly children = new Map<string, string[]>();
  private embedded = '';
  private draft = false;

  constructor(private readonly preview: boolean) {}

  load(req: LoadRequest): void {
    this.defaults.clear();
    for (const param of req.manifest.params ?? []) if (param.type === 'video') this.defaults.set(param.key, param.default);
    this.children.clear();
    for (const { manifest } of req.layerModules ?? []) {
      this.children.set(manifest.id + '@' + manifest.version, manifest.params?.filter((p) => p.type === 'video').map((p) => p.key) ?? []);
    }
    const generated = req.code.startsWith(GENERATED_MARKER);
    this.draft = generated && req.manifest.params?.some((p) => p.key === DOC_PARAM && p.type === 'text') === true && req.code === (trustedDraft ??= draftTemplateCode());
    // 转为模板的文档在独立的一行里，调参数时仍可访问它原有的图层。
    this.embedded = generated && !this.draft ? embeddedDocument(req.code) : '';
    this.update(req.params);
  }

  update(params: ParamValues): void {
    this.ids.clear();
    const add = (value: unknown) => {
      if (!value || typeof value !== 'object') return;
      if ('$param' in value) {
        // 草稿只有文档隐藏参数；绑定取 manifest 的默认值。模板的显式 null 必须保留。
        const key = value.$param;
        if (typeof key !== 'string' || !this.defaults.has(key)) return;
        value = Object.hasOwn(params, key) ? params[key] : this.defaults.get(key);
      }
      const video = VideoValueSchema.safeParse(value).data;
      if (video) this.ids.add(video.id);
    };
    const source = this.draft ? params[DOC_PARAM] : this.embedded;
    if (!this.draft && !this.embedded) {
      // 普通脚本只能请求用户参数传来的 ID，不能仅靠源码中的常量取视频。
      for (const key of this.defaults.keys()) add(params[key]);
      return;
    }
    if (typeof source !== 'string' || (!this.defaults.size && !source.includes('"loop"'))) return;
    let document: unknown;
    try { document = JSON.parse(source); } catch { return; }
    const doc = VideoLayers.safeParse(document).data;
    if (!doc) return;
    for (const layer of doc.layers) {
      if (layer.type === 'image' && (this.preview || !layer.referenceOnly)) add(layer.video);
      if (layer.type === 'template' && layer.params && layer.template) {
        const keys = this.children.get(layer.template.id + '@' + layer.template.version) ?? [];
        for (const key of keys) add(layer.params[key]);
      }
    }
  }

  allows(id: string): boolean { return this.ids.has(id); }

  async frame(id: string, index: number, edge: number): Promise<RgbaImage> {
    FrameRequest.parse([id, index, edge]);
    const videos = window.allay.videos;
    if (!videos || !this.allows(id)) throw new Error('video is not selected');
    const frame = VideoFrameSchema.parse(await reading(() => videos.frame(id, index, edge)));
    if (!this.allows(id)) throw new Error('the selected video changed');
    return { width: frame.width, height: frame.height, data: frame.rgba };
  }
}

type VideoApi = NonNullable<Window['allay']['videos']>;
let owner: VideoApi | undefined;
let unsubscribe: (() => void) | undefined;
let catalog: Promise<Map<string, VideoPayload>> | undefined;

/** 拖动起点或速度会反复 setup。只缓存取帧所需的数值，不重复扫描本地库，也不缓存读取失败。 */
export function clearVideoCatalog(): void {
  catalog = undefined;
}

async function readCatalog(videos: VideoApi): Promise<Map<string, VideoPayload>> {
  const items = UserVideoInfoSchema.array().parse(await reading(() => videos.list()));
  const entries = new Map<string, VideoPayload>();
  for (const { id, width, height, fps, frameCount } of items) entries.set(id, { kind: 'video', width, height, fps, frameCount });
  return entries;
}

/** 元信息由宿主按摘要取。删除、重新导入、重链和续渲后，下一次 setup 重新查库。 */
export async function loadVideoPayload(id: string): Promise<VideoPayload | null> {
  const videos = window.allay.videos;
  if (!videos || !VideoIdSchema.safeParse(id).success) return null;
  if (videos !== owner) {
    unsubscribe?.();
    clearVideoCatalog();
    owner = videos;
    unsubscribe = videos.onChanged(clearVideoCatalog);
  }
  const current = catalog ??= readCatalog(videos);
  try {
    const entries = await current;
    return entries.get(id) ?? null;
  } catch (error) {
    if (catalog === current) clearVideoCatalog();
    throw error;
  }
}
