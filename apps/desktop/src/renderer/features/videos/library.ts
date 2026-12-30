// 多个视频参数及图层共用一次读取。库在别的窗口被修改时，旧的读取结果不能覆盖新的。
import type { VideoValue } from '@allay/template-sdk';
import { useEffect } from 'react';
import { create } from 'zustand';
import { UserVideoInfoSchema, type UserVideoInfo } from '../../../shared/videos';

const useLibrary = create<{ list: UserVideoInfo[]; loading: boolean; failed: boolean }>(() => ({ list: [], loading: true, failed: false }));
let subscribers = 0;
let release: (() => void) | undefined;
let revision = 0;

export async function refreshVideos(): Promise<void> {
  const request = ++revision;
  useLibrary.setState({ loading: true });
  try {
    const list = UserVideoInfoSchema.array().parse(await window.allay.videos?.list());
    if (revision === request) useLibrary.setState({ list, loading: false, failed: false });
  } catch {
    if (revision === request) useLibrary.setState({ loading: false, failed: true });
  }
}

export function useVideos() {
  useEffect(() => {
    if (++subscribers === 1) {
      release = window.allay.videos?.onChanged(() => void refreshVideos());
      void refreshVideos();
    }
    return () => {
      if (--subscribers === 0) {
        release?.();
        release = undefined;
      }
    };
  }, []);
  return useLibrary();
}

/** 从素材末帧开始倒放。取格内中心，避免分数帧率的舍入误差把第一帧推到循环起点。 */
export function reverseVideo(value: NonNullable<VideoValue>, info: UserVideoInfo): NonNullable<VideoValue> {
  const end = (info.frameCount - 0.5) * info.fps.den / info.fps.num;
  const offset = value.speed < 0 ? (value.offset === end ? 0 : value.offset) : (value.offset || end);
  return { ...value, speed: -(value.speed || 1), offset };
}
