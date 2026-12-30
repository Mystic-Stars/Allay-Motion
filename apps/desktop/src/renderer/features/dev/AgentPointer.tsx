import { useReducedMotion } from '@allay/mascot';
import { useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { ServiceCall } from '../../../shared/service-activity';
import { landingPose, planFlight, sampleFlight, type Pose } from './agentPath';
import { activityOrigin, activityTarget } from './agentTarget';

const settleMs = 140;

/** 只有光标参与合成。尖端就是变换原点，转向、落定、连续改道都不会挪动指示位置。 */
export function AgentPointer({ entry }: { entry: ServiceCall }) {
  const reduced = useReducedMotion();
  const fill = useId();
  const root = useRef<SVGSVGElement>(null);
  const position = useRef<Pose | null>(null);

  useLayoutEffect(() => {
    const el = root.current!;
    if (entry.phase === 'running') return;
    const fade = setTimeout(() => el.setAttribute('data-leaving', ''), 1200);
    return () => {
      clearTimeout(fade);
      el.removeAttribute('data-leaving');
    };
  }, [entry]);

  useLayoutEffect(() => {
    const el = root.current!;
    let frame = 0;
    function place(instant: boolean) {
      cancelAnimationFrame(frame);
      let target = activityTarget(entry);
      const start = position.current ?? landingPose(activityOrigin(), innerWidth, innerHeight);
      const path = planFlight(start, target, innerWidth, innerHeight);
      const started = performance.now();
      el.dataset.target = target.kind;
      el.dataset.settled = 'false';
      const step = (now: number) => {
        const elapsed = Math.max(0, now - started);
        const finished = reduced || instant || elapsed >= path.duration + settleMs;
        // 工作区切换和面板展开会移动关键帧。途中跟随已找到的对象，结束前再按最终布局定位。
        const tracked = target.follow?.();
        if (!instant && (finished || !tracked && target.follow)) {
          target = activityTarget(entry);
          el.dataset.target = target.kind;
          path.end = landingPose(target, innerWidth, innerHeight);
        } else if (tracked) path.end = landingPose(tracked, innerWidth, innerHeight);
        const current = finished ? path.end : sampleFlight(path, elapsed);
        position.current = current;
        const progress = finished || !path.duration ? 1 : Math.min(elapsed / path.duration, 1);
        const scale = 1 + 0.055 * Math.sin(Math.PI * progress);
        el.style.transform = `translate3d(${current.x}px,${current.y}px,0) rotate(${current.tilt}deg) scale(${scale})`;
        if (finished) el.dataset.settled = 'true';
        else frame = requestAnimationFrame(step);
      };
      step(started);
    }
    // 落定后停止逐帧更新，只对布局变化重新定位。
    const relocate = () => {
      if (el.dataset.settled === 'true') place(true);
    };
    place(false);
    window.addEventListener('resize', relocate);
    document.addEventListener('scroll', relocate, true);
    const observer = new ResizeObserver(relocate);
    for (const area of document.querySelectorAll('[data-area]')) observer.observe(area);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', relocate);
      document.removeEventListener('scroll', relocate, true);
      observer.disconnect();
    };
  }, [entry, reduced]);

  return createPortal(
    <svg ref={root} className="agent-cursor" data-testid="agent-pointer" aria-hidden="true" focusable="false"
      data-motion={reduced ? 'reduced' : 'active'} data-sequence={entry.sequence} data-phase={entry.phase} data-tool={entry.tool}
      width="28" height="28" viewBox="-2 -2 28 28">
      <defs>
        <linearGradient id={fill} x1="0" y1="0" x2="0.7" y2="0.7">
          <stop stopColor="currentColor" stopOpacity=".76" />
          <stop offset=".68" stopColor="currentColor" stopOpacity=".36" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".52" />
        </linearGradient>
      </defs>
      <path d="M.35 2.1 Q-.7 -.7 2.1 .35 L21.1 7.9 Q23.45 8.9 21 9.86 L14.64 12.31 Q12.94 12.94 12.31 14.64 L9.86 21 Q8.9 23.45 7.9 21.1 Z"
        fill={`url(#${fill})`} stroke="currentColor" strokeOpacity=".92" strokeWidth="1.15" strokeLinejoin="round" />
    </svg>,
    document.body,
  );
}
