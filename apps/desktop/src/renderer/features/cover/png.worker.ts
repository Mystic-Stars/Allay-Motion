import { encodePng } from './png';
import { PngInput } from './png-protocol';

self.onmessage = async (event: MessageEvent<unknown>) => {
  try {
    const { width, height, pixels, opaque } = PngInput.parse(event.data);
    const bytes = await encodePng(pixels, width, height, { opaque });
    self.postMessage(bytes, { transfer: [bytes.buffer] });
  } catch {
    self.postMessage(null);
  }
};
