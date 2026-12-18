// 地下城的俯视角（docs/template-catalog-dungeons.md P-D8）：固定角度的正交相机，地面上的一点换算到舞台。
// 只是相机，不还原地形。俯角、偏航、是不是正交投影**都凭记忆**（一代看起来像俯视约 50°、斜 45° 的等距感视角）；
// 二代的相机是否相同未核实，先用同一组常量，对照后按 generation 给两组。
// 世界坐标：x 右、y 上、z 朝向镜头（Three 的约定）；地面是 y = 0。单位是“格”（一个方块）。
import type { SetupContext } from '@allay/template-sdk';

type Three = SetupContext['THREE'];
type OrthographicCamera = InstanceType<Three['OrthographicCamera']>;

export interface TopDownView {
  /** 俯角：视线和地面的夹角，度（90 是正俯视） */
  pitch: number;
  /** 偏航：绕竖直轴转，度（0 时世界 -z 朝屏幕上方） */
  yaw: number;
  /** 舞台高度（1080 设计单位）对应多少格 */
  viewHeight: number;
}

/** 两代的默认视角（凭记忆，未对照截图） */
export const DUNGEONS_VIEW: Readonly<Record<1 | 2, TopDownView>> = {
  1: { pitch: 50, yaw: 45, viewHeight: 18 },
  2: { pitch: 50, yaw: 45, viewHeight: 18 },
};

const RAD = Math.PI / 180;

/**
 * 地面（或空中，y 是高度）上的一点 → 舞台坐标（设计单位，原点在舞台中心、+y 向上）。
 * 和 topDownCamera 建出来的相机逐点一致（相机对着世界原点）
 */
export function projectTopDown(stage: { height: number }, view: TopDownView, x: number, y: number, z: number): { x: number; y: number; depth: number } {
  const k = stage.height / Math.max(1e-6, view.viewHeight);
  const yaw = view.yaw * RAD;
  const pitch = view.pitch * RAD;
  // 先绕 y 轴转 -yaw，再绕 x 轴转 pitch（相机从上方斜看下来）
  const cx = x * Math.cos(yaw) - z * Math.sin(yaw);
  const cz = x * Math.sin(yaw) + z * Math.cos(yaw);
  const sy = y * Math.cos(pitch) - cz * Math.sin(pitch);
  const depth = y * Math.sin(pitch) + cz * Math.cos(pitch);
  return { x: cx * k, y: sy * k, depth };
}

/**
 * 俯视的正交相机：对着世界原点，视口按舞台宽高比；ctx.setCamera(它) 之后，世界里的方块、光柱、粒子都在这个视角下。
 * 叠在上面的界面（名牌、数字）用 projectTopDown 算出舞台坐标后放进另一个场景层，或者直接用这个相机下的 billboard
 */
export function topDownCamera(ctx: SetupContext, view: TopDownView): OrthographicCamera {
  const { THREE } = ctx;
  const h = view.viewHeight / 2;
  const w = h * (ctx.stage.width / ctx.stage.height);
  const cam = new THREE.OrthographicCamera(-w, w, h, -h, 0.1, 1000);
  const yaw = view.yaw * RAD;
  const pitch = view.pitch * RAD;
  const dist = 100;
  // 相机位置：从原点往“后上方”退 dist；后方是转过 yaw 之后的 +z
  cam.position.set(dist * Math.cos(pitch) * Math.sin(yaw), dist * Math.sin(pitch), dist * Math.cos(pitch) * Math.cos(yaw));
  cam.lookAt(0, 0, 0);
  cam.updateProjectionMatrix();
  return cam;
}
