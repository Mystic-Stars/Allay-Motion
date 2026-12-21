// 贴图 PNG 解码 Worker（T-PERF-1）：只做 decodePng，没有 DOM、IPC、文件或网络。消息格式见 png-decode-protocol.ts
import { handlePngDecode } from './png-decode-protocol';

self.onmessage = (e: MessageEvent<unknown>) => {
  void handlePngDecode(e.data).then(({ response, transfer }) => self.postMessage(response, { transfer }));
};
