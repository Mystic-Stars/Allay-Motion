// 素材读的时候出错，和“没有这个素材”分开：没有时引擎用占位或不画并给警告；出错时这一帧不能画，要报出来。

/** 试过几次还是读不到。文字里不带原来的错误：里面可能有本机路径，原来的错误在主进程的日志里 */
export class ReadFailure extends Error {
  constructor(message = 'the file could not be read') {
    super(message);
    this.name = 'ReadFailure';
  }
}

const RETRY_MS = [50, 250];

/** 读一次；出错时隔一会儿再试，还不行就抛 ReadFailure */
export async function reading<T>(read: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await read();
    } catch {
      const wait = RETRY_MS[i];
      if (wait === undefined) throw new ReadFailure();
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}
