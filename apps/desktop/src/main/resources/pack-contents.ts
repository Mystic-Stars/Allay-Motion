// 认出一个 zip 或文件夹里装的是什么（docs/03-assets.md 3.5）：资源包、光影包，还是别的东西；
// 资源包的根在哪里（有人把整个文件夹再压了一层）。只看已经通过安全检查的路径索引，不读内容。

/** 系统压缩工具顺手塞进去的东西，判断“根下只有一个文件夹”时不算 */
const JUNK = new Set(['__macosx', '.ds_store', 'thumbs.db', 'desktop.ini']);

export interface PackSource {
  has(path: string): boolean;
  read(path: string): Promise<Uint8Array | null>;
  list(prefix: string): string[];
  readonly warnings: readonly string[];
}

export interface PackContents {
  kind: 'pack' | 'shader-pack' | 'unknown';
  /** 包的根：'' 或 '<文件夹>/' */
  root: string;
}

function kindAt(src: PackSource, root: string): PackContents['kind'] {
  // 有的资源包也带着一个 shaders/：有说明文件或 assets/ 的一律当资源包
  if (src.has(`${root}pack.mcmeta`) || src.list(`${root}assets/`).length > 0) return 'pack';
  return src.list(`${root}shaders/`).length > 0 ? 'shader-pack' : 'unknown';
}

export function inspectPack(src: PackSource): PackContents {
  const kind = kindAt(src, '');
  if (kind !== 'unknown') return { kind, root: '' };
  // 只在根下只有一个文件夹（没有别的文件）时进去一层
  let folder: string | null = null;
  for (const path of src.list('')) {
    const slash = path.indexOf('/');
    const top = slash < 0 ? path : path.slice(0, slash);
    if (JUNK.has(top.toLowerCase())) continue;
    if (slash < 0 || (folder !== null && folder !== top)) return { kind: 'unknown', root: '' };
    folder = top;
  }
  if (folder === null) return { kind: 'unknown', root: '' };
  const root = `${folder}/`;
  const inner = kindAt(src, root);
  return { kind: inner, root: inner === 'pack' ? root : '' };
}

/** 把根下的一个文件夹当成包的根。查找仍然只在原来的索引里进行 */
export function rebase(src: PackSource, root: string): PackSource {
  if (root === '') return src;
  return {
    has: (path) => src.has(root + path),
    read: (path) => src.read(root + path),
    list: (prefix) => src.list(root + prefix).map((p) => p.slice(root.length)),
    warnings: src.warnings,
  };
}

/** 模组 jar：有加载器的说明文件，或者普通的 jar 清单 */
export function isModJar(src: PackSource): boolean {
  return ['META-INF/MANIFEST.MF', 'fabric.mod.json', 'quilt.mod.json', 'META-INF/mods.toml', 'META-INF/neoforge.mods.toml'].some((path) => src.has(path));
}

/** 模组 jar 只露出资源：assets/ 和包的说明、图标。class、内嵌的 jar、数据包这些查不到也读不到（docs/03-assets.md 3.5.1） */
export function assetsOnly(src: PackSource): PackSource {
  const open = (path: string) => path.startsWith('assets/') || path === 'pack.mcmeta' || path === 'pack.png';
  return {
    has: (path) => open(path) && src.has(path),
    read: async (path) => (open(path) ? src.read(path) : null),
    list: (prefix) => src.list(prefix).filter(open),
    warnings: src.warnings,
  };
}

/** 能安全打开，但不是资源包 */
export class NotAPackError extends Error {
  override name = 'NotAPackError';
  constructor(readonly reason: 'shader-pack' | 'not-pack') {
    super(reason === 'shader-pack' ? '这是光影包' : '里面没有 pack.mcmeta，也没有 assets 文件夹');
  }
}

export function assertPack(contents: PackContents): void {
  if (contents.kind !== 'pack') throw new NotAPackError(contents.kind === 'shader-pack' ? 'shader-pack' : 'not-pack');
}
