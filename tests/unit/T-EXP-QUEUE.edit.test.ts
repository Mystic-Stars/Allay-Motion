import { describe, expect, it } from 'vitest';
import { ExportOptionsSchema, QueueItemsSchema, type ExportOptions } from '../../apps/desktop/src/shared/export-queue';
import { editQueueItem, queueCursor, updateQueueItem } from '../../apps/desktop/src/renderer/features/export/queueEdit';

const output = { width: 320, height: 180, fps: 24 } as const;
const base = { output, fileName: 'Title', preset: 'png-sequence', quality: 'high', key: '#FF0000', shutterAngle: 0 } as const;
const logo = 'file:00000000-0000-4000-8000-000000000003';
const shots: ExportOptions[] = [
  { ...base, fileName: 'Intro', range: { first: 0, last: 4 }, pass: { kind: 'mask', scene: 'group', layers: ['block'] }, resume: true },
  { ...base, fileName: 'Next', range: { first: 5, last: 9 } },
];

describe('T-EXP-QUEUE 编辑已加入的输出项', () => {
  it.each([null, 'Episode'])('T-EXP-QUEUE-STORE 同模板同名工程 %s 手动创建相同队列不推进另一份工程的进度', (project) => {
    const scope = { id: 'allay.builtin.block-wipe', version: '1.0.0', project };
    const draft = { key: crypto.randomUUID(), formatVersion: 1 as const, savedAt: new Date().toISOString(), items: QueueItemsSchema.parse(shots), next: 1 };
    const manual = QueueItemsSchema.parse(shots.slice(1));
    expect(queueCursor(scope, draft, manual, null)).toBeUndefined();
    expect(queueCursor(scope, draft, manual, crypto.randomUUID())).toBeUndefined();
    expect(queueCursor(scope, draft, manual, draft.key)).toEqual({ scope, key: draft.key, next: 1 });
    expect(queueCursor(scope, draft, shots, draft.key)).toBeUndefined();
    expect(queueCursor(scope, draft, [{ ...manual[0]!, fileName: 'Retake' }], draft.key)).toBeUndefined();
  });

  it('绝对帧、通道、续渲和零快门角可回填，修改不会改变原条目', () => {
    const edit = editQueueItem(0, shots[0]!, 2);
    expect(edit).toMatchObject({
      index: 0, name: 'Intro', output, duration: 2, selection: { kind: 'custom', first: '0', last: '4' },
      settings: { preset: 'png-sequence', quality: 'high', shutterAngle: 0, key: '#FF0000' }, passChoice: shots[0]!.pass, resume: true,
    });
    const next = updateQueueItem(shots, 0, { ...base, range: { first: 1, last: 4 }, quality: 'draft' }, 'Edited');
    expect(next[0]).toMatchObject({ fileName: 'Edited', range: { first: 1, last: 4 }, quality: 'draft' });
    expect(next[0]!.pass).toBeUndefined();
    expect(next[1]).toBe(shots[1]);
    expect(shots[0]).toMatchObject({ fileName: 'Intro', quality: 'high', pass: { kind: 'mask' } });
    expect(QueueItemsSchema.safeParse(next).success).toBe(true);
  });

  it('变体参数沿用该行最新重链结果，不复制旁边的图片授权，不改变其他项或序号', () => {
    const variants: ExportOptions[] = [{ ...base, params: { logo, name: 'A' } }, { ...base, params: { name: 'B' } }];
    const [left, right] = variants;
    const next = updateQueueItem(variants, 0, { ...base, params: right!.params, output: { ...output, fps: 30 } }, 'One');
    expect(next[0]!.params).toBe(left!.params);
    expect(next[0]!.output!.fps).toBe(30);
    expect(next[1]).toBe(right);
    expect(ExportOptionsSchema.safeParse(next[0]).success).toBe(true);
    expect(QueueItemsSchema.safeParse(next).success).toBe(false);
    expect(updateQueueItem(shots, 1, { ...base, params: left!.params }, 'Unrelated')[1]!.params).toBeUndefined();
  });
});
