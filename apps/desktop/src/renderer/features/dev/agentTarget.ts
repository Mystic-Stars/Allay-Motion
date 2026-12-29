import type { ServiceCall } from '../../../shared/service-activity';
import { useClientEdits } from '../animation/clientEdits';
import type { Point } from './agentPath';
import { activityArea } from './activityTrail';

export interface Target extends Point {
  kind: string;
  /** 只在短暂的指示期间持有目标，跟随面板展开和时间轴移动。 */
  follow?: () => Point | null;
}

/** 优先落在当前可见的操作对象上，不滚动窗口、切换标签或点按控件。 */
function at(element: Element | null, kind: string, fx = 0.5, fy = 0.5): Target | undefined {
  if (!element || element.closest('[inert], [hidden], [aria-hidden="true"]')) return;
  const r = element.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const x = r.left + r.width * fx;
  const y = r.top + r.height * fy;
  if (x < 2 || y < 2 || x > innerWidth - 2 || y > innerHeight - 2) return;
  const area = element.closest('[data-area]')?.getBoundingClientRect();
  if (area && (x < area.left || y < area.top || x > area.right || y > area.bottom)) return;
  return { x, y, kind, follow: () => {
    if (!element.isConnected) return null;
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    return { x: box.left + box.width * fx, y: box.top + box.height * fy };
  } };
}

export function activityOrigin(): Target {
  const status = document.querySelector('[data-agent-target="station"]') ?? document.querySelector('[data-testid="status-state"]');
  const x = at(status, 'station', 0.06)?.x ?? Math.min(54, innerWidth / 2);
  return { x, y: innerHeight - 28, kind: 'station' };
}

export function activityTarget(call: ServiceCall): Target {
  const area = activityArea(call);
  const home = activityOrigin();
  if (!area || document.querySelector('[data-slot="dialog-content"]:not([data-closed])')) return home;
  const button = at(document.querySelector(`[data-agent-target="${area}"]`), area, 0.32, 0.62);
  if (button) return button;
  const panel = document.querySelector(`[data-area="${area}"]`);
  if (!panel || panel.closest('[inert]')) return home;
  if (area === 'timeline' && call.tool === 'seek_preview') {
    const playhead = at(panel.querySelector('[data-testid="anim-playhead"]'), 'playhead', 0.5, 0.08);
    if (playhead) return playhead;
  }
  if ((area === 'outliner' || area === 'timeline') && call.phase === 'ok') {
    // 标识只在此帧用来比对 DOM 与编辑器中现存的高亮，不保存、不拼接选择器。
    const changed = useClientEdits.getState().flash;
    if (changed.size && call.detail?.keyAt !== undefined) {
      for (const key of panel.querySelectorAll<HTMLElement>('[data-key-layer][data-key-t]')) {
        if (changed.has(key.dataset.keyLayer!) && Math.abs(Number(key.dataset.keyT) - call.detail.keyAt) < 1e-6) {
          const point = at(key, 'keyframe');
          if (point) return point;
        }
      }
    }
    if (changed.size) {
      for (const row of panel.querySelectorAll<HTMLElement>(area === 'timeline' ? 'button[data-layer-row]' : '[data-layer]')) {
        if (changed.has(row.dataset.layerRow ?? row.dataset.layer ?? '')) {
          const point = at(row, 'layer', 0.2, 0.65);
          if (point) return point;
        }
      }
    }
  }
  // 没有具体可见对象时只标标题区，不在画面中间暗示一次不存在的编辑。
  const rect = panel.getBoundingClientRect();
  return at(panel, area, Math.min(0.25, 55 / Math.max(1, rect.width)), Math.min(0.5, 23 / Math.max(1, rect.height))) ?? home;
}
