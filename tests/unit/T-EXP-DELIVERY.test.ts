import { describe, expect, it } from 'vitest';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { spaceBudget, spaceRisk, type ExportSpace, type SpaceRequest } from '../../apps/desktop/src/shared/export-space';
import { ExportRangeSchema, nearestFrame, selectFrames, shotFrames, workAreaFrames } from '../../apps/desktop/src/renderer/features/export/selection';

describe('T-EXP-RANGE 导出区间和原片帧号', () => {
  it('默认含尾帧，工作区和单帧的剪辑点相对于文件开头，超出区间不标注', () => {
    expect(selectFrames(1, 60, 0.5)).toMatchObject({ first: 0, last: 60, total: 61, cutFrame: 30 });
    const range = workAreaFrames({ from: 0.2, to: 0.7 }, 1, 60);
    expect(selectFrames(1, 60, 0.5, range)).toEqual({ first: 12, last: 42, total: 31, from: 0.2, to: 0.7, cutFrame: 18 });
    expect(selectFrames(1, 60, 0.5, { first: 30, last: 30 })).toMatchObject({ total: 1, cutFrame: 0 });
    expect(selectFrames(1, 60, 0.5, { first: 31, last: 59 })?.cutFrame).toBeNull();
    expect(selectFrames(1, 60, 0.5, { first: 0, last: 29 })?.cutFrame).toBeNull();
    expect(nearestFrame(0.1, 0.1, 24)).toBe(3);
  });
  it('越界、反向、非整数或伪造参数不会被悄悄修剪成另一段', () => {
    for (const range of [{ first: 4, last: 3 }, { first: -1, last: 15 }, { first: 2.5, last: 4 }, { first: 0, last: 30, path: 'other' }]) {
      expect(ExportRangeSchema.safeParse(range).success).toBe(false);
    }
    expect(selectFrames(1, 60, 0.5, { first: 0, last: 61 })).toBeNull();
  });
  it('非整帧分镜按原始时刻切分，拼起来与原片的帧号一一对应', () => {
    const edges = [0, .1, .1001, .5, .8, 1.01];
    const shots = edges.slice(1).map((to, i) => ({ name: String(i), from: edges[i]!, to }));
    const parts = shotFrames(shots, 1.01, 24);
    expect(parts[0]?.range).toEqual({ first: 0, last: 2 });
    expect(parts.flatMap(({ range: { first, last } }) => Array.from({ length: last - first + 1 }, (_, i) => first + i))).toEqual(Array.from({ length: 26 }, (_, i) => i));
  });
  it('切点仅晚于整秒十亿分之一秒时，原始整秒帧属于前一镜头，尾帧也只导出一次', () => {
    const edges = [0, 1 + 1e-9, 2 - 1e-9, 2];
    const shots = edges.slice(1).map((to, i) => ({ name: String(i), from: edges[i]!, to }));
    expect(shotFrames(shots, 2, 30).map((part) => part.range)).toEqual([
      { first: 0, last: 30 }, { first: 31, last: 59 }, { first: 60, last: 60 },
    ]);
  });
});

describe('T-EXP-SPACE 导出磁盘空间', () => {
  const spec: SpaceRequest = { preset: 'prores4444', width: 1920, height: 1080, fps: 60, totalFrames: 60, audio: true };
  const space: ExportSpace = { folder: 'output', output: 1e9, temp: 1e9, sameVolume: false };
  it('IPC 只查主进程目录，网页和未选目录不声称有空间，也不误拦', () => {
    expect(IPC_ARGS['export:freeSpace'].safeParse([]).success).toBe(true);
    expect(IPC_ARGS['export:freeSpace'].safeParse(['C:/']).success).toBe(false);
    expect(spaceRisk(null, [spec])).toBeNull();
    expect(spaceRisk({ ...space, output: null, folder: null }, [spec])).toBeNull();
    expect(spaceRisk({ ...space, output: null }, [spec])).toBe('unknown');
  });
  it('上界只是提醒，压缩体积不作强制条件。确知的临时 WAV 和 PNG 序列文件头才阻止写入', () => {
    expect(spaceBudget(spec).temp).toBe(192044);
    expect(spaceRisk({ ...space, temp: 192043 }, [spec])).toBe('low');
    expect(spaceRisk({ ...space, temp: 192043 }, [spec], true)).toBe('temp-full');
    expect(spaceRisk({ ...space, output: 300000 }, [spec], true)).toBe('low');
    expect(spaceRisk({ ...space, output: 300000, sameVolume: true }, [spec], true)).toBe('output-full');
    const png = { ...spec, preset: 'png-sequence' } as const;
    expect(spaceRisk({ ...space, temp: 0 }, [png], true)).toBeNull();
    expect(spaceRisk({ ...space, output: 3000 }, [png])).toBe('output-full');
    expect(spaceRisk({ ...space, output: 150000 }, [png], true)).toBe('output-full');
  });
  it('串行导出的临时文件只占一份，输出文件持续占用', () => {
    expect(spaceRisk({ ...space, temp: 192050 }, [spec, spec], true)).toBeNull();
    expect(spaceRisk({ ...space, output: 300000 }, [spec, spec], true)).toBe('output-full');
  });
});
