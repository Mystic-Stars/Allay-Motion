// 相机路径点（docs/structures.md 13.4，S6）：cameraPath 参数的值。不是通用时间轴：只有镜头一条轨、最多 16 个点、只描述相机。
// 每个点：t（整段时长里的位置，0–1）、pos（相机位置）、look（看向的点）；坐标以结构中心为原点、1 格 = 1 单位（模板把结构中心放在原点）。
// 清洗规则照 4.4：形状不对的点丢掉，数字钳制，按 t 排序，t 相同的只留第一个，最多 16 个。纯函数，不抛错。

export interface CameraPoint {
  t: number;
  pos: [number, number, number];
  look: [number, number, number];
}

/** 最多几个点 */
export const CAMERA_PATH_MAX = 16;
/** 坐标的绝对值上限（格） */
export const CAMERA_COORD_MAX = 4096;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const vec3 = (v: unknown): [number, number, number] | null => {
  if (!Array.isArray(v) || v.length !== 3 || !v.every(isNum)) return null;
  return v.map((x: number) => Math.min(CAMERA_COORD_MAX, Math.max(-CAMERA_COORD_MAX, x))) as [number, number, number];
};

/** 清洗：返回合法的点（可能为空数组） */
export function sanitizeCameraPath(value: unknown, max = CAMERA_PATH_MAX): CameraPoint[] {
  if (!Array.isArray(value)) return [];
  const pts: CameraPoint[] = [];
  for (const raw of value.slice(0, 256)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const r = raw as { t?: unknown; pos?: unknown; look?: unknown };
    const pos = vec3(r.pos);
    const look = vec3(r.look);
    if (!isNum(r.t) || !pos || !look) continue;
    // 位置和看向点重合时没有方向，丢掉
    if (pos[0] === look[0] && pos[1] === look[1] && pos[2] === look[2]) continue;
    pts.push({ t: Math.min(1, Math.max(0, r.t)), pos, look });
  }
  pts.sort((a, b) => a.t - b.t);
  const out: CameraPoint[] = [];
  for (const p of pts) if (out.length === 0 || out[out.length - 1]!.t !== p.t) out.push(p);
  return out.slice(0, Math.max(0, Math.min(CAMERA_PATH_MAX, max)));
}
