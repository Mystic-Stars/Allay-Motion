// 应用里的音频（docs/05-export.md 5.5、06-ui-design.md 6.4、6.5）：
// - 音效库：按音效名经 IPC 从资源栈取文件（.ogg 优先，其次 .wav），资源栈一变就清空；
// - 预览播放：跟着 transportStore 走。长音频从素材偏移处接着放；暂停、拖动、跳转、循环回到开头时
//   立刻停掉正在响的声音再重新调度，不叠音、不拖到下一轮；静音时不调度；
// - 试听（SoundField 的按钮）；
// - 缺失的音效：静音并给一条提示（不报错），同一组缺失在同一个资源栈下只提示一次。
// 时间轴的时钟仍是界面的 rAF（TransportBar），声音按 AudioContext 的时钟排；两者偏离超过容差就重新调度。
import type { AudioCue } from '@allay/template-sdk';
import i18next from 'i18next';
import { create } from 'zustand';
import { notify } from '../stores/noticeStore';
import { usePreviewStore } from '../stores/previewStore';
import { currentStamp, useResourceStore } from '../stores/resourceStore';
import { useTransportStore } from '../stores/transportStore';
import { useUiStore } from '../stores/uiStore';
import { scheduleCues } from './schedule';
import { MIX_SAMPLE_RATE } from './sound-bank';
import { soundFileStates, useSoundLibraryStore } from './sound-library';
import { soundBank } from './sound-files';

export { soundBank };

/** 短音效的按钮可连续试听多个变体，长录音的按钮要能中途停止。 */
export const useLongAudition = create<{ id: string | null }>(() => ({ id: null }));

const notifiedMissing = new Set<string>();

let bankStamp = currentStamp();
useResourceStore.subscribe((s) => {
  const stamp = s.state?.stamp ?? '';
  if (stamp !== bankStamp) {
    bankStamp = stamp;
    soundBank.clear();
    notifiedMissing.clear();
  }
});

function soundName(id: string): string {
  const name = useSoundLibraryStore.getState().events.find((item) => item.id === id)?.names;
  if (name) return (i18next.language.startsWith('zh') ? name['zh-CN'] : name.en) ?? name.en ?? id;
  // 只有常用的音效有译名，其余显示 id
  const key = `editor.sound.names.${id.replace(/[:.]/g, '_')}`;
  return i18next.exists(key) ? i18next.t(key) : id;
}

/**
 * 放不出声的音效：给一条提示（同一组在同一个资源栈下只提示一次）。
 * forCues 为真时（预览播放、导出）同时记进 previewStore，给测试和以后的界面看。
 * notFetched 是其中“下载缓存的索引里有、只是还没取回”的那些：它们不是找不到，提示里说明怎么取回
 * （试听或导出前确认，decisions.md M6b；这里只提示，不联网）。
 * quiet：只记不提示。点选模板后自动播的那一遍用它，否则没有原版音效时每点一个模板都弹一条；用户自己按播放时照常提示。
 */
export function reportMissingSounds(missing: readonly string[], forCues = true, notFetched: readonly string[] = [], quiet = false, undecodable: readonly string[] = []): void {
  if (forCues) usePreviewStore.getState().setAudioMissing(missing);
  if (missing.length === 0 || quiet) return;
  const key = `${bankStamp}|${[...missing].sort().join(',')}|${[...notFetched].sort().join(',')}|${[...undecodable].sort().join(',')}`;
  if (notifiedMissing.has(key)) return;
  notifiedMissing.add(key);
  const names = (ids: readonly string[]) => ids.slice(0, 4).map(soundName).join(i18next.t('templates.listSeparator'));
  const remote = missing.filter((id) => notFetched.includes(id) && !undecodable.includes(id));
  const gone = missing.filter((id) => !notFetched.includes(id) && !undecodable.includes(id));
  const messages: string[] = [];
  if (undecodable.length) messages.push(i18next.t('audioEdit.undecodable', { count: undecodable.length, list: names(undecodable) }));
  if (gone.length) messages.push(i18next.t('audio.missing', { count: gone.length, list: names(gone) }));
  if (remote.length) messages.push(i18next.t('audio.notFetched', { count: remote.length, list: names(remote) }));
  notify(undecodable.length ? 'error' : 'info', messages.join(' '));
}

/** missing 里哪些事件只是“还没取回”：它选定的变体文件在下载缓存的索引里（状态 remote）。只查状态，不取回 */
async function notFetchedEvents(cues: readonly AudioCue[], missing: readonly string[]): Promise<string[]> {
  const candidates = cues.filter((c) => missing.includes(c.sound) && c.variant);
  if (candidates.length === 0) return [];
  const states = await soundFileStates(candidates.map((c) => c.variant!.file), false);
  return missing.filter((id) => candidates.some((c) => c.sound === id && states[c.variant!.file] === 'remote'));
}

/** 预览播放和试听共用的实时上下文（第一次需要时才建，48 kHz：与离线混音同一个采样率） */
let ctx: AudioContext | null = null;
function context(): AudioContext {
  ctx ??= new AudioContext({ sampleRate: MIX_SAMPLE_RATE, latencyHint: 'interactive' });
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

interface Session {
  gain: GainNode;
  sources: AudioBufferSourceNode[];
  /** 时间轴时刻 from 对应上下文时刻 startAt */
  from: number;
  startAt: number;
}

/** 时间轴与声音的时钟偏离超过这个值（秒）就当作跳转，重新调度 */
const DRIFT_TOLERANCE = 0.2;
/** 停止时的淡出（避免爆音），秒 */
const STOP_FADE = 0.008;

class PreviewAudio {
  private session: Session | null = null;
  /** 每次开始或停止加一：异步准备完时据此判断是否已经过时 */
  private token = 0;
  private audition: AudioBufferSourceNode | null = null;
  private auditionToken = 0;
  private scrubSession: Session | null = null;
  private scrubToken = 0;
  private lastScrub = -Infinity;
  private auditionTurn = new Map<string, number>();
  /** 测试钩子看的：最近一次试听 */
  lastAudition: { sound: string; file: string | null } | null = null;
  private started = false;

  /** 订阅播放状态（应用启动时调用一次） */
  start(): void {
    if (this.started) return;
    this.started = true;
    useTransportStore.subscribe((s, prev) => {
      if (s.playing !== prev.playing) {
        if (s.playing) this.restart(s.time);
        else this.stop();
      } else if (s.playing && (s.time < prev.time || s.loop !== prev.loop || s.range?.to !== prev.range?.to || s.range?.from !== prev.range?.from)) {
        // 短工作区的长度可能小于漂移容差，回到开头仍要重新排。
        this.restart(s.time);
      } else if (s.playing && s.time !== prev.time) {
        this.follow(s.time);
      }
    });
    usePreviewStore.subscribe((s, prev) => {
      if (s.audioCues === prev.audioCues) return;
      if (useLongAudition.getState().id) this.stopPreview();
      this.endScrub();
      // sound 参数变了：立刻反映到 cue（正在播放就按新的 cue 重新调度），并提前解码
      void soundBank.prepare(s.audioCues);
      const t = useTransportStore.getState();
      if (t.playing) this.restart(t.time);
    });
    useUiStore.subscribe((s, prev) => {
      if (s.settings.editor.muted === prev.settings.editor.muted && s.settings.editor.spatialAudio === prev.settings.editor.spatialAudio) return;
      const t = useTransportStore.getState();
      if (s.settings.editor.muted) {
        this.stopPreview();
        this.stop();
      }
      else if (t.playing) this.restart(t.time);
    });
  }

  /** 正在播放：时间轴的时刻和声音的时钟对不上（循环回到开头、跳转）就重新调度 */
  private follow(time: number): void {
    const s = this.session;
    if (!s || !ctx) return;
    const expected = s.from + (ctx.currentTime - s.startAt);
    if (Math.abs(time - expected) > DRIFT_TOLERANCE) this.restart(time);
  }

  private stop(): void {
    this.token++;
    this.endScrub();
    this.fadeStop(this.session);
    this.session = null;
  }

  private fadeStop(s: Session | null): void {
    if (!s || !ctx) return;
    const now = ctx.currentTime;
    s.gain.gain.cancelScheduledValues(now);
    s.gain.gain.setValueAtTime(s.gain.gain.value, now);
    s.gain.gain.linearRampToValueAtTime(0, now + STOP_FADE);
    for (const src of s.sources) {
      try {
        src.stop(now + STOP_FADE + 0.002);
      } catch {
        // 已经停了
      }
    }
    setTimeout(() => s.gain.disconnect(), 100);
  }

  private restart(time: number): void {
    this.stopPreview();
    this.stop();
    if (useUiStore.getState().settings.editor.muted) return;
    const cues = usePreviewStore.getState().audioCues;
    if (cues.length === 0) return;
    const token = this.token;
    void this.begin(cues, time, token);
  }

  private async begin(cues: readonly AudioCue[], requested: number, token: number): Promise<void> {
    const prepared = await soundBank.prepare(cues);
    const notFetched = prepared.missing.length > 0 ? await notFetchedEvents(cues, prepared.missing) : [];
    if (token !== this.token) return;
    reportMissingSounds(prepared.missing, true, notFetched, useTransportStore.getState().restAt !== null, prepared.undecodable);
    if (prepared.voices.length === 0) return;
    const c = context();
    const transport = useTransportStore.getState();
    if (!transport.playing) return;
    // 准备期间时间轴可能往前走了一点：从现在的时刻排
    const range = transport.loop ? transport.range : null;
    const until = range ? Math.min(range.to, transport.duration) : transport.duration;
    const now = Math.max(transport.time, requested);
    const from = range && (now < range.from || now >= until) ? range.from : now;
    const gain = c.createGain();
    gain.connect(c.destination);
    const startAt = c.currentTime + 0.01;
    const sources = scheduleCues(c, gain, prepared.voices, { from, startAt, until, spatial: useUiStore.getState().settings.editor.spatialAudio });
    this.session = { gain, sources, from, startAt };
  }

  /** 只有用户打开“拖动试听”并在标尺拖动时调用。每次播放很短的一段，两端淡化，旧请求回来不抢声音。 */
  async scrub(from: number): Promise<void> {
    if (useUiStore.getState().settings.editor.muted || useTransportStore.getState().playing) return;
    const now = performance.now();
    if (now - this.lastScrub < 40) return;
    this.stopPreview();
    this.lastScrub = now;
    const turn = ++this.scrubToken;
    const until = Math.min(from + 0.09, useTransportStore.getState().duration);
    const cues = usePreviewStore.getState().audioCues.filter((cue) => cue.at < until && (!cue.duration || cue.at + cue.duration > from));
    const { voices } = await soundBank.prepare(cues);
    if (turn !== this.scrubToken) return;
    this.fadeStop(this.scrubSession);
    this.scrubSession = null;
    if (!voices.length || until <= from) return;
    const c = context();
    const startAt = c.currentTime + 0.004;
    const gain = c.createGain();
    const fade = Math.min(0.005, (until - from) / 3);
    gain.gain.setValueAtTime(0, startAt);
    gain.gain.linearRampToValueAtTime(1, startAt + fade);
    gain.gain.setValueAtTime(1, startAt + (until - from) - fade);
    gain.gain.linearRampToValueAtTime(0, startAt + (until - from));
    gain.connect(c.destination);
    const sources = scheduleCues(c, gain, voices, { from, startAt, until, includeTails: true, spatial: useUiStore.getState().settings.editor.spatialAudio });
    this.scrubSession = { gain, sources, from, startAt };
  }

  endScrub(): void {
    this.scrubToken++;
    this.lastScrub = -Infinity;
    this.fadeStop(this.scrubSession);
    this.scrubSession = null;
  }

  stopPreview(): void {
    this.auditionToken++;
    this.audition?.stop();
    this.audition = null;
    if (useLongAudition.getState().id) useLongAudition.setState({ id: null });
  }

  /** SoundField 的试听：放一次这个事件（多个变体时每点一次换下一个）。不受时间轴静音的影响：这是用户明确要听 */
  async preview(eventId: string): Promise<void> {
    this.stopPreview();
    this.endScrub();
    const turnToken = this.auditionToken;
    const variants = (await window.allay.resources.soundVariants(eventId).catch(() => null)) ?? [];
    const playable = variants.filter((v) => v.weight > 0);
    const turn = this.auditionTurn.get(eventId) ?? 0;
    this.auditionTurn.set(eventId, turn + 1);
    const variant = playable.length > 0 ? playable[turn % playable.length]! : null;
    // 下载缓存里还没取回的：试听是用户操作，按需取回（decisions.md M6b）
    if (variant && (await soundFileStates([variant.file], false))[variant.file] === 'remote') await soundFileStates([variant.file], true);
    const result = variant ? await soundBank.inspect(variant.file) : null;
    if (turnToken !== this.auditionToken) return;
    const buffer = result?.kind === 'ready' ? result.buffer : null;
    this.lastAudition = { sound: eventId, file: buffer && variant ? variant.file : null };
    if (!buffer || !variant) {
      reportMissingSounds([eventId], false, [], false, result?.kind === 'undecodable' ? [eventId] : []);
      return;
    }
    const c = context();
    const source = c.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = Math.min(16, Math.max(1 / 16, variant.pitch));
    const long = buffer.duration / source.playbackRate.value > 1;
    if (long) useTransportStore.getState().setPlaying(false);
    const gain = c.createGain();
    gain.gain.value = Math.min(1, variant.volume);
    source.connect(gain).connect(c.destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      if (this.audition === source) {
        this.audition = null;
        if (long) useLongAudition.setState({ id: null });
      }
    };
    source.start();
    this.audition = source;
    if (long) useLongAudition.setState({ id: eventId });
  }

  /** 测试钩子：当前调度的状态 */
  debug() {
    return {
      scheduled: this.session?.sources.length ?? 0,
      from: this.session?.from ?? null,
      contextState: ctx?.state ?? null,
      sampleRate: ctx?.sampleRate ?? null,
      auditioning: this.audition !== null,
      lastAudition: this.lastAudition,
      missing: [...usePreviewStore.getState().audioMissing],
    };
  }
}

export const previewAudio = new PreviewAudio();
