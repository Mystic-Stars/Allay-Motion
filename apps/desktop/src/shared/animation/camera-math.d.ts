import type { CameraMotion, CameraPose, Perspective } from './schema';

export type CameraView = CameraPose & { focal: number; near: number; far: number };
export function cameraCutIndex(cuts: readonly { t: number }[], time: number, duration: number): number;
export function cameraPoseAt(motion: CameraMotion, time: number, out: Partial<CameraPose>): CameraPose;
export function cameraViewAt(camera: Perspective & { motion: CameraMotion }, time: number, height: number, tx: number, ty: number, tz: number, out: Partial<CameraView>): CameraView;
