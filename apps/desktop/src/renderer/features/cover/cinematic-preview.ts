// “大片画风”页的预览：整页共用一个杂务 Worker，贴图只装一次。大图永远先画，只画最新的一份；缩略图排在后面。
import { DOC_PARAM, type AnimationDoc } from '../../../shared/animation/schema';
import { EngineHost } from '../../engine-host/EngineHost';
import { createResolver } from '../../engine-host/resource-client';
import { openStill } from '../../engine-host/still';
import { draftRef, sourceFromDoc } from '../animation/source';

export interface Still {
  doc: AnimationDoc;
  width: number;
  height: number;
  maxEdge: number;
  locale: string;
}
type Receive = (image: ImageData | null) => void;
interface Job { still: Still; receive: Receive }

export class CinematicPainter {
  private main: Job | null = null;
  private readonly thumbs = new Set<Job>();
  private host: EngineHost | null = null;
  private running = false;
  private closed = false;

  /** 换大图：还没轮到的旧请求直接作废 */
  show(still: Still, receive: Receive): () => void {
    const job = { still, receive };
    this.main = job;
    void this.run();
    return () => {
      if (this.main === job) this.main = null;
      job.receive = () => undefined;
    };
  }

  thumb(still: Still, receive: Receive): () => void {
    const job = { still, receive };
    this.thumbs.add(job);
    void this.run();
    return () => {
      this.thumbs.delete(job);
      job.receive = () => undefined;
    };
  }

  dispose(): void {
    this.closed = true;
    this.main = null;
    this.thumbs.clear();
    this.host?.dispose();
    this.host = null;
  }

  private next(): Job | null {
    if (this.main) {
      const job = this.main;
      this.main = null;
      return job;
    }
    for (const job of this.thumbs) {
      this.thumbs.delete(job);
      return job;
    }
    return null;
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (let job = this.next(); job && !this.closed; job = this.next()) {
        let image: ImageData | null = null;
        try {
          const host = this.host ?? await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => null) });
          // 建 Worker 期间页面可能已经关了
          if (this.closed) {
            host.dispose();
            return;
          }
          this.host = host;
          const { doc, ...size } = job.still;
          const session = await openStill(host, { ...size, fps: 60, source: sourceFromDoc(draftRef(), doc), params: { [DOC_PARAM]: JSON.stringify(doc) } });
          image = await session.at(0);
        } catch (error) {
          if (this.closed) return;
          console.warn('[cover] cinematic preview', error);
          this.host?.dispose();
          this.host = null;
        }
        job.receive(image);
      }
    } finally {
      this.running = false;
    }
  }
}
