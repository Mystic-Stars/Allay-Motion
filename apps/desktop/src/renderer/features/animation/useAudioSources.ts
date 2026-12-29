import { useEffect, useState } from 'react';
import { soundBank } from '../../audio/sound-files';
import { useSoundLibraryStore } from '../../audio/sound-library';
import { waveFor, type Waveform } from '../../audio/waveform';
import { useResourceStore } from '../../stores/resourceStore';

export type AudioSource = { kind: 'ready'; wave: Waveform } | { kind: 'missing' | 'undecodable' };

/**
 * 波形只向本地资源栈要文件，不触发下载。按文件名去重，增益、裁切、拖动都不用重算。
 * 一次分析两个文件；换了资源层或离开时间轴后不再启动新任务。按帧批量显示已完成的部分。
 */
export function useAudioSources(files: readonly string[]) {
  const stamp = useResourceStore((s) => s.state?.stamp);
  const library = useSoundLibraryStore((s) => s.events);
  const key = JSON.stringify([...new Set(files)].sort());
  const [data, setData] = useState(() => new Map<string, AudioSource>());
  useEffect(() => {
    const names = JSON.parse(key) as string[];
    let next = 0;
    let alive = true;
    let frame: number | null = null;
    const result = new Map<string, AudioSource>();
    const run = async () => {
      while (alive && next < names.length) {
        const file = names[next++]!;
        const decoded = await soundBank.inspect(file);
        if (!alive) return;
        const source: AudioSource = decoded.kind === 'ready' ? { kind: 'ready', wave: await waveFor(decoded.buffer) } : { kind: decoded.kind };
        if (!alive) return;
        result.set(file, source);
        if (frame === null) frame = requestAnimationFrame(() => {
          setData(new Map(result));
          frame = null;
        });
      }
    };
    setData(new Map());
    void run();
    void run();
    return () => {
      alive = false;
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [key, stamp, library]);
  return data;
}
