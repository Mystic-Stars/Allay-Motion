// 成片首尾两端都渲染（docs/05-export.md），末帧恰好在 t = duration。到时长为止的图层在这一帧仍要有画面。
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { defaultDuel, type EventPlan } from '../../apps/desktop/src/shared/animation/event-plan';
import { previewEvent } from '../../apps/desktop/src/shared/animation/event-sequence';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import type { ExportTaskSnapshot } from '../../apps/desktop/src/renderer/features/export/exportTasks';
import { frameCount } from '../../packages/engine/src/frames';
import { decodeAllRgba } from '../export/ffmpeg';
import { launchApp, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

const output = { width: 320, height: 180, fps: 30 };

async function command<T>(page: Page, id: string, input: unknown): Promise<T> {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(id + ' failed: ' + result.message);
  return result.output as T;
}

test('T-ANIM-207 导出 MP4：图层到时长为止、事件编排生成的动画，末帧都不闪空', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  /** 每一帧里亮过黑底的像素数 */
  const film = async (doc: AnimationDoc) => {
    expect(await command(page, 'animSetText', { text: JSON.stringify(doc) })).toMatchObject({ ok: true });
    await page.waitForFunction(() => window.__allayTest!.previewUpToDate(), undefined, { timeout: 30_000 });
    const { taskId } = await command<{ taskId: string }>(page, 'exportTask.start', { preset: 'opaque-mp4', quality: 'draft', output });
    const get = () => command<ExportTaskSnapshot>(page, 'exportTask.get', { taskId });
    await expect.poll(async () => (await get()).status, { timeout: 90_000 }).toMatch(/^(done|failed|canceled)$/);
    const task = await get();
    expect(task.status, JSON.stringify(task.error)).toBe('done');
    const lit: number[] = [];
    await decodeAllRgba(task.result!.path, output.width * output.height * 4, (frame) => {
      let n = 0;
      for (let i = 0; i < frame.length; i += 4) if (Math.max(frame[i]!, frame[i + 1]!, frame[i + 2]!) > 24) n++;
      lit.push(n);
    });
    expect(lit).toHaveLength(frameCount(doc.duration as number, output.fps));
    return lit;
  };
  try {
    await command(page, 'animNew', { name: 'End', duration: 1, output });
    const block = { type: 'block', block: 'minecraft:stone', size: 500, props: {} };
    const plain = await film(AnimationDocSchema.parse({
      ...newAnimationDoc('End', undefined, { blank: true, duration: 1 }),
      layers: [{ ...block, id: 'a', name: 'A', to: 0.5, props: { x: -400 } }, { ...block, id: 'b', name: 'B', from: 0.5, to: 1, props: { x: 400 } }],
    }));
    const source = { source: 'default', model: 'wide' } as const;
    const plan: EventPlan = defaultDuel(0);
    const event = await film(previewEvent(newAnimationDoc('End'), { plan, lead: source, rival: source }, output, 'en', (key) => key)!);
    for (const lit of [plain, event]) {
      const before = lit.at(-2)!;
      expect(before).toBeGreaterThan(300);
      expect(Math.abs(lit.at(-1)! - before) / before, `末两帧的有画面像素：${lit.slice(-2).join('、')}`).toBeLessThan(0.1);
    }
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
