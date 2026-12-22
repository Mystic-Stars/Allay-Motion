import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { cameraViewAt } from '../../../shared/animation/camera-math';
import type { AnimPath, PathTable } from '../../../shared/animation/path';
import type { ResolvedDoc } from '../../../shared/animation/resolve';
import { targetOrigin } from '../../../shared/animation/stage-geometry';
import { easeEval } from './easeEval';

/** 路径窗占的预览面板左边的宽度（px）：左距 12 + 宽 176（下面的 left-3、w-44）+ 与画面的间隔 12 */
export const CAMERA_PATH_RESERVE = 200;

interface Point { x: number; y: number; z: number }

// 斜上方观察，z 轴朝右下。视图仅供编辑，坐标以主合成时刻求值。
function iso({ x, y, z }: Point) {
  return { x: (x + z) * Math.sqrt(3) / 2, y: (z - x) / 2 - y };
}

function pathView(doc: ResolvedDoc, height: number) {
  if (doc.camera.type !== 'perspective' || !doc.camera.motion) return null;
  const motion = doc.camera.motion;
  const camera = { ...doc.camera, motion };
  const targetPaths = new Map<AnimPath, PathTable>();
  const at = (time: number) => {
    const target = targetOrigin(doc, time, easeEval, targetPaths);
    return cameraViewAt(camera, time, height, target?.x ?? 0, target?.y ?? 0, target?.z ?? 0, {});
  };
  // 总采样量受限，额外保留每一个键。播放期间只重算当前相机。
  const keys = new Set(motion.keys.filter((key) => key.t <= doc.duration).map((key) => key.t));
  const times = new Set(keys);
  for (let i = 0; i <= 96; i++) times.add(doc.duration * i / 96);
  const samples = [...times].sort((a, b) => a - b).map((t) => ({ t, ...iso(at(t)) }));
  const xs = samples.map((p) => p.x), ys = samples.map((p) => p.y);
  const left = Math.min(...xs, 0), top = Math.min(...ys, 0);
  const w = Math.max(...xs, 0) - left, h = Math.max(...ys, 0) - top;
  const scale = Math.min(154 / Math.max(1, w), 76 / Math.max(1, h));
  const screen = (p: { x: number; y: number }) => ({ x: 94 + (p.x - left - w / 2) * scale, y: 57 + (p.y - top - h / 2) * scale });
  return { at, screen, keys: samples.filter((p) => keys.has(p.t)).map(screen), line: samples.map(screen).map((p) => `${p.x},${p.y}`).join(' ') };
}

export function CameraPath({ doc, time, height }: { doc: ResolvedDoc; time: number; height: number }) {
  const { t } = useTranslation();
  const path = useMemo(() => pathView(doc, height), [doc, height]);
  if (!path) return null;
  const view = path.at(time);
  const point = path.screen(iso(view));
  const origin = path.screen({ x: 0, y: 0 });
  const dir = iso({ x: -Math.sin(view.yaw) * Math.cos(view.pitch), y: Math.sin(view.pitch), z: -Math.cos(view.yaw) * Math.cos(view.pitch) });
  return (
    <svg viewBox="0 0 188 114" className="pointer-events-none absolute bottom-16 left-3 z-[16] w-44 min-w-44 rounded-md bg-surface-2 text-fg-muted" role="img" aria-label={t('anim.lens.path')} data-testid="anim-camera-path">
      <text x="8" y="14" fill="currentColor" className="text-2xs">{t('anim.lens.path')}</text>
      <path d={`M${origin.x - 5} ${origin.y}h10m-5 -5v10`} stroke="currentColor" />
      <polyline points={path.line} fill="none" stroke="var(--primary)" strokeOpacity="0.7" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      {path.keys.map((p, i) => <rect key={i} x={p.x - 3} y={p.y - 3} width="6" height="6" fill="var(--surface-2)" stroke="currentColor" />)}
      <line x1={point.x} y1={point.y} x2={point.x + dir.x * 14} y2={point.y + dir.y * 14} stroke="var(--foreground)" strokeWidth="2" />
      <circle cx={point.x} cy={point.y} r="4" fill="var(--foreground)" stroke="var(--surface-2)" />
    </svg>
  );
}
