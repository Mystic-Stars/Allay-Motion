// 导入对话框关闭、换文件即终止。重新选取关节和帧区间时，无需反复读取、解析同一文件。
import type { Capture } from '@allay/engine/mocap';
import { parseBvh } from './bvh';
import { captureSummary, convertCapture } from './convert';
import { CaptureError, CaptureRequest, type CaptureResponse } from './protocol';

let capture: Capture | undefined;
const send = (response: CaptureResponse) => self.postMessage(response);
self.onmessage = (event: MessageEvent<unknown>) => {
  let id: number | undefined;
  try {
    const request = CaptureRequest.parse(event.data);
    if (request.kind === 'open') {
      capture = parseBvh(request.bytes);
      send({ kind: 'ready', summary: captureSummary(capture) });
    } else if (capture) {
      id = request.id;
      send({ kind: 'preview', id, clip: convertCapture(capture, request.settings) });
    } else throw new CaptureError('failed');
  } catch (error) {
    send({ kind: 'error', id, error: error instanceof CaptureError ? error.code : 'failed' });
  }
};
