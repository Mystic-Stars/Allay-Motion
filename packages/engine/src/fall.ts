// 倒下（docs/02-engine.md 2.12.3）：在角色自己的坐标里（格，脚底中心在原点，正面朝 +z）绕脚底转，同时抬起来，不陷进地里。
import type { FallPose } from '@allay/template-sdk';
import * as THREE from 'three';

/** 受伤时叠的红色：在乘完明暗的颜色上按 0.3 的比例混进纯红（游戏实体受伤的样子） */
export const HURT_OVERLAY = 0.3;
export const hurtAlpha = (hurt: number | undefined): number => (Number.isFinite(hurt) ? Math.min(1, Math.max(0, hurt!)) * HURT_OVERLAY : 0);

/** 没有倒下时是 null */
export function fallMatrix(fall: FallPose | undefined): THREE.Matrix4 | null {
  const amount = fall && Number.isFinite(fall.amount) ? Math.min(1.2, Math.max(0, fall.amount)) : 0;
  if (!fall || amount === 0) return null;
  const angle = (amount * Math.PI) / 2;
  const to = fall.to ?? 'right';
  const m = to === 'left' || to === 'right' ? new THREE.Matrix4().makeRotationZ(to === 'left' ? -angle : angle) : new THREE.Matrix4().makeRotationX(to === 'front' ? angle : -angle);
  const half = Number.isFinite(fall.half) ? Math.max(0, fall.half!) : 0;
  return m.setPosition(0, Math.sin(Math.min(angle, Math.PI / 2)) * half, 0);
}
