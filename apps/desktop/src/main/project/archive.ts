// 打包、迁移都要先给用户看清单。对话框选中的路径只保存在这份主进程内存中。
// 每次只保留一个待确认计划。经过确认的媒体内容、清单、模板有变就从头预检。
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { z } from 'zod';
import { ProjectDataSchema, type ProjectData } from '../../shared/project';
import { coverDocuments } from '../../shared/animation/cover-versions';
import { ARCHIVE_EXTENSION, ArchiveResultSchema, MAX_ARCHIVE_MEDIA, type ArchiveReport, type ArchiveRequest, type ArchiveResult } from '../../shared/project-archive';
import { remapProjectMedia, type ProjectMediaHint, type ProjectMediaReplacement } from '../../shared/project-media';
import { archiveName } from '../resources/archive-stack';
import { ArchiveFailure, readArchive, writeArchive, type ArchiveEntry, type ArchiveManifest } from './archive-format';
import { ArchiveMedia, stagedFile, type ArchiveLibraries, type MediaRecord } from './archive-media';
import { checkArchiveReferences, compareStack, compareTemplates, inventorySkins, resolveArchiveProject, type ArchiveTemplates } from './archive-locks';
import { projectLock } from './project-lock';

interface ArchiveOptions extends ArchiveLibraries {
  appVersion: string;
  templates: ArchiveTemplates;
  choose(): Promise<string | null>;
  save(name: string): Promise<string | null>;
}
type Plan = { token: string; expires: number } & (
  | { action: 'restore'; path: string; digest: string; complete: boolean; local: boolean[] }
  | { action: 'save'; manifest: ArchiveManifest; records: MediaRecord[] }
);
const expires = () => Date.now() + 30 * 60 * 1000;
const hasScript = (data: ProjectData) => !!data.animation && coverDocuments(data.animation).some(({ doc }) => !!doc.script?.code);

function row({ entry, state, viaStructures }: MediaRecord, referenceOnly: boolean): ArchiveReport['media'][number] {
  const { kind, name, hash, bytes, id } = entry;
  return { kind, name: state === 'external' ? name + ' · ' + id : name, bytes, hash, state, referenceOnly, viaStructures };
}

function hints(entries: readonly ArchiveEntry[], changes: readonly ProjectMediaReplacement[]): ProjectMediaHint[] {
  const out: ProjectMediaHint[] = [];
  for (const { kind, id, hash, name } of entries) {
    if ((kind !== 'model' && kind !== 'sound') || !hash) continue;
    const next = changes.find((x) => x.kind === kind && x.id === id)?.nextId ?? id;
    out.push({ kind, id: next, hash, name });
  }
  return out;
}

export class ProjectArchive {
  private plan?: Plan;
  private busy = false;

  constructor(private readonly options: ArchiveOptions) {}

  async run(request: ArchiveRequest): Promise<ArchiveResult> {
    // 普通工程的只读核对不创建或覆盖打包计划，可以和打包对话框同时存在。
    if (request.action === 'dependencies') {
      try {
        const current = await projectLock(request.data, this.options, request.refresh ? 'refresh' : 'check');
        return ArchiveResultSchema.parse({ status: 'dependencies', current });
      } catch { return { status: 'error', error: 'read' }; }
    }
    if (this.busy) return { status: 'error', error: 'busy' };
    this.busy = true;
    try {
      return ArchiveResultSchema.parse(await this.handle(request));
    } catch (error) {
      return { status: 'error', error: error instanceof ArchiveFailure ? error.code
        : error instanceof z.ZodError || error instanceof RangeError ? 'invalid'
        : request.action === 'save' ? 'write' : 'read' };
    } finally { this.busy = false; }
  }

  private async handle(req: Exclude<ArchiveRequest, { action: 'dependencies' }>): Promise<ArchiveResult> {
    if (req.action === 'review') return this.review(req.data, req.locale);
    if (req.action === 'choose') {
      const path = await this.options.choose();
      return path ? this.inspect(path) : { status: 'canceled' };
    }
    const plan = this.plan;
    if (req.action === 'discard') {
      if (plan?.token === req.token) this.plan = undefined;
      return { status: 'canceled' };
    }
    if (!plan || plan.token !== req.token || plan.expires < Date.now()) throw new ArchiveFailure('expired');
    if (req.action === 'save' && plan.action === 'save' && req.authorized === true) return this.save(plan, req.include);
    if (req.action === 'restore' && plan.action === 'restore') return this.restore(plan);
    throw new ArchiveFailure('denied');
  }

  private async review(input: ProjectData, locale: string): Promise<ArchiveResult> {
    const { data, refs, locks } = await resolveArchiveProject(input, this.options.templates, locale);
    if (refs.length > MAX_ARCHIVE_MEDIA) throw new ArchiveFailure('too-large');
    const actualStack = await this.options.resources.archiveStack();
    const expected = data.dependencyLock && await projectLock(data, this.options, 'save');
    const stack = expected?.stack ?? actualStack;
    const locked = expected?.templates.map(({ id, version, hash }) => ({ id, version, hash })) ?? locks;
    const previous = new Map(data.mediaHints?.map((h) => [h.kind + ':' + h.id, h]));
    const library = new ArchiveMedia(this.options);
    const records: MediaRecord[] = [];
    for (const ref of refs) records.push(await library.describe(ref, previous.get(ref.kind + ':' + ref.id)));
    for (const { ref, parents } of inventorySkins(refs, records.map((r) => r.entry))) {
      if (records.length >= MAX_ARCHIVE_MEDIA) throw new ArchiveFailure('too-large');
      records.push({ ...await library.describe(ref), viaStructures: parents });
    }
    const token = randomUUID();
    const manifest: ArchiveManifest = {
      formatVersion: 1, appVersion: this.options.appVersion, data, templates: locked, stack, media: records.map((r) => r.entry),
    };
    this.plan = { action: 'save', token, expires: expires(), manifest, records };
    return { status: 'review', report: {
      mode: 'save', token, name: data.name, appVersion: manifest.appVersion, hasScript: hasScript(data),
      templates: compareTemplates(locked, locks), ...compareStack(stack, actualStack),
      media: records.map((r, i) => row(r, !!refs[i]?.previewOnly)),
    } };
  }

  private async save(plan: Extract<Plan, { action: 'save' }>, include: number[]): Promise<ArchiveResult> {
    const { manifest, records } = plan;
    const selected = new Set(include);
    const visible = (i: number) => records[i]?.viaStructures?.some((p) => selected.has(p)) ?? true;
    if (include.some((i) => records[i]?.state !== 'select' || !visible(i)) || selected.size !== include.length) throw new ArchiveFailure('denied');
    const path = await this.options.save(archiveName(manifest.data.name) + '.' + ARCHIVE_EXTENSION);
    if (!path) return { status: 'canceled' };
    if (extname(path).toLowerCase() !== '.' + ARCHIVE_EXTENSION) throw new ArchiveFailure('denied');
    const { defs, locks } = await resolveArchiveProject(manifest.data, this.options.templates);
    if (compareTemplates(manifest.templates, locks).some((l) => l.state !== 'match')) throw new ArchiveFailure('template');
    const library = new ArchiveMedia(this.options);
    const changes: ProjectMediaReplacement[] = [];
    const indices = manifest.media.map((_, i) => i).filter(visible);
    const media = indices.map((i) => {
      const entry = manifest.media[i]!;
      const included = selected.has(i);
      const copy = { ...entry, included };
      if (!included) delete copy.inventory;
      if (entry.kind === 'image') {
        copy.id = 'file:' + randomUUID();
        changes.push({ kind: entry.kind, id: entry.id, nextId: copy.id });
      }
      return copy;
    });
    const data = remapProjectMedia(manifest.data, changes, defs);
    delete data.mediaHints;
    delete data.dependencyLock;
    // 兼容旧工程的提示只从本次核对过的无路径记录生成，不能把旧电脑上的目录名带给接收者。
    data.resourceHint = [
      ...(data.resourceHint.includes('builtin') ? ['builtin'] : []),
      ...manifest.stack.map((l) => l.kind === 'vanilla' ? 'vanilla' : ('pack:' + l.name).slice(0, 200)),
    ].slice(0, 64);
    if (data.shader?.name) data.shader.name = archiveName(data.shader.name);
    if (!data.animation) delete data.assetSource;
    const outgoing = { ...manifest, data, media };
    checkArchiveReferences(outgoing, defs);
    await writeArchive(path, outgoing, async (i) => {
      const current = await library.source(manifest.media[indices[i]!]!);
      if (!current) throw new ArchiveFailure('changed');
      return current.source;
    });
    this.plan = undefined;
    return { status: 'saved', count: include.length };
  }

  private async inspect(path: string): Promise<ArchiveResult> {
    const { digest, manifest } = await readArchive(path);
    const { data, stack } = manifest;
    const { defs, locks } = await resolveArchiveProject(data, this.options.templates);
    const templates = compareTemplates(manifest.templates, locks);
    const complete = templates.every((l) => l.state === 'match');
    // 缺模板时参数类型暂时无法核对。只显示依赖，不能触发导入。
    const refs = complete ? checkArchiveReferences(manifest, defs) : [];
    const library = new ArchiveMedia(this.options);
    const media: ArchiveReport['media'] = [];
    for (const [i, entry] of manifest.media.entries()) {
      const state = complete ? (await library.find(entry)).state : entry.included ? 'included' : 'external';
      media.push(row({ entry, state }, !!refs[i]?.previewOnly));
    }
    const token = randomUUID();
    const comparison = compareStack(stack, await this.options.resources.archiveStack());
    this.plan = { action: 'restore', path, digest, complete, local: media.map((r) => r.state === 'local'), token, expires: expires() };
    return { status: 'review', report: {
      mode: 'restore', token, name: data.name, appVersion: manifest.appVersion, hasScript: hasScript(data),
      templates, media, ...comparison,
    } };
  }

  private async restore(plan: Extract<Plan, { action: 'restore' }>): Promise<ArchiveResult> {
    if (!plan.complete) throw new ArchiveFailure('template');
    await mkdir(this.options.userDataDir, { recursive: true });
    const dir = await mkdtemp(join(this.options.userDataDir, '.project-import-'));
    try {
      const file = (i: number, e: ArchiveEntry) => plan.local[i] ? null : stagedFile(dir, i, e);
      const { manifest } = await readArchive(plan.path, { expected: plan.digest, file });
      const { defs, locks } = await resolveArchiveProject(manifest.data, this.options.templates);
      if (compareTemplates(manifest.templates, locks).some((l) => l.state !== 'match')) throw new ArchiveFailure('template');
      checkArchiveReferences(manifest, defs);
      let data = manifest.data;
      const count = await new ArchiveMedia(this.options).restore(manifest.media, file, async (changes) => {
        const mapped = remapProjectMedia(manifest.data, changes, defs);
        const mediaHints = hints(manifest.media, changes);
        if (mediaHints.length) mapped.mediaHints = mediaHints;
        data = ProjectDataSchema.parse(mapped);
        const ready = await resolveArchiveProject(data, this.options.templates);
        if (compareTemplates(manifest.templates, ready.locks).some((l) => l.state !== 'match')) throw new ArchiveFailure('template');
        data.dependencyLock = { formatVersion: 1, templates: ready.graph, stack: manifest.stack };
      });
      this.plan = undefined;
      return { status: 'restored', data, count };
    } finally {
      await rm(dir, { force: true, recursive: true, maxRetries: 3 }).catch(() => undefined);
    }
  }
}
