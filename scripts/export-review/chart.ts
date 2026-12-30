// 只用整数帧号生成测试信号。色条里不放纯绿，方便拿同一张图检查色度抠像。
import { encodeWav } from '../../apps/desktop/src/renderer/audio/wav';
import { AUDIO_SAMPLE_RATE, DEFAULT_KEY_COLOR, opaqueBackground, type ExportPreset } from '../../apps/desktop/src/shared/export';
import { frameCount } from '../../packages/engine/src/frames';

export const WIDTH = 1280;
export const HEIGHT = 720;
export const FPS = 30;
export const CUT = FPS;
export const FRAMES = frameCount(2, FPS);
export const COLORS = [
  [255, 255, 255], [255, 0, 0], [255, 128, 0], [255, 255, 0],
  [0, 255, 255], [0, 0, 255], [255, 0, 255], [128, 128, 128],
] as const;

/** 底轨在剪辑点从深灰切到浅灰，不添加音轨，避免重复听到脉冲。 */
export function backgroundFrame(index: number): Uint8Array {
  const value = index < CUT ? 32 : 224;
  return Buffer.alloc(WIDTH * HEIGHT * 4, Buffer.from([value, value, value, 255]));
}

function linear(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function srgb(c: number): number {
  return Math.round(255 * (c < 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
}

/** 两侧各有 64 像素的半透明过渡，正中间的白线只在剪辑点闪一帧。 */
export function chartFrame(index: number, preset: ExportPreset): Uint8Array {
  const key = opaqueBackground(preset, DEFAULT_KEY_COLOR)?.key;
  const result = new Uint8Array(WIDTH * HEIGHT * 4);
  const extent = (WIDTH / 2 + 64) * (1 - Math.abs(index - CUT) / CUT);
  const background = [1, 3, 5].map((i) => key ? linear(Number.parseInt(key.slice(i, i + 2), 16)) : 0);
  // 只算一次每个色块的第一行，用其余行复制它。透明导出保留直通颜色，MP4 与引擎一样在线性空间合成。
  const rows = HEIGHT / COLORS.length;
  for (const [bar, rgb] of COLORS.entries()) {
    const y = bar * rows;
    const row = result.subarray(y * WIDTH * 4, (y + 1) * WIDTH * 4);
    for (let x = 0; x < WIDTH; x++) {
      const alpha = Math.max(0, Math.min(1, (extent - Math.abs(x - WIDTH / 2)) / 64));
      for (let c = 0; c < 3; c++) {
        const v = rgb[c]!;
        row[4 * x + c] = key ? srgb(linear(v) * alpha + background[c]! * (1 - alpha)) : alpha === 0 ? 0 : v;
      }
      row[4 * x + 3] = key ? 255 : Math.round(alpha * 255);
    }
    for (let n = 1; n < rows; n++) result.set(row, (y + n) * WIDTH * 4);
  }
  if (index === CUT) result.fill(255, (HEIGHT / 2 - 8) * WIDTH * 4, (HEIGHT / 2 + 8) * WIDTH * 4);
  return result;
}

/** 剪辑点起一帧长的检测脉冲，起落各加短包络。视频首末帧都计入音频长度。 */
export function chartWav(): Uint8Array {
  const samples = AUDIO_SAMPLE_RATE / FPS;
  const pulse = new Float32Array(FRAMES * samples);
  for (let i = 0; i < samples; i++) {
    pulse[CUT * samples + i] = 0.35 * Math.sin(2 * Math.PI * 1200 * i / AUDIO_SAMPLE_RATE) * Math.sin(Math.PI * i / samples) ** 2;
  }
  return encodeWav([pulse, pulse], AUDIO_SAMPLE_RATE);
}
