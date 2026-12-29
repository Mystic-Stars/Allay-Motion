import { z } from 'zod';
import { COVER_MAX_EDGE, hasCoverHeader, MAX_COVER_BYTES } from '../../../shared/cover';

const dimension = z.int().min(1).max(COVER_MAX_EDGE);
export const PngInput = z.strictObject({
  width: dimension, height: dimension, opaque: z.boolean(), pixels: z.instanceof(Uint8Array),
}).refine(({ width, height, pixels }) => pixels.byteLength === 4 * width * height);
export const PngOutput = z.instanceof(Uint8Array).refine((bytes) => bytes.byteLength <= MAX_COVER_BYTES && hasCoverHeader('png', bytes));
