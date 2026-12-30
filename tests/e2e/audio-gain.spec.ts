// T-ANIM-AUDIO-8：真实编辑器窗口、预览 Worker、导出 Worker 及 PNG 序列的 WAV 回读。
// 音源是测试生成的恒定电平，便于直接验收每个时刻的相乘包络。测试窗口已静音，不会外放。
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { encodeWav } from '../../apps/desktop/src/renderer/audio/wav';
import { packMcmeta, solidPng, writeFiles } from '../unit/helpers/resource-fixtures';
import { archiveShot, launchApp, layoutSettled, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

function fixtures(dir: string) {
  const path = join(dir, 'gain-pack');
  const voice = new Float32Array(72000).fill(0.25);
  const blast = new Float32Array(12000).fill(0.25);
  writeFiles(path, {
    'pack.mcmeta': packMcmeta('gain'),
    'assets/minecraft/sounds.json': JSON.stringify({
      'test.voice': { sounds: ['test/voice'] },
      'entity.generic.explode': { sounds: ['test/blast'] },
    }),
    'assets/minecraft/sounds/test/voice.wav': encodeWav([voice, voice], 48000),
    'assets/minecraft/sounds/test/blast.wav': encodeWav([blast, blast], 48000),
    'assets/minecraft/textures/particle/test.png': solidPng('#FFDD77'),
  });
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({
    formatVersion: 1, ui: { onboardingCompleted: true, language: 'zh-CN' },
    resources: { vanilla: { consent: false, enabled: true, dir: null }, packs: [
      { id: 'folder:6b6b6b6b-0000-4000-8000-000000000094', source: { kind: 'folder', path }, name: 'gain', enabled: true },
    ] },
  }));
}

async function run(page: Page, id: string, input?: unknown): Promise<unknown> {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(id + ' ' + result.message);
  return result.output;
}

test('T-ANIM-AUDIO-8 音量关键帧与爆炸声：曲线编辑、撤销、真实预览调度、导出 WAV 回读', async () => {
  test.setTimeout(120000);
  const dir = makeUserDataDir();
  const target = join(dir, 'output');
  mkdirSync(target);
  fixtures(dir);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: target, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  const ready = () => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30000 });
  const cues = () => page.evaluate(() => window.__allayTest!.audioCues());
  const seek = (t: number) => page.evaluate((at) => window.__allayTest!.setTime(at), t);
  try {
    await ready();
    await run(page, 'animNew', { name: 'Audio', blank: true, duration: 2.5, output: { width: 256, height: 144, fps: 24 } });
    const fx = await run(page, 'animAddLayer', { type: 'fx', fx: 'explosion' });
    expect(typeof fx).toBe('string');
    expect(await run(page, 'animUpdateLayer', { layer: fx, fields: { from: 2, texture: 'minecraft:particle/test' } })).toBe(true);
    expect(await run(page, 'animSetPropValues', { layer: fx, values: { z: -5120 } })).toBe(true);
    const voice = await run(page, 'animAddSound', { sound: 'minecraft:test.voice', at: 0 });
    expect(await run(page, 'animUpdateSound', { id: voice, patch: { fadeIn: 1 } })).toBe(true);
    await ready();
    await layoutSettled(page);
    await expect(page.getByTestId('audio-waveform')).toBeVisible();

    // 第 0 秒 100%，第 1 秒 0%。另一条线性淡入在第 1 秒达到 100%。
    await seek(0);
    await page.getByTestId('audio-gain-open').click();
    await page.getByTestId('audio-gain-toggle-key').click();
    await expect(page.getByTestId('audio-gain-point')).toHaveCount(1);
    await seek(1);
    const input = page.getByTestId('audio-gain-value').getByRole('textbox', { name: '音量倍率' });
    await input.focus();
    await input.fill('0');
    await input.press('Enter');
    const keys = [{ t: 0, v: 1 }, { t: 1, v: 0 }];
    await expect.poll(async () => (await cues())[0]?.gainKeys).toEqual(keys);
    await page.getByTestId('audio-gain-point').nth(1).press('ArrowUp');
    await expect.poll(async () => (await cues())[0]?.gainKeys?.[1]?.v).toBeCloseTo(0.01);
    await run(page, 'undo');
    await expect.poll(async () => (await cues())[0]?.gainKeys).toEqual(keys);
    await archiveShot(page, test.info().outputPath('audio-keys.png'));

    // 正交舞台中心距爆点 5120 / 160 = 32 格，听距 64 格，声像居中，剩一半音量。
    await page.locator(`[data-testid="anim-layer"][data-layer="${fx}"]`).click();
    await page.getByTestId('audio-blast-open').click();
    await expect(page.getByTestId('audio-blast-result')).toContainText('32.00');
    await expect(page.getByTestId('audio-blast-bake')).toBeEnabled();
    await archiveShot(page, test.info().outputPath('audio-blast.png'));
    await page.getByTestId('audio-blast-bake').click();
    await ready();
    await expect.poll(cues).toMatchObject([
      { at: 0, sound: 'minecraft:test.voice', gainKeys: keys },
      { at: 2, sound: 'minecraft:entity.generic.explode', gain: 0.5, pan: 0 },
    ]);
    await seek(0.5);
    await page.getByTestId('transport-play').click();
    await expect.poll(() => page.evaluate(() => window.__allayTest!.audioState().scheduled)).toBe(2);
    await page.getByTestId('transport-play').click();
    await ready();
    const mix = await page.evaluate(() => window.__allayTest!.mixTwice(61, 24));
    expect(mix.missing).toEqual([]);
    expect(mix.hashes[0]).not.toBeNull();
    expect(mix.hashes[0]).toEqual(mix.hashes[1]);

    const { taskId } = await run(page, 'exportTask.start', { fileName: 'audio-gain', preset: 'png-sequence', quality: 'draft', resume: false }) as { taskId: string };
    const status = async () => await run(page, 'exportTask.get', { taskId }) as { status: string; result?: { path: string }; error?: unknown };
    await expect.poll(async () => (await status()).status, { timeout: 60000 }).toMatch(/^(done|failed|canceled)$/);
    const task = await status();
    expect(task, JSON.stringify(task.error)).toMatchObject({ status: 'done', result: { frames: 61, audio: true, missingSounds: 0 } });
    const files = readdirSync(task.result!.path).filter((name) => name.endsWith('.wav'));
    expect(files).toHaveLength(1);
    const wav = readFileSync(join(task.result!.path, files[0]!));
    expect(createHash('sha256').update(wav).digest('hex')).toBe(mix.hashes[0]);
    expect(wav.readUInt16LE(22)).toBe(2);
    expect(wav.readUInt32LE(24)).toBe(48000);
    expect(wav.readUInt32LE(40)).toBe(61 * 2000 * 4);
    for (const [time, expected] of [[0.25, 1536], [0.5, 2048], [0.75, 1536], [1.25, 0], [1.8, 0], [2.1, 4096]] as const) {
      for (const channel of [0, 1]) {
        const sample = wav.readInt16LE(44 + Math.round(time * 48000) * 4 + channel * 2);
        expect(Math.abs(sample - expected), `t=${time}, channel=${channel}`).toBeLessThanOrEqual(3);
      }
    }
    expect(await page.evaluate(() => window.__allayTest!.missingKeys().filter((key) => key.startsWith('audioEdit.')))).toEqual([]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
