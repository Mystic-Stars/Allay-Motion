import type { ScriptValue } from './script';

export const SCRIPT_TICKS: number;
export const SCRIPT_MAX_CLONES: number;

/** 编译出来的脚本：接口 → 运行一次顶层代码 */
export type ScriptFactory = (api: unknown) => { refill(ticks: number): void; run(): void };

export interface ScriptLayerInfo {
  id: string;
  name: string;
  props: readonly string[];
}

export interface ScriptEnv {
  layers: readonly ScriptLayerInfo[];
  duration: number;
  cutTime: number | null;
  stage: { width: number; height: number };
  seed: number;
  params: Readonly<Record<string, unknown>>;
  values: Readonly<Record<string, ScriptValue>>;
  ease: Record<string, unknown>;
  noise(x: number, y: number, key: string): number;
  /** 现在的值：这一帧写过的，或关键帧和链接算出来的 */
  read(layer: number, prop: string, copy: number): number;
  /** 整段动画另一时刻的关键帧值 */
  readAt(layer: number, prop: string, t: number): number;
  write(layer: number, prop: string, copy: number, value: number): void;
  copies(layer: number, count: number | undefined, options: { delays: number[] | null; blocks: string[] | null }): { layer: number; copy: number; props: readonly string[] }[];
  /** 镜头：layer 是 -1 时是整段动画的镜头。没有透视镜头时返回 null */
  camera(layer: number): { read(prop: string): number; write(prop: string, value: number): void; lookAt(x: number, y: number, z: number): void; lookAtLayer(layer: number, copy: number): void } | null;
}

export interface ScriptHost {
  /** 跑一帧 */
  frame(t: number): void;
  readonly logs: readonly string[];
}

export function createScriptHost(factory: ScriptFactory, env: ScriptEnv): ScriptHost;
