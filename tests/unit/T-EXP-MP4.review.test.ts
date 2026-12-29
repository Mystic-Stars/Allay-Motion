import { describe, expect, it } from 'vitest';
import { AUDIO_SAMPLE_RATE, EXPORT_PRESETS, PRESET_EXTENSION, readWavInfo } from '../../apps/desktop/src/shared/export';
import { PRESET_KEY, presetState } from '../../apps/desktop/src/renderer/features/export/exportInfo';
import { buildInfo } from '../../apps/desktop/src/main/export/ffmpeg-locate';
import zh from '../../apps/desktop/src/renderer/i18n/locales/zh-CN.json';
import en from '../../apps/desktop/src/renderer/i18n/locales/en.json';
import { SITE_EXPORT_FORMATS } from '../../apps/website/src/site/links';
import siteZh from '../../apps/website/src/site/locales/zh-CN.json';
import siteEn from '../../apps/website/src/site/locales/en.json';
import { backgroundFrame, chartFrame, chartWav, CUT, FPS, FRAMES, HEIGHT, WIDTH } from '../../scripts/export-review/chart';

describe('T-EXP-MP4 导出验收样片', () => {
  it('透明首尾、半透明白边、纯色底与剪辑点各自正确，图像可按帧号重复生成', () => {
    const point = (45 * WIDTH + WIDTH / 4) * 4;
    const sample = (frame: Uint8Array, at: number) => [...frame.subarray(at, at + 4)];
    const edge = chartFrame(CUT / 2, 'png-sequence');
    expect(sample(edge, point)).toEqual([255, 255, 255, 128]);
    expect(sample(chartFrame(CUT / 2, 'opaque-mp4'), point)).toEqual([188, 188, 188, 255]);
    expect(sample(chartFrame(CUT / 2, 'greenscreen-mp4'), point)).toEqual([188, 255, 188, 255]);
    for (const i of [0, FRAMES - 1]) {
      expect(sample(chartFrame(i, 'prores4444'), point)[3]).toBe(0);
      expect(sample(chartFrame(i, 'greenscreen-mp4'), point)).toEqual([0, 255, 0, 255]);
      expect(sample(chartFrame(i, 'opaque-mp4'), point)).toEqual([0, 0, 0, 255]);
    }
    const cut = chartFrame(CUT, 'webm-vp9');
    const center = (HEIGHT / 2 * WIDTH + WIDTH / 2) * 4;
    expect(sample(cut, center)).toEqual([255, 255, 255, 255]);
    expect(sample(chartFrame(CUT - 1, 'webm-vp9'), center)).not.toEqual([255, 255, 255, 255]);
    expect(sample(cut, 0)[3]).toBe(255);
    expect(sample(cut, cut.length - 4)[3]).toBe(255);
    expect(sample(backgroundFrame(CUT - 1), center)).toEqual([32, 32, 32, 255]);
    expect(sample(backgroundFrame(CUT), center)).toEqual([224, 224, 224, 255]);
    expect(Buffer.compare(edge, chartFrame(CUT / 2, 'png-sequence'))).toBe(0);
  });

  it('脉冲只落在剪辑点一帧，声明的声道、采样率和长度与画面匹配', () => {
    const wav = chartWav();
    const bytesPerFrame = AUDIO_SAMPLE_RATE / FPS * 4;
    expect(readWavInfo(wav)).toEqual({ channels: 2, sampleRate: 48_000, bitsPerSample: 16, dataBytes: FRAMES * bytesPerFrame });
    const before = 44 + CUT * bytesPerFrame;
    expect(wav.subarray(44, before).some(Boolean)).toBe(false);
    expect(wav.subarray(before, before + bytesPerFrame).some(Boolean)).toBe(true);
    expect(wav.subarray(before + bytesPerFrame).some(Boolean)).toBe(false);
  });

  it('两个 MP4 待探测时都显示检查中，透明预设可用', () => {
    const info = buildInfo({ available: true, version: 'test', encoders: new Set(['png', 'h264_nvenc']) }, null);
    expect(presetState(info, true, 'opaque-mp4')).toBe('checking');
    expect(presetState(info, true, 'greenscreen-mp4')).toBe('checking');
    expect(presetState(info, true, 'png-sequence')).toBe('ok');
  });

  it('官网和桌面版两种语言里的预设名称、说明和扩展名与编码器一致', () => {
    expect(SITE_EXPORT_FORMATS.map((f) => f.id)).toEqual(EXPORT_PRESETS);
    for (const { id, key, ext } of SITE_EXPORT_FORMATS) {
      expect(PRESET_KEY[id]).toBe(key);
      expect('.' + PRESET_EXTENSION[id]).toBe(ext);
      for (const locale of [zh, en]) {
        expect(locale.export.presets[key]).toBeTruthy();
        expect(locale.export.presetDesc[key]).toBeTruthy();
        expect(locale.export.presetFor[key]).toBeTruthy();
      }
      for (const locale of [siteZh, siteEn]) {
        expect(locale.features.formats.names[key]).toBeTruthy();
        expect(locale.features.formats.apps[key]).toBeTruthy();
      }
    }
  });
});
