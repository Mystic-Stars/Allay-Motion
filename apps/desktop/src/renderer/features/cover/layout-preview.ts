// 封面库只需要静帧。一个临时的杂务 Worker 串行画可见卡片，放大图优先；队列空了就归还显存。
import i18next from 'i18next';
import { layoutDoc, personalParts, type CoverLayoutId } from '../../../shared/animation/cover-layouts';
import { mergeCover, type CoverPlacement } from '../../../shared/animation/cover-merge';
import { DOC_PARAM, type AnimationDoc } from '../../../shared/animation/schema';
import { activeCoverDoc } from '../../../shared/animation/cover-versions';
import type { ResourceState } from '../../../shared/resources';
import { ScriptProblem } from '../../engine-host/anim-script';
import { EngineHost } from '../../engine-host/EngineHost';
import { createResolver } from '../../engine-host/resource-client';
import { openStill } from '../../engine-host/still';
import { sourceFromDoc } from '../animation/source';
import { previewActivity } from '../preview/activity';

/** 只有已获准且启用的原版层尚未探测完，才需要等。离线使用不依赖首次探测。 */
export function coverVanilla(state: ResourceState | null): boolean | null {
  if (state?.detecting && state.vanilla.consent && state.vanilla.enabled) return null;
  return !!state?.vanilla.baseId;
}

/** 预览与提交走同一条路径。沿用皮肤不会带入旧的背景文件或裁剪。 */
export function placeLayout(current: AnimationDoc, output: { width: number; height: number }, options: {
  layout: CoverLayoutId; mode: CoverPlacement; keepSkin: boolean; vanilla: boolean; locale: string;
}): AnimationDoc {
  const { layout, mode, keepSkin, vanilla, locale } = options;
  const skin = keepSkin ? personalParts(current).skin : undefined;
  const incoming = layoutDoc(layout, current.name, output, i18next.getFixedT(locale), { vanilla, skin });
  // 纯建筑或风景构图默认只展示布景。套用前景时给它一个看得见、可继续摆姿势的主角。
  if (mode !== 'replace') {
    const hero = incoming.layers.find((l) => l.id === 'hero' && l.type === 'player');
    if (hero?.hidden) hero.hidden = false;
  }
  return mergeCover(current, incoming, mode);
}

interface Request {
  id: CoverLayoutId;
  width: number;
  height: number;
  large: boolean;
  locale: string;
  stamp: string;
  vanilla: boolean;
  doc?: AnimationDoc;
  keyId?: string;
  fps: number;
}

type Receive = (image: ImageData | null, issue?: string) => void;
const waiting = new Map<string | Request, { req: Request; listeners: Set<Receive> }>();
const cache = new Map<string, ImageData>();
// 同时容纳一套构图和两页字效样张，打开弹窗不挤掉整栏已画好的图。
const CACHE_LIMIT = 48;
const priority = (req: Request) => req.large ? 2 : req.keyId || req.doc ? 1 : 0;
let active: { req: Request; stop(): void } | undefined;
let running = false;

async function paint(host: EngineHost, req: Request): Promise<ImageData> {
  const { id, locale, width, height, fps, large, vanilla } = req;
  const t = i18next.getFixedT(locale);
  const doc = req.doc ? activeCoverDoc(req.doc) : layoutDoc(id, t(`cover.library.names.${id}`), req, t, { vanilla });
  const source = sourceFromDoc({ id: `cover.builtin.${id}`, version: '1.0.0' }, doc);
  const params = { [DOC_PARAM]: JSON.stringify(doc) };
  // openStill 会校验原工程脚本的授权和编译结果。取帧与导出一样，用工程帧率和封面时刻。
  const session = await openStill(host, { source, params, width, height, fps, locale, maxEdge: large ? 1080 : 432 });
  return session.at(doc.cover?.t ?? 0);
}

async function renderQueue(): Promise<void> {
  if (running) return;
  running = true;
  let host: EngineHost | undefined;
  try {
    while (waiting.size) {
      // 同级按请求顺序。只有侧栏后台任务要等主预览空闲，用户刚打开的大图、字效面板先画。
      const [key, job] = [...waiting].reduce((best, next) => priority(next[1].req) > priority(best[1].req) ? next : best);
      if (!priority(job.req) && previewActivity.busy(60)) {
        await new Promise((resolve) => setTimeout(resolve, 64));
        continue;
      }
      let image: ImageData | null = null;
      let issue: string | undefined;
      let interrupted = false;
      try {
        if (!host) {
          host = await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => null) });
          // 启动期间可能已经切换了选项，重新选一次最高优先级。
          continue;
        }
        active = { req: job.req, stop: () => {
          interrupted = true;
          host?.dispose();
          host = undefined;
        } };
        image = await paint(host, job.req);
        if (!interrupted && typeof key === 'string') {
          cache.set(key, image);
          if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
        }
      } catch (error: unknown) {
        if (interrupted) continue;
        if (error instanceof ScriptProblem) issue = error.text;
        else console.warn('[cover] preview', job.req.id, error);
        host?.dispose();
        host = undefined;
      } finally {
        active = undefined;
      }
      if (interrupted) continue;
      if (waiting.get(key) === job) waiting.delete(key);
      for (const receive of job.listeners) receive(image, issue);
    }
  } finally {
    host?.dispose();
    running = false;
  }
}

/** 收起、滚出可见区或切换尺寸时取消。上一轮还没画完的结果不会出现在新的卡片上。 */
export function requestLayoutPreview(req: Request, receive: Receive): () => void {
  // 只缓存库中通用的小图。放大预览可能带本机图片、皮肤和整个工程，不把它们串成缓存键。
  const canCache = !req.large && (!req.doc || (req.keyId && !req.doc.script));
  const key = canCache ? JSON.stringify({ ...req, doc: undefined }) : req;
  const hit = typeof key === 'string' && cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    receive(hit);
    return () => undefined;
  }
  const job = waiting.get(key) ?? { req, listeners: new Set<Receive>() };
  job.listeners.add(receive);
  waiting.set(key, job);
  // 原版布景第一次装载可能耗时数秒。让位后有订阅者的任务仍在队列，不把取消当作渲染失败。
  if (active && priority(req) > priority(active.req)) active.stop();
  void renderQueue();
  return () => {
    job.listeners.delete(receive);
    if (job.listeners.size || waiting.get(key) !== job) return;
    waiting.delete(key);
    if (active?.req === job.req && (req.large || !waiting.size)) active.stop();
  };
}
