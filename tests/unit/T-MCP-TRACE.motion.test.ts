import { describe, expect, it } from 'vitest';
import { landingPose, planFlight, sampleFlight, type Pose } from '../../apps/desktop/src/renderer/features/dev/agentPath';

describe('T-MCP-TRACE 窗口内操作位置的动效', () => {
  const from: Pose = { x: 240, y: 684, tilt: 0 };
  const end = { x: 1090, y: 30 };
  const flight = planFlight(from, end, 1120, 700);

  it('从实际位置起飞，路径有弧度，抵达目标时回正，长距离也在 300 毫秒内', () => {
    expect(flight.duration).toBeLessThan(300);
    expect(sampleFlight(flight, 0)).toEqual(from);
    const middle = sampleFlight(flight, flight.duration / 2);
    expect(Math.abs(middle.y - (end.y + from.y) / 2)).toBeGreaterThan(8);
    expect(Math.abs(middle.tilt)).toBeGreaterThan(1);
    expect(sampleFlight(flight, flight.duration)).toEqual({ ...end, tilt: 0 });
    expect(sampleFlight(flight, flight.duration + 40)).toEqual({ ...end, tilt: 0 });
  });

  it('连续请求不返回原点；同一位置立即落定，过程不越出窗口', () => {
    const mid = sampleFlight(flight, 119);
    const second = planFlight(mid, { x: 40, y: 55 }, 1120, 700);
    expect(sampleFlight(second, 0)).toEqual(mid);
    for (let i = 0; i <= second.duration; i += 4) {
      const p = sampleFlight(second, i);
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(1120);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(700);
    }
    expect(planFlight(from, from, 1120, 700).duration).toBe(0);
  });

  it('窗口边角只转动光标，尖端不偏移，尾部留在窗口内', () => {
    for (const x of [5, 1115]) for (const y of [6, 695]) {
      const pose = landingPose({ x, y }, 1120, 700);
      const path = planFlight(from, { x, y }, 1120, 700);
      expect(sampleFlight(path, path.duration)).toEqual(pose);
      expect(pose).toMatchObject({ x, y });
      const rad = pose.tilt * Math.PI / 180;
      for (const [dx, dy] of [[22, 9], [9, 22]] as const) {
        const px = x + dx * Math.cos(rad) - dy * Math.sin(rad);
        const py = y + dx * Math.sin(rad) + dy * Math.cos(rad);
        expect(px).toBeGreaterThan(0);
        expect(px).toBeLessThan(1120);
        expect(py).toBeGreaterThan(0);
        expect(py).toBeLessThan(700);
      }
    }
  });

  it('向相反方向移动时轻微转向，落定后完全静止', () => {
    const origin = { x: 540, y: 350, tilt: 0 };
    for (const direction of [-1, 1]) {
      const path = planFlight(origin, { x: 540 + direction * 400, y: 350 }, 1120, 700);
      const middle = sampleFlight(path, path.duration / 2);
      expect(Math.sign(middle.tilt)).toBe(direction);
      expect(Math.abs(middle.tilt)).toBeLessThan(20);
      expect(sampleFlight(path, 1500)).toEqual({ ...path.end, tilt: 0 });
    }
  });
});
