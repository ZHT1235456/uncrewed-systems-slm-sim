import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = 'x86_64-pc-windows-msvc';
const targetDirectory = join(root, 'src-tauri', 'target');
const outputDirectory = join(root, 'release');
const cli = join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
const { version } = JSON.parse(await readFile(join(root, 'src-tauri', 'tauri.conf.json'), 'utf8'));

execFileSync(process.execPath, [cli, 'build', '--target', target, '--no-bundle'], {
  cwd: root,
  env: { ...process.env, CARGO_TARGET_DIR: targetDirectory },
  stdio: 'inherit',
});

const source = join(targetDirectory, target, 'release', 'uncrewed-systems-lab.exe');
const output = join(outputDirectory, `uncrewed-systems-slm-sim-v${version}-windows-x64.exe`);
const temporary = `${output}.${process.pid}.tmp`;
await mkdir(outputDirectory, { recursive: true });
try {
  await copyFile(source, temporary);
  await rename(temporary, output);
} finally {
  await rm(temporary, { force: true });
}
console.log(`Windows x64: ${output}`);
