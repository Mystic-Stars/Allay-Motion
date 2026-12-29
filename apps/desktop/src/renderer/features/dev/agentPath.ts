// 界面提示使用的局部坐标，不传给引擎，也不移动系统光标。
export interface Point { x: number; y: number }
export interface Pose extends Point { tilt: number }
export interface Flight {
  start: Pose;
  via: Point;
  end: Pose;
  duration: number;
}

const bound = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

/** 靠近下边沿或右边沿时把光标尾部朝向窗口内部，尖端始终指向真实坐标。 */
export function landingPose(point: Point, width: number, height: number): Pose {
  const right = point.x > width - 24;
  const bottom = point.y > height - 24;
  const tilt = bottom ? (right ? -180 : -90) : (right ? 90 : 0);
  return { x: point.x, y: point.y, tilt };
}

/** 距离决定用时和弯曲幅度。中间控制点也在窗口内，所以弧线不会从边缘绕出去。 */
export function planFlight(start: Pose, end: Point, width: number, height: number): Flight {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  const bend = Math.min(distance * 0.23, 116) * (dx < 0 ? 1 : -1) / (distance || 1);
  const via = {
    x: bound(start.x + dx * 0.48 - dy * bend, 12, width - 12),
    y: bound(start.y + dy * 0.48 + dx * bend, 12, height - 12),
  };
  return { start, via, end: landingPose(end, width, height), duration: distance < 2 ? 0 : Math.round(Math.min(288, 125 + distance * 0.19)) };
}

/** 二次贝塞尔沿曲线的切向略微侧倾，抵达时回正。重新定向从当前画面的位置和角度开始。 */
export function sampleFlight({ start, via, end, duration }: Flight, elapsed: number): Pose {
  if (!duration || elapsed >= duration) return end;
  if (elapsed <= 0) return start;
  const u = elapsed / duration;
  const t = u * u * (3 - 2 * u);
  const s = 1 - t;
  const vx = s * (via.x - start.x) + t * (end.x - via.x);
  const vy = s * (via.y - start.y) + t * (end.y - via.y);
  const turn = (vx * 18 + vy * 7) / Math.max(40, Math.hypot(vx, vy));
  const angle = ((end.tilt - start.tilt + 540) % 360) - 180;
  return {
    x: s * s * start.x + 2 * s * t * via.x + t * t * end.x,
    y: s * s * start.y + 2 * s * t * via.y + t * t * end.y,
    tilt: start.tilt + angle * t + turn * (4 * t * s),
  };
}
