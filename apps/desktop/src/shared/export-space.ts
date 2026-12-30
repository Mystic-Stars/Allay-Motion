import { z } from 'zod';
import { AUDIO_CHANNELS, AUDIO_SAMPLE_RATE, estimateBytes, type ExportPreset } from './export';

/** 路径只来自主进程保存的授权，页面读取余量时不传路径。网页演示不写磁盘，整体为 null。 */
export const ExportSpaceSchema = z.strictObject({
  folder: z.string().nullable(),
  output: z.int().nonnegative().nullable(),
  temp: z.int().nonnegative().nullable(),
  sameVolume: z.boolean(),
});
export type ExportSpace = z.infer<typeof ExportSpaceSchema>;

export interface SpaceRequest {
  preset: ExportPreset;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  audio?: boolean;
}

/** 估计值只能用来提醒。强制阻止只看必需的文件头、确定要写出的 PCM 数据与临时 WAV。 */
export function spaceBudget(req: SpaceRequest) {
  const { preset, width, height, fps, totalFrames } = req;
  const pcm = req.audio ? Math.round(totalFrames / fps * AUDIO_SAMPLE_RATE) * AUDIO_CHANNELS * 2 : 0;
  const wav = pcm > 0 ? pcm + 44 : 0;
  const temp = preset === 'png-sequence' ? 0 : wav;
  const minOutput = preset === 'png-sequence' ? 57 * totalFrames + wav : 8 + (preset === 'prores4444' ? pcm : 0);
  const estimate = estimateBytes(preset, width, height, totalFrames).max + wav;
  return { minOutput, temp, estimate };
}

export type SpaceRisk = 'temp-full' | 'output-full' | 'low' | 'unknown' | null;

/** 接受多个串行任务时，前一项的临时文件会释放，成品会一直占着空间。 */
export function spaceRisk(space: ExportSpace | null, requests: readonly SpaceRequest[], audioConfirmed = false): SpaceRisk {
  if (!space || !requests.length) return null;
  let min = 0;
  let estimated = 0;
  let warn = false;
  for (const request of requests) {
    const { temp, estimate } = spaceBudget(request);
    const required = spaceBudget(audioConfirmed ? request : { ...request, audio: false });
    min += required.minOutput;
    estimated += estimate;
    if (space.temp !== null && space.temp < required.temp) return 'temp-full';
    if (space.output !== null && space.output < min + (space.sameVolume ? required.temp : 0)) return 'output-full';
    warn ||= (space.temp !== null && space.temp < temp) || (space.output !== null && space.output < estimated + (space.sameVolume ? temp : 0));
  }
  if (warn) return 'low';
  return (space.folder && space.output === null) || (space.temp === null && requests.some((r) => r.audio && r.preset !== 'png-sequence')) ? 'unknown' : null;
}
