// 只有相同的画面输入才能续渲。新任务重新混音、重新编码，命中时省掉的是引擎画帧。
import { FILE_REF_RE, LAYER_ASSET_PREFIX, type LayerModule, type ResourceKind, type ResourcePayload } from '@allay/template-sdk';
import type { ExportStarted } from '../../../shared/export';
import { MAX_RESUME_RESOURCES, ResumeResourceSchema, type ResumeResource, type ResumeSettings } from '../../../shared/export-resume';
import { animationImageSlots } from '../../../shared/project-media';
import type { ExportRequest } from './exportRunner';

async function sha(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const sum = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, '0')).join('');
}

const textHash = (s: string) => sha(new TextEncoder().encode(s));

// 图层、参数里本机图片的 file: 引用重开工程时会换。按使用位置给它们编号，另核实像素。
// 只认图片槽位内的有效引用，不把形似引用的字幕等正文作为授权。
function imageRefs(req: ExportRequest): Map<string, string> {
  const refs = new Map<string, string>();
  function add(value: unknown) {
    if (typeof value === 'string' && FILE_REF_RE.test(value) && !refs.has(value)) refs.set(value, 'file:slot-' + refs.size);
  }
  for (const p of req.template.params) if (p.type === 'texture') add(req.params[p.key]);
  if (req.template.animation) for (const image of animationImageSlots(req.template.animation.doc)) add(image.get());
  return refs;
}

export async function exportFingerprint(req: ExportRequest, total: number, layers?: readonly LayerModule[]): Promise<string | undefined> {
  try {
    const { template, ...options } = req;
    const refs = imageRefs(req);
    const stamp = await window.allay.resources.stamp();
    const source = JSON.stringify({
      ...options, suggestedName: undefined, resume: undefined, total, stamp,
      template: { ref: template.ref, manifest: template.manifest, assets: template.assets, code: template.code, doc: template.animation?.doc },
      layers: layers?.length ? layers : undefined,
    });
    const normalized = refs.size ? source.replace(/file:[0-9a-fA-F-]{36}/g, (ref) => refs.get(ref) ?? ref) : source;
    return await textHash(normalized);
  } catch {
    return undefined;
  }
}

// 模型、字形表、烘焙后的结构和纹理都有二进制字段。先对视图中的有效区间求摘要，
// 避免 JSON.stringify 把一张几 MB 的贴图扩大到几千万个字符。转交 Worker 以前读完。
async function payloadHash(payload: ResourcePayload | null): Promise<string> {
  const blocks: Promise<string>[] = [];
  const shape = JSON.stringify(payload, (_key, value: unknown) => {
    if (!ArrayBuffer.isView(value) && !(value instanceof ArrayBuffer)) return value;
    const bytes = value instanceof ArrayBuffer
      ? new Uint8Array(value)
      : new Uint8Array(value.buffer as ArrayBuffer, value.byteOffset, value.byteLength);
    blocks.push(sha(bytes));
    return [value.constructor.name, bytes.length, blocks.length];
  });
  return textHash(JSON.stringify([shape, await Promise.all(blocks)]));
}

type Resolver = (kind: ResourceKind, id: string) => Promise<ResourcePayload | null>;

export class ResumeSnapshot {
  private readonly aliases: Map<string, string>;
  private readonly live = new Map<string, string>();
  private readonly items = new Map<string, ResumeResource>();
  private readonly settings: ResumeSettings;
  layerModules?: readonly LayerModule[];
  private readLayer?: (id: string) => Promise<ResourcePayload | null>;
  readonly warnings: string[] = [];
  private pending: ResumeResource[] = [];
  private failed = false;
  private disabled = false;

  constructor(private readonly resolve: Resolver, req: ExportRequest) {
    this.aliases = imageRefs(req);
    const { quality, render, shutterAngle, key, range, pass } = req;
    this.settings = { quality, render, shutterAngle, key, range, pass };
    for (const [ref, alias] of this.aliases) this.live.set(alias, ref);
  }

  loadedLayers(modules: readonly LayerModule[], read: (id: string) => Promise<ResourcePayload | null>) {
    this.layerModules = modules;
    this.readLayer = read;
  }

  layerImage(id: string, data: ResourcePayload | null) {
    return this.record('texture', id, data);
  }

  readonly resolveResource: Resolver = async (kind, ref) => {
    const payload = await this.resolve(kind, ref);
    await this.record(kind, ref, payload);
    return payload;
  };

  private async record(kind: ResourceKind, ref: string, payload: ResourcePayload | null) {
    if (this.disabled || this.failed) return;
    // 缺失的模型、结构仍须由引擎报告给完成页，这种帧不缓存。
    if (!payload && (kind === 'model' || kind === 'structure' || kind === 'video')) {
      this.failed = true;
      return;
    }
    try {
      const id = this.aliases.get(ref) ?? ref;
      const key = kind + ':' + id;
      const item = ResumeResourceSchema.parse({ kind, id, digest: await payloadHash(payload) });
      const previous = this.items.get(key);
      if (previous) {
        if (previous.digest !== item.digest) this.failed = true;
      } else if (this.items.size >= MAX_RESUME_RESOURCES) {
        this.failed = true;
      } else {
        this.items.set(key, item);
        this.pending.push(item);
      }
    } catch {
      this.failed = true;
    }
  }

  private async stop(jobId: string): Promise<number> {
    this.disabled = true;
    await window.allay.export.updateResume(jobId, { mode: 'disable' });
    return 0;
  }

  async verify(job: ExportStarted, canceled: () => boolean = () => false): Promise<number> {
    if (!job.resume || job.resume.reason) {
      this.disabled = true;
      return 0;
    }
    try {
      // 可能前一次渲染到中段才取过这些资源。先重新取，核对以后才能跳过那几帧。
      for (const { kind, id } of job.resume.resources ?? []) {
        if (canceled()) return 0;
        if (this.failed) break;
        if (this.items.has(kind + ':' + id)) continue;
        const ref = this.live.get(id) ?? id;
        if (ref.startsWith('file:slot-')) return await this.stop(job.jobId);
        if (kind === 'texture' && id.startsWith(LAYER_ASSET_PREFIX)) {
          // 子模板只能由本次装载时校验过的精确依赖清单读取。
          if (!this.readLayer) return await this.stop(job.jobId);
          await this.layerImage(id, await this.readLayer(id));
        } else await this.resolveResource(kind, ref);
      }
      if (canceled()) return 0;
      if (this.failed) return await this.stop(job.jobId);
      const status = await window.allay.export.updateResume(job.jobId, { mode: 'verify', items: this.pending, settings: this.settings });
      this.pending = [];
      this.disabled = !!status.reason;
      return status.available;
    } catch {
      return canceled() ? 0 : this.stop(job.jobId);
    }
  }

  /** 新加载的资源必须先写进清单，再允许依赖它的帧落盘。没有变化就不发 IPC。 */
  async commit(jobId: string, takeWarnings?: () => Promise<string[]>): Promise<void> {
    if (this.disabled) return;
    // 只在新模型、结构初次出现时查询。这类诊断通常来自懒加载，不能因跳过已画帧而漏报。
    if (takeWarnings && this.pending.some(({ kind }) => kind === 'model' || kind === 'structure')) {
      const warnings = await takeWarnings();
      this.warnings.push(...warnings);
      if (warnings.some((w) => /^(?:model|structure) \S+ (?:is not available|exceeds )/.test(w))) this.failed = true;
    }
    if (this.failed) {
      await this.stop(jobId);
      return;
    }
    if (!this.pending.length) return;
    const items = this.pending;
    this.pending = [];
    try {
      const status = await window.allay.export.updateResume(jobId, { mode: 'append', items });
      this.disabled = !!status.reason;
    } catch {
      await this.stop(jobId);
    }
  }
}
