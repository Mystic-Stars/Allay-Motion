// 渲染进程会同时发来几帧（exportRunner.ts 的 WRITES_IN_FLIGHT）：主进程的导出任务要按到达顺序写，
// 取消时排队的写都要有结果、不留临时文件。用固定的 FFmpeg 构建，和 export-m7.test.ts 相同。
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ExportJob } from '../../apps/desktop/src/main/export/export-job';
import { FFMPEG, H, W, decodeFrame, processAlive, removeDir, tempDir } from './ffmpeg';

let dir: string;
beforeEach(() => {
  dir = tempDir();
});
afterEach(() => removeDir(dir));

const TOTAL = 12;
const solid = (i: number) => new Uint8Array(W * H * 4).fill(255).map((_, k) => (k % 4 === 3 ? 255 : 10 + i * 20));
const job = () => new ExportJob({ ffmpeg: FFMPEG, preset: 'png-sequence', width: W, height: H, fps: 30, totalFrames: TOTAL, cutFrame: null, target: join(dir, 'seq'), h264Encoder: null });

describe('T-EXP-PIPE 同时发来的几帧', () => {
  it('不等前一帧写完就发下一帧，文件里的顺序和内容不变', async () => {
    const j = job();
    await j.start();
    await Promise.all(Array.from({ length: TOTAL }, (_, i) => j.writeFrame(solid(i))));
    const out = await j.finish();
    const files = readdirSync(out).sort();
    expect(files).toHaveLength(TOTAL);
    for (let i = 0; i < TOTAL; i++) expect(decodeFrame(join(out, files[i]!), 'rgba')[0], files[i]).toBe(10 + i * 20);
  });

  it('取消时还在排队的写都会结束，不留 .partial 和 FFmpeg 进程', async () => {
    const j = job();
    await j.start();
    const pid = j.pid!;
    const writes = Array.from({ length: TOTAL - 1 }, (_, i) => j.writeFrame(solid(i)).then(() => 'ok', () => 'rejected'));
    await j.cancel();
    expect(await Promise.all(writes)).toEqual(Array.from({ length: TOTAL - 1 }, () => 'rejected'));
    expect(processAlive(pid)).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });
});
