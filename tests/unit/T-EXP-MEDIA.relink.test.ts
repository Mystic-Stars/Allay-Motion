import { afterEach, describe, expect, it, vi } from 'vitest';
import { TemplateManifestSchema } from '../../packages/template-sdk/src';
import { ProjectDataSchema } from '../../apps/desktop/src/shared/project';
import { QueueItemsSchema, type ExportOptions } from '../../apps/desktop/src/shared/export-queue';
import { inspectProjectMedia, remapMediaVariants } from '../../apps/desktop/src/renderer/features/project/media';

vi.mock('../../apps/desktop/src/renderer/features/project/actions', () => ({ projectData: () => null }));

const template = { id: 'test.channel', version: '1.0.0' };
const defs = TemplateManifestSchema.parse({ ...template, formatVersion: 1, name: 'Channel', category: 'overlay', params: [
  { type: 'texture', key: 'logo', label: 'Logo', default: '', allowFile: true },
  { type: 'text', key: 'label', label: 'Label', default: '' },
] }).params!;
const original = 'file:00000000-0000-4000-8000-000000000001';
const alternate = 'file:00000000-0000-4000-8000-000000000002';
const updated = 'file:00000000-0000-4000-8000-000000000003';
const project = ProjectDataSchema.parse({
  template, name: 'Channel', params: { logo: original }, output: { width: 320, height: 180, fps: 24 },
  export: { preset: 'png-sequence', quality: 'draft', shutterAngle: 0 }, preview: { background: 'checker' }, resourceHint: [],
});
const options = { ...project.export, output: project.output, range: { first: 1, last: 5 }, resume: true };
const queue: ExportOptions[] = [
  { ...options, fileName: 'A', params: { logo: original, label: 'Hello' } },
  { ...options, fileName: 'B', params: { logo: alternate, label: alternate } },
  { ...options, fileName: 'C' },
];

afterEach(() => { vi.unstubAllGlobals(); });

describe('T-EXP-MEDIA 从预检重连素材', () => {
  it('合并工程与各队列变体的使用处，列出只有变体用到的另一张图片', async () => {
    const inspectImages = vi.fn(async (ids: string[]) => ids.map((id) => ({ id, name: 'logo.png', status: id === original ? 'ok' : 'missing' })));
    vi.stubGlobal('window', { allay: { project: { inspectImages } } });
    const items = await inspectProjectMedia(project, defs, queue);
    expect(inspectImages).toHaveBeenCalledExactlyOnceWith([original, alternate]);
    expect(items).toMatchObject([
      { id: original, status: 'ok', uses: [{ key: 'logo', label: 'Logo' }, { key: 'logo', label: '#1 · A · Logo', variantIndex: 0 }] },
      { id: alternate, status: 'missing', uses: [{ key: 'logo', label: '#2 · B · Logo', variantIndex: 1 }] },
    ]);
  });

  it('只改变体引用，保留文件名、范围与同值字幕，不把临时图片授权加入可保存方案', () => {
    const next = remapMediaVariants(queue, [{ kind: 'image', id: alternate, nextId: updated }], project, defs);
    expect(next[0]).toEqual(queue[0]);
    expect(next[1]).toEqual({ ...queue[1], params: { logo: updated, label: alternate } });
    expect(next[2]).toBe(queue[2]);
    expect(project.params.logo).toBe(original);
    expect(queue[1]!.params?.logo).toBe(alternate);
    expect(QueueItemsSchema.safeParse([next[1]]).success).toBe(false);
    expect(QueueItemsSchema.safeParse([next[2]]).success).toBe(true);
  });
});
