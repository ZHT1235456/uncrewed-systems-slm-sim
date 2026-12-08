import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const path = resolve(process.argv[2] ?? 'src-tauri/target/x86_64-pc-windows-msvc/release/uncrewed-systems-lab.exe');
const endpoint = 'http://127.0.0.1:48321';
async function reachable() {
  try { return (await fetch(endpoint + '/json/version', { signal: AbortSignal.timeout(1200) })).ok; }
  catch { return false; }
}

assert.equal(await reachable(), false, 'Choose an unused local CDP port');
const app = spawn(path, [], { windowsHide: true, stdio: 'ignore', env: {
  ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=48321',
} });
let browser;
let startError;
app.on('error', error => { startError = error; });
try {
  for (let attempt = 0; attempt < 45; attempt++) {
    if (startError) throw startError;
    if (await reachable()) break;
    await delay(450);
  }
  browser = await chromium.connectOverCDP(endpoint, { timeout: 12000 });
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? await context.waitForEvent('page', { timeout: 15000 });
  await page.waitForURL(url => url.hostname === 'tauri.localhost', { waitUntil: 'domcontentloaded', timeout: 22000 });
  const errors = [], externalRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && /THREE\.WebGLProgram|framebuffer/i.test(message.text())) errors.push(message.text());
  });
  page.on('request', request => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && !['tauri.localhost', 'ipc.localhost'].includes(url.hostname)) externalRequests.push(url.hostname);
  });
  const title = '基于小语言模型的无人系统仿真平台';
  await page.getByRole('main', { name: title }).waitFor({ timeout: 22000 });
  assert.equal(await page.title(), title);
  await page.locator('.window-controls[data-window-ready=true]').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: '退出全屏' }).waitFor({ timeout: 12000 });
  await page.locator('canvas[data-renderer=three]').waitFor({ timeout: 18000 });
  const nativeSize = await page.evaluate(() => {
    const canvas = document.querySelector('canvas[data-renderer]').getBoundingClientRect();
    return { full: innerWidth >= screen.width - 2 && innerHeight >= screen.height - 2, width: innerWidth, height: innerHeight,
      canvasWidth: canvas.width, canvasHeight: canvas.height, scroll: document.documentElement.scrollHeight - innerHeight };
  });
  assert.equal(nativeSize.full, true);
  assert.equal(nativeSize.width, nativeSize.canvasWidth);
  assert.equal(nativeSize.height, nativeSize.canvasHeight);
  assert.equal(nativeSize.scroll, 0);
  assert.equal(await page.getByText('模型训练', { exact: true }).count(), 0);
  const input = page.getByRole('textbox', { name: '任务指令' });
  await page.getByRole('button', { name: '收起对话' }).click();
  await input.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '打开对话' }).click();
  await input.waitFor();
  await page.getByRole('button', { name: '退出全屏' }).click();
  await page.getByRole('button', { name: '进入全屏' }).click();
  await page.getByRole('button', { name: '退出全屏' }).waitFor({ timeout: 10000 });

  const choose = async title => {
    await page.getByRole('button', { name: '选择场景' }).click();
    await page.getByRole('tab', { name: '运输' }).click();
    await page.getByRole('button', { name: new RegExp(title) }).click();
  };
  const run = async (phrase, deployed, picture) => {
    await input.fill(phrase);
    await page.getByRole('button', { name: '发送指令' }).click();
    const play = page.getByRole('button', { name: '开始任务', exact: true });
    await play.waitFor({ timeout: 32000 });
    await page.getByText(deployed, { exact: true }).waitFor({ timeout: 12000 });
    await play.click();
    await page.getByRole('button', { name: '运行至结束' }).click({ timeout: 14000 });
    await page.getByText('任务完成', { exact: true }).waitFor({ timeout: 18000 });
    assert.match(await page.locator('.game-progress-count').innerText(), /6\s*\/\s*6/);
    await page.screenshot({ path: picture, animations: 'disabled', timeout: 22000 });
  };
  await mkdir('experiments/screenshots', { recursive: true });
  await choose('嵊泗岛间邮航');
  await page.getByRole('combobox', { name: '选择设备' }).getByRole('option').last().waitFor({ state: 'attached' });
  await page.screenshot({ path: 'experiments/screenshots/native.png', animations: 'disabled', timeout: 22000 });
  await run('用四架无人机把所有邮包送到嵊泗，送完回来', '4架无人机 · 6件货物', 'experiments/screenshots/game-air-complete.png');
  await choose('南沙港箱货转运');
  await run('派三艘无人艇在南沙港转运六箱货，送完回来', '3艘无人艇 · 6件货物', 'experiments/screenshots/game-harbor-complete.png');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '任务记录' }).click();
  const archive = page.getByRole('dialog', { name: '任务记录' });
  await archive.getByText('嵊泗岛间邮航', { exact: true }).first().waitFor();
  await archive.getByRole('button', { name: /南沙港箱货转运/ }).first().click();
  await page.getByRole('slider', { name: '回放时间' }).press('End');
  assert.match(await page.locator('.game-progress-count').innerText(), /6\s*\/\s*6/);
  assert.deepEqual(externalRequests, []);
  assert.deepEqual(errors, []);

  const exit = new Promise((finish, reject) => {
    const timer = setTimeout(() => reject(new Error('Exit control did not close the app')), 15000);
    app.once('exit', code => { clearTimeout(timer); finish(code); });
  });
  await page.getByRole('button', { name: '退出软件' }).click({ noWaitAfter: true });
  assert.equal(await exit, 0);
  const report = { checkedAt: new Date().toISOString(), runtime: 'Tauri / WebView2', title, webgl: true,
    fullscreenCanvas: true, defaultFullscreen: true, nativeSize, toggledFullscreen: true, closedFromTopRight: true,
    radioCollapses: true, offlineInference: 'mission-encoder-v3', airDelivery: { aircraft: 4, loaded: 6, delivered: 6 },
    waterDelivery: { boats: 3, loaded: 6, delivered: 6 }, recordsReloaded: true, playback: true };
  await writeFile('experiments/desktop-verification.json', JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(report);
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (app.exitCode === null) app.kill();
}
