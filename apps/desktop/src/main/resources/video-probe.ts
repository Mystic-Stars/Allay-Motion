// 只开放所支持的单文件容器。MOV 的外部数据引用保持禁用；协议白名单同时约束探测和解码。
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import { UserVideoInfoSchema } from '../../shared/videos';

const run = promisify(execFile);
export const VideoFileSchema = z.strictObject({
  formatVersion: z.literal(1), video: UserVideoInfoSchema, bytes: z.int().positive(), premultiplied: z.boolean(),
  demuxer: z.enum(['mov', 'matroska']), decoder: z.enum(['libvpx', 'libvpx-vp9']).nullable(),
  matrix: z.enum(['bt709', 'bt601', 'fcc', 'smpte240m', 'bt2020']), range: z.enum(['full', 'limited']),
});
export type VideoFile = z.infer<typeof VideoFileSchema>;

type Demuxer = VideoFile['demuxer'];
export function inputArgs(demuxer: Demuxer): string[] {
  return ['-protocol_whitelist', 'file', '-format_whitelist', demuxer, '-f', demuxer,
    ...(demuxer === 'mov' ? ['-enable_drefs', '0', '-use_absolute_path', '0'] : [])];
}

const StreamSchema = z.object({ width: z.int().positive(), height: z.int().positive(), codec_name: z.string(), pix_fmt: z.string(),
  avg_frame_rate: z.string(), r_frame_rate: z.string(), nb_read_frames: z.coerce.number().int().positive(), nb_frames: z.string().optional(),
  alpha_mode: z.string().optional(), color_space: z.string().optional(), color_range: z.string().optional(), duration: z.string().optional(), tags: z.record(z.string(), z.string()).optional(),
});
const ProbeSchema = z.object({ streams: z.tuple([StreamSchema]),
  pixel_formats: z.array(z.object({ name: z.string(), flags: z.object({ alpha: z.union([z.literal(0), z.literal(1)]) }) })),
});

function rational(text: string) {
  if (!/^\d+\/\d+$/.test(text)) return null;
  const [num, den] = text.split('/').map(Number);
  return num && den && Number.isSafeInteger(num) && Number.isSafeInteger(den) ? { num, den } : null;
}

export async function probeVideo(ffprobe: string, path: string, demuxer: Demuxer, signal: AbortSignal) {
  const { stdout, stderr } = await run(ffprobe, ['-v', 'error', ...inputArgs(demuxer), '-select_streams', 'V:0', '-count_frames',
    '-show_pixel_formats', '-show_entries', 'stream=width,height,codec_name,pix_fmt,avg_frame_rate,r_frame_rate,nb_frames,nb_read_frames,color_range,color_space,alpha_mode,duration:stream_tags=alpha_mode,ALPHA_MODE,duration,DURATION:pixel_format=name:pixel_format_flags=alpha',
    '-of', 'json', '-i', path], { windowsHide: true, maxBuffer: 1024 * 1024, timeout: 600_000, signal });
  if (stderr.trim()) throw new Error('视频解码出错');
  return parseVideoProbe(JSON.parse(stdout), demuxer);
}

export function parseVideoProbe(raw: unknown, demuxer: Demuxer) {
  const { streams: [s], pixel_formats } = ProbeSchema.parse(raw);
  const fps = rational(s.avg_frame_rate) ?? rational(s.r_frame_rate);
  const pixel = pixel_formats.find((p) => p.name === s.pix_fmt);
  if (!fps || !pixel || (s.nb_frames && s.nb_frames !== 'N/A' && Number(s.nb_frames) !== s.nb_read_frames)) throw new Error('视频元数据不完整');
  const taggedAlpha = s.alpha_mode === 'straight' || s.alpha_mode === 'premultiplied'
    || Object.entries(s.tags ?? {}).some(([key, value]) => key.toLowerCase() === 'alpha_mode' && value === '1');
  const decoder = taggedAlpha && s.codec_name === 'vp9' ? 'libvpx-vp9' : taggedAlpha && s.codec_name === 'vp8' ? 'libvpx' : null;
  const matrix = s.color_space === 'smpte170m' || s.color_space === 'bt470bg' ? 'bt601' : s.color_space === 'bt2020nc' ? 'bt2020'
    : s.color_space === 'fcc' || s.color_space === 'smpte240m' ? s.color_space : 'bt709';
  const fullDefault = /^(?:yuvj|rgb|bgr|gbr|pal|gray|ya)/.test(s.pix_fmt) || ['argb', 'abgr'].includes(s.pix_fmt);
  const range = s.color_range === 'pc' || (s.color_range !== 'tv' && fullDefault) ? 'full' : 'limited';
  // Matroska 常把视频轨时长写成 DURATION 标签；容器时长可能包含更长的音轨。
  const tag = Object.entries(s.tags ?? {}).find(([key]) => key.toLowerCase() === 'duration')?.[1];
  const clock = tag && /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(tag);
  const trackDuration = clock ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]) : 0;
  const duration = Number(s.duration) > 0 ? Number(s.duration) : trackDuration || s.nb_read_frames * fps.den / fps.num;
  return { demuxer, decoder, matrix, range, premultiplied: s.alpha_mode === 'premultiplied', metadata: { width: s.width, height: s.height, frameCount: s.nb_read_frames, fps,
    duration, hasAlpha: taggedAlpha || pixel.flags.alpha === 1 } } as const;
}
