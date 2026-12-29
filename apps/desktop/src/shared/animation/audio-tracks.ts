// 音频轨和剪辑。只改动画文档，解码与波形属于宿主，不随工程保存。
import { z } from 'zod';
import { round } from './edit';
import { nextSoundId, type SoundPatch } from './params';
import { addMarker } from './markers';
import { docDuration } from './resolve';
import {
  AudioTrackSchema, MAX_ANIMATION_DURATION, MAX_ANIMATION_MARKERS, MAX_AUDIO_TRACKS, MAX_SOUNDS,
  type AnimationDoc, type AnimSound, type AudioTrack,
} from './schema';

export const TrackNumber = z.int().min(1).max(MAX_AUDIO_TRACKS);
export const TrackChangeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('add') }),
  z.strictObject({ kind: z.literal('remove'), track: TrackNumber }),
  z.strictObject({ kind: z.literal('update'), track: TrackNumber, patch: AudioTrackSchema.extend({ name: z.string().trim().max(60).optional() }) }),
]);

export function trackCount(doc: Pick<AnimationDoc, 'sounds' | 'audioTracks'>): number {
  return Math.max(1, doc.audioTracks?.length ?? 0, ...doc.sounds.map((s) => s.track ?? 1));
}

/** 不删除有片段的轨道。删空轨时后面的设置和片段一起向前挪一个编号。 */
export function changeAudioTrack(doc: AnimationDoc, change: z.infer<typeof TrackChangeSchema>): AnimationDoc | null {
  const n = trackCount(doc);
  const tracks = Array.from({ length: n }, (_, i) => doc.audioTracks?.[i] ?? {});
  if (change.kind === 'add') return n < MAX_AUDIO_TRACKS ? { ...doc, audioTracks: [...tracks, {}] } : null;
  const { track } = change;
  if (track > n || track < 1) return null;
  if (change.kind === 'remove') {
    if (n === 1 || doc.sounds.some((s) => (s.track ?? 1) === track)) return null;
    tracks.splice(track - 1, 1);
    const sounds = doc.sounds.map((s) => s.track && s.track > track ? { ...s, track: s.track - 1 } : s);
    return { ...doc, sounds, audioTracks: tracks };
  }
  const next: AudioTrack = { ...tracks[track - 1], ...change.patch };
  if (!next.name) delete next.name;
  if (!next.solo) delete next.solo;
  if (!next.muted) delete next.muted;
  if (next.gain === 1) delete next.gain;
  tracks[track - 1] = next;
  return { ...doc, audioTracks: tracks };
}

/** 一次选多个本机文件时按顺序排在同一轨。时间不够的保留在音效库里，不挤在片尾一起响。 */
export const InsertSoundsSchema = z.strictObject({
  track: TrackNumber,
  at: z.number().min(0).max(MAX_ANIMATION_DURATION),
  files: z.array(z.strictObject({ sound: z.string().min(1).max(256), seconds: z.number().positive() })).min(1).max(MAX_SOUNDS),
});
export function insertSounds(doc: AnimationDoc, { track, at, files }: z.infer<typeof InsertSoundsSchema>) {
  const next = { ...doc, sounds: [...doc.sounds] };
  const ids: string[] = [];
  const end = docDuration(doc);
  let t = at;
  for (const file of files) {
    if (t >= end || next.sounds.length >= MAX_SOUNDS) break;
    const id = nextSoundId(next);
    next.sounds.push({ id, at: t, sound: file.sound, gain: 1, track });
    ids.push(id);
    t += file.seconds;
  }
  next.sounds.sort((a, b) => a.at - b.at);
  return { doc: next, ids };
}

/** 左边手柄保持末尾在原位，并按实际速率移动源入点。右边手柄只改播放时长。 */
export function trimSound(
  s: AnimSound, side: 'in' | 'out', to: number, sourceSeconds: number, rate: number, timelineEnd: number,
): SoundPatch | null {
  if (!(rate > 0) || !(sourceSeconds > 0)) return null;
  const offset = s.offset ?? 0;
  const natural = Math.max(0, sourceSeconds - offset) / rate;
  const duration = Math.min(natural, s.duration ?? natural);
  if (!(duration > 0)) return null;
  const min = Math.min(duration, 0.001);
  if (side === 'out') {
    const length = Math.min(natural, timelineEnd - s.at, Math.max(min, to - s.at));
    if (length < min) return null;
    return { duration: length >= natural - 1e-7 ? null : Math.max(min, round(length, 6)) };
  }
  const lower = Math.max(0, s.at - offset / rate);
  const upper = Math.min(s.at + duration - min, timelineEnd - min);
  if (upper < lower) return null;
  const at = Math.max(lower, Math.min(upper, round(to, 6)));
  const dt = at - s.at;
  const nextOffset = Math.max(0, round(offset + dt * rate, 6));
  return {
    at,
    offset: nextOffset || null,
    // 左裁只改变片段参考点。保留入点以外的键，用户把手柄拉回去就能恢复。
    ...(s.gainKeys && { gainKeys: s.gainKeys.map((key) => ({ ...key, t: key.t - dt })) }),
    ...(s.duration !== undefined && { duration: Math.min(MAX_ANIMATION_DURATION, Math.max(min, round(duration - dt, 6))) }),
  };
}

export const BeatMarkersSchema = z.strictObject({
  times: z.array(z.number().min(0).max(MAX_ANIMATION_DURATION)).min(1).max(MAX_ANIMATION_MARKERS),
  label: z.string().trim().min(1).max(40),
});

/** 已有的标记（包括用户的剪辑提示）一律保留。空间不足时整批拒绝，供界面预先说明。 */
export function addBeatMarkers(doc: AnimationDoc, { times, label }: z.infer<typeof BeatMarkersSchema>): AnimationDoc | null {
  const end = docDuration(doc);
  let next = doc;
  for (const [i, time] of times.entries()) {
    if (time < 0 || time > end) return null;
    const result = addMarker(next, time, `${label} ${i + 1}`);
    if (result.doc === next) continue;
    if ((result.doc.markers?.length ?? 0) > MAX_ANIMATION_MARKERS) return null;
    next = result.doc;
  }
  return next;
}
