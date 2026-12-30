import { stat, statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { ExportSpaceSchema, type ExportSpace } from '../../shared/export-space';

async function volume(path: string) {
  try {
    const disk = await statfs(path, { bigint: true });
    const bytes = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Number(disk.bavail * disk.bsize)));
    const device = await stat(path, { bigint: true }).then((s) => s.dev).catch(() => null);
    return { bytes, device };
  } catch {
    // 网络盘、可移动盘可能不提供容量。仍允许实际写入，由原有的错误处理报告结果。
    return { bytes: null, device: null };
  }
}

export async function exportSpace(folder: string | null): Promise<ExportSpace> {
  const [output, temp] = await Promise.all([folder ? volume(folder) : null, volume(tmpdir())]);
  return ExportSpaceSchema.parse({
    folder, output: output?.bytes ?? null, temp: temp.bytes,
    sameVolume: temp.device !== null && output?.device === temp.device,
  });
}
