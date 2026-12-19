import { shaderPackDataSchema } from '@allay/template-sdk';
import { inspectShaderPack } from '@allay/engine';

self.onmessage = (e: MessageEvent<unknown>) => {
  try {
    self.postMessage(inspectShaderPack(shaderPackDataSchema.parse(e.data)));
  } catch (error) {
    self.postMessage({ options: [], profiles: {}, screens: {}, sliders: [], lang: {}, error: { code: 'options', detail: String(error).slice(0, 2048) } });
  }
};
