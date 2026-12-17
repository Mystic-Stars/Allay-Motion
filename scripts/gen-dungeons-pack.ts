// pnpm dungeons:gen：生成地下城模板的内置素材（docs/template-catalog-dungeons.md 3.1、P-D0）。
// 产物写到仓库里（resources/builtin-pack/ 和联络图）；设了 ALLAY_GEN_OUT 时写到那个目录（scripts/check-provenance.ts 重新生成后逐字节比对用）。
// 生成前先清掉 resources/builtin-pack/ 下旧的产物和两种名字的联络图，免得删掉的贴图、改了名的联络图留在仓库里。
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildDungeonsPack, PACK_ROOT } from './dungeons-pack/index';

const outRoot = process.env.ALLAY_GEN_OUT ?? process.cwd();
const files = buildDungeonsPack();
if (!process.env.ALLAY_GEN_OUT) {
  rmSync(join(outRoot, PACK_ROOT), { recursive: true, force: true });
  for (const name of ['d0-contact-sheet.png', 'd0-contact-sheet-placeholder.png']) rmSync(join(outRoot, 'docs/review/dungeons', name), { force: true });
}
let bytes = 0;
for (const [rel, data] of files) {
  const target = join(outRoot, rel);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
  bytes += data.length;
}
console.log(`dungeons:gen wrote ${files.size} files (${bytes} bytes) under ${outRoot}`);
