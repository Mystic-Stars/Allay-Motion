export class StructureError extends Error {
  override name = 'StructureError';
  constructor(
    readonly reason: 'corrupt' | 'unsupported' | 'too-large',
    message: string,
  ) {
    super(message);
  }
}
