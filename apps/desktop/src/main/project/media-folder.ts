// 批量重链只在主进程的对话框选中的目录里进行。请求中的任何值都不能用来拼路径。
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, opendir, realpath } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, sep } from 'node:path';
import { MAX_MODEL_BYTES, MAX_STRUCTURE_FILE_BYTES } from '@allay/assets';
import { type MediaFolderTarget, type MediaFolderResult, type ProjectMediaReplacement } from '../../shared/project-media';
import { MAX_TEXTURE_BYTES } from '../../shared/textures';
import { MAX_SKIN_BYTES } from '../../shared/skins';
import { MAX_VIDEO_BYTES } from '../../shared/videos';
import { MAX_SOUND_FILE_BYTES } from '../../shared/sound-file';
import { MAX_USER_FONT_BYTES } from '../resources/fonts';
import type { HandlerDeps } from '../handlers';
import { readBounded } from '../resources/png-file';
import { MAX_IMAGE_BYTES, ordinaryImage } from './image-links';

type Kind = MediaFolderTarget['kind'];
interface Deps {
  projects: Pick<HandlerDeps['projects'], 'images'>;
  models: Pick<HandlerDeps['models'], 'importFile'>;
  skins: Pick<HandlerDeps['skins'], 'importFile'>;
  fonts: Pick<HandlerDeps['fonts'], 'importFile'>;
  videos: Pick<HandlerDeps['videos'], 'importFile'>;
  textures: Pick<HandlerDeps['textures'], 'save'>;
  structures: { store: Pick<HandlerDeps['structures']['store'], 'importFile'> };
  resources: Pick<HandlerDeps['resources'], 'importSounds'>;
  grants: Pick<HandlerDeps['grants'], 'grant'>;
}
const TYPES: Record<Kind, { extensions: string[]; bytes: number }> = {
  image: { extensions: ['.jpg', '.jpeg', '.png', '.webp'], bytes: MAX_IMAGE_BYTES },
  texture: { extensions: ['.png'], bytes: MAX_TEXTURE_BYTES },
  skin: { extensions: ['.png'], bytes: MAX_SKIN_BYTES },
  video: { extensions: ['.mp4', '.webm', '.mov', '.mkv'], bytes: MAX_VIDEO_BYTES },
  font: { extensions: ['.ttf', '.otf', '.woff', '.woff2', '.bdf'], bytes: MAX_USER_FONT_BYTES },
  model: { extensions: ['.bbmodel'], bytes: MAX_MODEL_BYTES },
  sound: { extensions: ['.ogg', '.wav'], bytes: MAX_SOUND_FILE_BYTES },
  structure: { extensions: ['.litematic', '.schem', '.nbt'], bytes: MAX_STRUCTURE_FILE_BYTES },
};
const MAX_ENTRIES = 10000;
const MAX_DEPTH = 8;
const MAX_TOTAL = 8 * 1024 ** 3;

interface Match {
  target: MediaFolderTarget;
  digest?: string | undefined;
  name?: string;
  candidate?: string | null;
}

async function digestOf(path: string, size: number): Promise<string | null> {
  const hash = createHash('sha256');
  let total = 0;
  const input = createReadStream(path, { end: size });
  for await (const bytes of input) {
    if (!(bytes instanceof Buffer)) return null;
    total += bytes.length;
    hash.update(bytes);
  }
  return total === size ? hash.digest('hex') : null;
}

async function regularFile(root: string, path: string): Promise<number> {
  const st = await lstat(path);
  if (!st.isFile() || st.nlink !== 1) return 0;
  const real = await realpath(path);
  const part = relative(root, real);
  if (relative(path, real) || isAbsolute(part) || part === '..' || part.startsWith('..' + sep)) return 0;
  return st.size;
}

async function find(root: string, matches: Match[]): Promise<boolean> {
  let total = 0;
  let entries = 0;
  let limited = false;
  const queue = [{ path: root, depth: 0 }];
  for (const dir of queue) {
    if (matches.every((m) => m.digest && m.candidate)) break;
    if (relative(dir.path, await realpath(dir.path).catch(() => root))) continue;
    const handle = await opendir(dir.path).catch(() => null);
    if (!handle) { limited = true; continue; }
    for await (const entry of handle) {
      if (++entries > MAX_ENTRIES) return true;
      if (entry.isSymbolicLink()) continue;
      const path = join(dir.path, entry.name);
      if (entry.isDirectory()) {
        if (dir.depth >= MAX_DEPTH) limited = true;
        else queue.push({ path, depth: dir.depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = extname(path).toLowerCase();
      const possible = matches.filter((m) => TYPES[m.target.kind].extensions.includes(ext)
        && (m.digest ? !m.candidate : m.name === entry.name.toLowerCase()));
      if (!possible.length) continue;
      const bytes = await regularFile(root, path).catch(() => 0);
      if (!bytes) continue;
      const candidates = possible.filter((m) => bytes <= TYPES[m.target.kind].bytes);
      if (!candidates.length) continue;
      total += bytes;
      if (total > MAX_TOTAL) return true;
      const hash = candidates.some((m) => m.digest) ? await digestOf(path, bytes).catch(() => null) : null;
      for (const m of candidates) {
        if (!m.digest) m.candidate = m.candidate === undefined ? path : null; // 重名不猜
        else if (hash?.startsWith(m.digest)) m.candidate = path;
      }
    }
  }
  return limited;
}

async function importMatch(deps: Deps, path: string, target: MediaFolderTarget): Promise<string | null> {
  switch (target.kind) {
    case 'image': {
      if (!(await ordinaryImage(path))) return null;
      const data = await readBounded(path, MAX_IMAGE_BYTES);
      if (!data || data.length < 12) return null;
      const png = data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
      const jpg = data[0] === 255 && data[1] === 216 && data[2] === 255;
      const webp = data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP';
      return png || jpg || webp ? 'file:' + deps.grants.grant(path) : null;
    }
    case 'model': {
      const r = await deps.models.importFile(path);
      return 'ok' in r && r.ok && r.model.hash === target.hash ? r.model.id : null;
    }
    case 'skin': {
      const r = await deps.skins.importFile(path);
      return 'ok' in r && r.ok && r.skin.id === target.id ? r.skin.id : null;
    }
    case 'structure': {
      const r = await deps.structures.store.importFile(path);
      return 'ok' in r && r.ok && r.structure.id === target.id ? r.structure.id : null;
    }
    case 'font': {
      const r = await deps.fonts.importFile(path);
      return 'ok' in r && r.ok && r.font.id === target.id ? r.font.id : null;
    }
    case 'sound': {
      const r = await deps.resources.importSounds([path]);
      return 'ok' in r && r.ok ? r.ids[0] ?? null : null;
    }
    case 'video': {
      const r = await deps.videos.importFile(path);
      return 'ok' in r && r.ok && r.video.id === target.id ? r.video.id : null;
    }
    case 'texture': {
      const bytes = await readBounded(path, MAX_TEXTURE_BYTES);
      const id = bytes ? await deps.textures.save(bytes) : null;
      return id && 'user-texture:' + id === target.id ? target.id : null;
    }
  }
}

/** 已经失联的旧工程可能只有图的文件名。只有扫描完整且文件名唯一才关联，其他素材一律核对内容。 */
export async function relinkMediaFolder(deps: Deps, selected: string, targets: readonly MediaFolderTarget[]): Promise<MediaFolderResult> {
  const replacements: ProjectMediaReplacement[] = [];
  const root = await realpath(selected).catch(() => null);
  if (!root || !(await lstat(root)).isDirectory()) return { canceled: false, replacements, limited: true };
  const images = new Map((await deps.projects.images.inspect(targets.filter((t) => t.kind === 'image').map((t) => t.id))).map((s) => [s.id, s]));
  const matches: Match[] = [];
  for (const t of targets) {
    if (t.kind === 'image') {
      const state = images.get(t.id);
      if (state && (state.hash || state.name)) matches.push({ target: t, name: basename(state.name).toLowerCase(), digest: state.hash });
    } else {
      const digest = t.kind === 'model' || t.kind === 'sound' ? t.hash : t.id.split(':').at(-1);
      if (digest) matches.push({ target: t, digest });
    }
  }
  if (!matches.length) return { canceled: false, replacements, limited: false };
  // 原工程两张不同的图都叫 logo.png 时，不把唯一候选图同时套给两张。
  const ambiguous = new Set<string>();
  const names = new Set<string>();
  for (const m of matches) if (!m.digest && m.name) {
    if (names.has(m.name)) ambiguous.add(m.name);
    names.add(m.name);
  }
  const limited = await find(root, matches);
  for (const { target, candidate, digest, name } of matches) {
    if (!candidate || (!digest && (limited || !name || ambiguous.has(name)))) continue;
    if (!(await regularFile(root, candidate).catch(() => 0))) continue;
    const nextId = await importMatch(deps, candidate, target).catch(() => null);
    if (nextId) replacements.push({ kind: target.kind, id: target.id, nextId });
  }
  return { canceled: false, replacements, limited };
}
