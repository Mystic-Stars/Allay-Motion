// 在固定的 FFmpeg 上实际编码、入库、迁移并回读，不让常规工程测试依赖外部工具。
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { FileGrants } from '../../apps/desktop/src/main/file-grants';
import { ProjectArchive } from '../../apps/desktop/src/main/project/archive';
import { ProjectImageLinks } from '../../apps/desktop/src/main/project/image-links';
import { UserFontStore } from '../../apps/desktop/src/main/resources/fonts';
import { UserModelStore } from '../../apps/desktop/src/main/resources/models';
import { UserSkinStore } from '../../apps/desktop/src/main/resources/skins';
import { UserStructureStore } from '../../apps/desktop/src/main/resources/structures';
import { UserVideoStore } from '../../apps/desktop/src/main/resources/videos';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { ProjectDataSchema } from '../../apps/desktop/src/shared/project';
import { FFMPEG, removeDir, tempDir } from './ffmpeg';

function host(userDataDir: string, path: string) {
  const grants = new FileGrants();
  const videos = new UserVideoStore(userDataDir, () => FFMPEG);
  const service = new ProjectArchive({
    userDataDir, appVersion: '1.0.0', videos, grants, images: new ProjectImageLinks(userDataDir, grants),
    models: new UserModelStore(userDataDir), structures: new UserStructureStore(userDataDir),
    fonts: new UserFontStore(userDataDir), skins: new UserSkinStore(userDataDir),
    templates: { read: async () => null, archiveHash: async () => null },
    resources: {
      archiveStack: async () => [],
      importSounds: async () => { throw new Error('本例只有视频'); },
      removeImportedSound: async () => { throw new Error('本例只有视频'); },
    },
    choose: async () => path, save: async () => path,
  });
  return { videos, service };
}

it.each([['mov', 'png', 'rgba'], ['mkv', 'ffv1', 'bgra']])('T-ARC-PACK-14 %s 两帧透明视频跨库迁移后逐字节相同，播放参数保留', async (ext, encoder, pixelFormat) => {
  const root = tempDir();
  const source = join(root, 'fixture.' + ext);
  const path = join(root, 'portable.allaypack');
  const a = host(join(root, 'src'), path);
  const b = host(join(root, 'dest'), path);
  try {
    const input = Buffer.concat([Buffer.alloc(32 * 32 * 4, Buffer.from([210, 13, 24, 128])), Buffer.alloc(32 * 32 * 4, Buffer.from([31, 143, 220, 61]))]);
    const output = spawnSync(FFMPEG, ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '32x32', '-r', '24',
      '-i', 'pipe:0', '-threads', '1', '-c:v', encoder!, '-pix_fmt', pixelFormat!, source], { windowsHide: true, input });
    expect(output.status, output.stderr?.toString()).toBe(0);
    const imported = await a.videos.importFile(source);
    if (!('video' in imported)) throw new Error(JSON.stringify(imported));
    const id = imported.video.id;
    const video = { id, loop: true, offset: 0.001, speed: -1 };
    const data = ProjectDataSchema.parse({
      name: 'Video', template: { id: 'user.test.animation', version: '0.0.0' }, params: {}, resourceHint: [],
      output: { width: 640, height: 360, fps: 24 }, export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180 },
      preview: { background: 'checker' }, animation: { ...newAnimationDoc('Demo'), layers: [{ id: 'shot', name: 'shot', type: 'image', image: '', props: {}, video }] },
    });
    const review = await a.service.run({ action: 'review', data, locale: 'en' });
    if (review.status !== 'review') throw new Error(JSON.stringify(review));
    expect(await a.service.run({ action: 'save', token: review.report.token, include: [0], authorized: true })).toMatchObject({ status: 'saved' });
    const check = await b.service.run({ action: 'choose' });
    if (check.status !== 'review') throw new Error(JSON.stringify(check));
    expect(await b.service.run({ action: 'restore', token: check.report.token })).toMatchObject({
      status: 'restored', data: { animation: { layers: [{ video }] } }, count: 1,
    });
    const restored = await b.videos.archiveSource(id);
    expect(restored?.name).toBe('fixture.' + ext);
    expect(await readFile(restored!.path)).toEqual(await readFile(source));
    const repeated = await b.service.run({ action: 'choose' });
    if (repeated.status !== 'review') throw new Error(JSON.stringify(repeated));
    expect(repeated.report.media[0]?.state).toBe('local');
    expect(await b.service.run({ action: 'restore', token: repeated.report.token })).toMatchObject({ status: 'restored', count: 0 });
    for (let i = 0; i < 2; i++) {
      const before = await a.videos.frame(id, i, 32);
      const after = await b.videos.frame(id, i, 32);
      expect(Buffer.from(before.rgba).equals(Buffer.from(after.rgba))).toBe(true);
      expect([...after.rgba.slice(0, 4)]).toEqual([...input.subarray(i * 4096, i * 4096 + 4)]);
    }
  } finally {
    await Promise.all([a.videos.close(), b.videos.close()]);
    removeDir(root);
  }
});
