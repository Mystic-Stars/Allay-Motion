// 离线生成剪辑软件导入用的同源样片，走桌面端的编码器探测、ExportJob 和 WAV 写入流程。
// 每次新建一个目录。自动回读和人工导入分别记录，任何一个格式失败都保留其他格式并返回非零退出码。
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { probeH264, TRIAL_FLAT_ERROR, TRIAL_FLAT_RATIO, TRIAL_MAX_ERROR } from '../apps/desktop/src/main/export/encoder-probe';
import { ExportJob } from '../apps/desktop/src/main/export/export-job';
import { exeName, locateFfmpeg, probeCaps } from '../apps/desktop/src/main/export/ffmpeg-locate';
import { AUDIO_SAMPLE_RATE, EXPORT_PRESETS, isMp4Preset, PRESET_EXTENSION, type ExportPreset } from '../apps/desktop/src/shared/export';
import { FFMPEG_BUILD, FFMPEG_MACOS } from './ffmpeg-build';
import { backgroundFrame, chartFrame, chartWav, COLORS, CUT, FPS, FRAMES, HEIGHT, WIDTH } from './export-review/chart';

const located = locateFfmpeg({
  override: process.env.ALLAY_FFMPEG ? resolve(process.env.ALLAY_FFMPEG) : null,
  resourcesDir: resolve(import.meta.dirname, '../resources/ffmpeg'),
  searchPath: false,
});
if (!located) throw new Error('请先备好 resources/ffmpeg 下的工具，或通过 ALLAY_FFMPEG 指定本机的 FFmpeg');
const FFMPEG = located;
const FFPROBE = join(dirname(FFMPEG), exeName('ffprobe'));

const Stream = z.object({
  codec_type: z.string(), codec_name: z.string(),
  pix_fmt: z.string().optional(), tags: z.record(z.string(), z.string()).optional(),
  width: z.number().optional(), height: z.number().optional(),
  nb_read_frames: z.string().optional(), r_frame_rate: z.string().optional(),
  color_space: z.string().optional(), color_range: z.string().optional(),
  color_primaries: z.string().optional(), color_transfer: z.string().optional(),
  sample_rate: z.string().optional(), channels: z.number().optional(),
});
const Media = z.object({
  streams: z.array(Stream),
  format: z.object({ tags: z.record(z.string(), z.string()).optional() }),
});

function readMedia(file: string, options: string[] = []) {
  const args = ['-v', 'error', ...options, '-count_frames', '-show_streams', '-show_format', '-of', 'json', file];
  return Media.parse(JSON.parse(execFileSync(FFPROBE, args, { windowsHide: true, encoding: 'utf8', timeout: 60_000 })));
}

function check(ok: boolean, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

/** 交错 16 位 PCM，检查两声道的峰值都落在白线所在帧，允许编解码尾部不足一帧的填充。 */
function pulseTime(file: string): number {
  const pcm = execFileSync(FFMPEG, ['-v', 'error', '-i', file, '-map', '0:a:0', '-f', 's16le', 'pipe:1'], { windowsHide: true, timeout: 30_000 });
  const samples = AUDIO_SAMPLE_RATE / FPS;
  check(Math.abs(pcm.length / 4 - FRAMES * samples) < samples, '音频与画面时长相差至少一帧');
  let peakMs = 0;
  for (const offset of [0, 2]) {
    let peak = 0;
    let at = -1;
    for (let pos = offset; pos < pcm.length; pos += 4) {
      const v = Math.abs(pcm.readInt16LE(pos));
      if (v > peak) {
        peak = v;
        at = (pos - offset) / 4;
      }
    }
    check(peak > 1000 && Math.floor(at / samples) === CUT, '剪辑点的脉冲缺失或错位');
    peakMs = Math.max(peakMs, at * 1000 / AUDIO_SAMPLE_RATE);
  }
  return Math.round(peakMs);
}

function verify(preset: ExportPreset, output: string): string {
  const sequence = preset === 'png-sequence';
  const video = sequence ? join(output, `${preset}_%05d.png`) : output;
  const audio = sequence ? join(output, `${preset}.wav`) : output;
  const input = sequence ? ['-framerate', String(FPS)] : [];
  const info = readMedia(video, input);
  const v = info.streams.find((s) => s.codec_type === 'video');
  const a = (sequence ? readMedia(audio) : info).streams.find((s) => s.codec_type === 'audio');
  check(v?.width === WIDTH && v.height === HEIGHT && v.nb_read_frames === String(FRAMES) && v.r_frame_rate === `${FPS}/1`, '画幅、帧数或帧率不符');
  check(a?.sample_rate === String(AUDIO_SAMPLE_RATE) && a.channels === 2, '音轨不是 48 kHz 立体声');
  if (isMp4Preset(preset)) {
    check(v.codec_name === 'h264' && v.pix_fmt === 'yuv420p' && a.codec_name === 'aac', 'MP4 编码不符');
  } else if (preset === 'webm-vp9') {
    check(v.codec_name === 'vp9' && a.codec_name === 'opus' && (v.tags?.alpha_mode ?? v.tags?.ALPHA_MODE) === '1', 'WebM 编码或透明通道标记不符');
  } else {
    check(v.codec_name === (sequence ? 'png' : 'prores') && a.codec_name === 'pcm_s16le', '图像编码或 PCM 音频不符');
  }
  if (!sequence) {
    check(v.color_range === 'tv' && [v.color_space, v.color_transfer, v.color_primaries].every((s) => s === 'bt709'), 'BT.709 标记或范围不符');
    const tags = info.format.tags;
    check((tags?.comment ?? tags?.COMMENT) === `cut_frame=${CUT}`, '未找到剪辑点标记');
  }
  if (preset === 'webm-vp9') input.push('-c:v', 'libvpx-vp9');
  const indices = [0, CUT / 2, CUT, FRAMES - 1];
  const frameBytes = WIDTH * HEIGHT * 4;
  const select = indices.map((n) => `eq(n,${n})`).join('+');
  const pixels = execFileSync(FFMPEG, ['-v', 'error', ...input, '-i', video, '-vf', `select='${select}'`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
    { windowsHide: true, timeout: 60_000, maxBuffer: frameBytes * (indices.length + 1) });
  check(pixels.length === frameBytes * indices.length, '回读时缺帧');
  const frame = (index: number) => pixels.subarray(indices.indexOf(index) * frameBytes, (indices.indexOf(index) + 1) * frameBytes);
  const opaque = isMp4Preset(preset);
  const alphaLimit = sequence ? 0 : preset === 'webm-vp9' ? 16 : 1;
  const colorLimit = sequence ? 0 : preset === 'webm-vp9' ? 6 : 4;
  for (const i of [0, FRAMES - 1]) {
    const decoded = frame(i);
    const green = preset === 'greenscreen-mp4' ? 255 : 0;
    let worst = 0;
    let over = 0;
    for (let p = 0; p < decoded.length; p += 4) {
      const error = opaque
        ? Math.max(decoded[p]!, Math.abs(decoded[p + 1]! - green), decoded[p + 2]!)
        : decoded[p + 3]!;
      if (error > TRIAL_FLAT_ERROR) over++;
      worst = Math.max(worst, error);
    }
    const limit = i === 0 ? 0 : alphaLimit;
    check(opaque ? worst <= TRIAL_MAX_ERROR && over < TRIAL_FLAT_RATIO * WIDTH * HEIGHT : worst <= limit, `第 ${i} 帧有残影，最大误差 ${worst}`);
  }

  const cut = frame(CUT);
  let minAlpha = 255;
  for (let p = 3; p < cut.length; p += 4) minAlpha = Math.min(minAlpha, cut[p]!);
  check(minAlpha >= 255 - alphaLimit, '剪辑点没有完全遮盖');
  const center = (HEIGHT / 2 * WIDTH + WIDTH / 2) * 4;
  check(cut.subarray(center, center + 3).every((value) => value >= 255 - colorLimit), '剪辑点白线缺失');
  let maxError = 0;
  for (const [i, rgb] of COLORS.entries()) {
    const p = ((i + 0.5) * HEIGHT / COLORS.length * WIDTH + WIDTH / 2) * 4;
    for (let c = 0; c < 3; c++) maxError = Math.max(maxError, Math.abs(cut[p + c]! - rgb[c]!));
  }
  check(maxError <= colorLimit, `色条中心最大误差 ${maxError} 超过 ${colorLimit}`);
  const edge = frame(CUT / 2);
  const point = (WIDTH * HEIGHT / (2 * COLORS.length) + WIDTH / 4) * 4;
  const alpha = edge[point + 3]!;
  check(Math.abs(alpha - (opaque ? 255 : 128)) <= alphaLimit, `边缘 α 异常，实测 ${alpha}`);
  if (!opaque) check(edge[point]! >= 255 - colorLimit, '白色半透明边缘发黑');
  const ms = pulseTime(audio);
  return `${v.codec_name} + ${a.codec_name} | ${maxError} | ${alpha} | ${ms} ms`;
}

async function encode(folder: string, preset: ExportPreset, encoder: string | null, background = false): Promise<string> {
  if (isMp4Preset(preset) && !encoder) throw new Error('没有可用的 H.264 编码器');
  const target = join(folder, background ? 'background.mp4' : preset === 'png-sequence' ? preset : `${preset}.${PRESET_EXTENSION[preset]}`);
  const job = new ExportJob({
    ffmpeg: FFMPEG, preset, target, tempDir: folder, width: WIDTH, height: HEIGHT, fps: FPS,
    totalFrames: FRAMES, cutFrame: CUT, audio: !background, h264Encoder: isMp4Preset(preset) ? encoder : null,
  });
  try {
    await job.start();
    if (!background) await job.writeAudio(chartWav());
    for (let i = 0; i < FRAMES; i++) await job.writeFrame(background ? backgroundFrame(i) : chartFrame(i, preset));
    return await job.finish();
  } finally {
    await job.cancel();
  }
}

/** 对底轨按帧回读中央像素，检查接缝没有提前或推后一帧。 */
function verifyBackground(file: string): void {
  const { streams } = readMedia(file);
  check(streams.length === 1 && streams[0]?.codec_name === 'h264' && streams[0]?.r_frame_rate === `${FPS}/1`, '底轨编码、帧率或音轨不符');
  const pixels = execFileSync(FFMPEG, ['-v', 'error', '-i', file, '-vf', 'crop=2:2', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'],
    { windowsHide: true, timeout: 60_000 });
  check(pixels.length === FRAMES * 16, '底轨帧数不符');
  for (let i = 0; i < FRAMES; i++) {
    const value = i < CUT ? 32 : 224;
    check(Math.abs(pixels[i * 16]! - value) <= 4, `第 ${i} 帧底轨不符`);
  }
}

const caps = await probeCaps(FFMPEG);
if (!caps.version) throw new Error('FFmpeg 无法运行');
const expected = process.platform === 'darwin' ? FFMPEG_MACOS.version : FFMPEG_BUILD.version;
const probeVersion = execFileSync(FFPROBE, ['-version'], { windowsHide: true, encoding: 'utf8', timeout: 15_000 }).split(/\r?\n/)[0]!;
const locked = caps.version.startsWith('ffmpeg version ' + expected) && probeVersion.startsWith('ffprobe version ' + expected);
const versionNote = locked ? '与仓库锁定版本一致' : `与锁定版本 ${expected} 不同，不能作为该版本的验收结果`;
if (!locked) console.warn(versionNote);
const parent = process.argv[2] ? resolve(process.argv[2]) : tmpdir();
await mkdir(parent, { recursive: true });
const folder = await mkdtemp(join(parent, 'export-review-'));
console.log(`导出样片目录  ${folder}`);
const probe = await probeH264({ ffmpeg: FFMPEG, version: caps.version, listed: caps.encoders, tempDir: folder });
let background = '在底轨放两段深浅不同的纯色，接缝对准 1 秒';
if (probe.encoder) {
  try {
    verifyBackground(await encode(folder, 'opaque-mp4', probe.encoder, true));
    background = '把无声的 background.mp4 从 0 秒放到底轨，在 1 秒处由深灰变为浅灰';
  } catch (error) {
    process.exitCode = 1;
    console.error('底轨生成或回读失败', error);
  }
}
const rows: string[] = [];
for (const preset of EXPORT_PRESETS) {
  try {
    const path = await encode(folder, preset, probe.encoder);
    const result = verify(preset, path);
    console.log(`${preset}  ${result}`);
    rows.push(`| ${basename(path)} | ${result} |`);
  } catch (error) {
    process.exitCode = 1;
    console.error(preset, error);
    rows.push(`| ${preset} | 生成或回读失败，详见终端 | — | — | — |`);
  }
}

await writeFile(join(folder, 'README.md'), `# 导入兼容性验收

## 自动回读

${caps.version}，${probeVersion}，${process.platform}-${process.arch}。${versionNote}。H.264 探测结果为 ${probe.attempts.map((a) => a.encoder + ' ' + a.result).join('、')}。

下面记录编码文件的自动回读结果。剪辑软件能否导入、合成和正确对齐声音，需要另行实测。

| 文件或序列文件夹 | 视频和音频 | 八色条中心最大误差 / 255 | 第 15 帧白边 α / 255 | 脉冲峰值时间 |
| --- | --- | ---: | ---: | ---: |
${rows.join('\n')}

## 人工检查

1. 新建 ${WIDTH}×${HEIGHT}、${FPS} fps 时间线，${background}。把每份样片单独从 0 秒放到上轨。全长 ${FRAMES} 帧，帧号从零算。
2. PNG 从 png-sequence_00000.png 按图片序列导入，指定 ${FPS} fps，同目录的 WAV 从 0 秒放入音轨。MOV、PNG、WebM 选直通透明通道。软件不识别时记录具体情况。
3. 绿幕 MP4 用纯绿抠像。成片 MP4 的透明区已铺黑，不要抠像。检查首尾底色、拖影及第 15 帧白色条的半透明边缘，看有无异常黑边、白边或绿边。
4. 第 ${CUT} 帧应遮住接缝，画面中央闪过一帧白线，同时响一声。核对音轨波形、色条颜色和帧数。记录软件版本与导入设置，保留失败现象。

| 文件 | 软件和版本 | 导入 / 帧率 | 透明或底色 / 边缘 | 颜色 / 首尾 / 剪辑点 | 声画同步 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
${EXPORT_PRESETS.map((p) => `| ${p} | 待实测 | | | | | |`).join('\n')}
`, { flag: 'wx' });
