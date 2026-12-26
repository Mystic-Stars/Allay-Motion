// 可复现的原创封面插画；不用显卡、不访问网络，不读取任何游戏或用户素材。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { encodePng } from './mascot-bake/png';
import { coverArt, coverModels } from './cover-art/index';

const base = process.env.ALLAY_GEN_OUT ?? process.cwd();
let bytes = 0;
for (const [file, text] of coverModels()) {
  const path = join(base, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  bytes += Buffer.byteLength(text);
}
for (const [file, generate] of coverArt()) {
  const path = join(base, file);
  const img = generate();
  const png = encodePng({ width: img.width, height: img.height, data: new Uint8Array(img.data.buffer) });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, png);
  bytes += png.length;
}
console.log(`covers:gen · ${bytes} 字节`);
