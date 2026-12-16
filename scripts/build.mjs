// 把 src/ 下的画布核心复制到两个插件目录中。用法：node scripts/build.mjs
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const targets = [join(root, 'vscode-extension', 'media'), join(root, 'chrome-extension', 'app')];
const files = readdirSync(src).filter((f) => statSync(join(src, f)).isFile());

// Windows 下文件可能被杀毒软件或编辑器短暂占用，失败时稍等重试
function copyWithRetry(from, to) {
  for (let i = 0; ; i++) {
    try {
      copyFileSync(from, to);
      return;
    } catch (err) {
      if (i >= 5) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

for (const dest of targets) {
  mkdirSync(dest, { recursive: true });
  for (const f of readdirSync(dest)) {
    if (!files.includes(f)) rmSync(join(dest, f), { recursive: true, force: true });
  }
  for (const f of files) copyWithRetry(join(src, f), join(dest, f));
  console.log('已同步 ->', dest);
}
