import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const path = resolve(process.argv[2] ?? 'src-tauri/target/x86_64-pc-windows-msvc/release/uncrewed-systems-lab.exe');
const endpoint = 'http://127.0.0.1:48321';
async function reachable() {
  try { return (await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(1200) })).ok; }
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
  const page = context.pages().find(item => item.url().includes('tauri.localhost')) ?? context.pages()[0] ??
    await context.waitForEvent('page', { timeout: 15000 });
  await page.waitForURL(url => url.hostname === 'tauri.localhost', { waitUntil: 'domcontentloaded', timeout: 22000 });
  const errors = [];
  page.on('pageerror', error => { errors.push(error.message); });
  page.on('console', message => {
    if (message.type() === 'error' && /THREE\.WebGLProgram|framebuffer/i.test(message.text())) errors.push(message.text());
  });
  await page.getByRole('heading', { name: '三维仿真工作台' }).waitFor({ timeout: 22000 });
  assert.equal(await page.title(), '基于小语言模型的无人系统仿真平台');
  await page.locator('.window-controls[data-window-ready=true]').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: '退出全屏' }).waitFor({ timeout: 12000 });
  const nativeSize = await page.evaluate(() => ({ full: innerWidth >= screen.width - 2 && innerHeight >= screen.height - 2,
    width: innerWidth, height: innerHeight, screenWidth: screen.width, screenHeight: screen.height }));
  assert.equal(nativeSize.full, true, 'The initial window covers the display');
  await page.getByText('任务约束已校验，参考航线已生成').waitFor({ timeout: 18000 });
  await page.locator('canvas[data-renderer=three]').waitFor({ timeout: 18000 });
  await mkdir('experiments/screenshots', { recursive: true });
  await page.waitForTimeout(360);
  await page.screenshot({ path: 'experiments/screenshots/native.png', timeout: 16000 });
  await page.getByRole('button', { name: '退出全屏' }).click();
  await page.getByRole('button', { name: '进入全屏' }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: '进入全屏' }).click();
  await page.getByRole('button', { name: '退出全屏' }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: '智能任务', exact: true }).click();
  await page.getByRole('button', { name: '解析指令' }).click();
  await page.getByRole('button', { name: '载入模型任务' }).waitFor({ timeout: 35000 });
  const inference = (await page.getByText(/推理 [\d.]+ ms/).innerText()).trim();
  await page.getByRole('button', { name: '载入模型任务' }).click();
  await page.locator('.fleet-row.usv').click({ timeout: 15000 });
  const helm = page.getByRole('button', { name: '设备视角', exact: true });
  await helm.click();
  await page.waitForFunction(() => document.querySelector('[aria-label="设备视角"]')?.getAttribute('aria-pressed') === 'true');
  await page.waitForTimeout(750);
  await page.locator('.scene-viewport').screenshot({ path: 'experiments/screenshots/sea-horizon.png', timeout: 16000 });
  await page.getByRole('button', { name: '运行至结束' }).click({ timeout: 12000 });
  await page.getByText('已完成', { exact: true }).waitFor({ timeout: 18000 });
  await page.getByRole('button', { name: '科研结果', exact: true }).click();
  await page.getByRole('cell', { name: '8/8', exact: true }).first().waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: '回放', exact: true }).click();
  await page.getByRole('heading', { name: '实验回放' }).waitFor({ timeout: 12000 });
  await page.getByRole('button', { name: '项目工作台', exact: true }).click();
  await page.getByText('已写入本地', { exact: true }).waitFor({ timeout: 12000 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '科研结果', exact: true }).click();
  await page.getByRole('cell', { name: '8/8', exact: true }).first().waitFor({ timeout: 18000 });
  assert.deepEqual(errors, []);
  const title = await page.title();
  const exit = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Exit control did not close the app')), 15000);
    app.once('exit', code => { clearTimeout(timer); resolve(code); });
  });
  await page.getByRole('button', { name: '退出软件' }).click({ noWaitAfter: true });
  assert.equal(await exit, 0);
  const result = { checkedAt: new Date().toISOString(), runtime: 'Tauri / WebView2', title,
    webgl: true, offlineInference: inference, simulation: 'completed 8/8', savedAndRestored: true, replay: true,
    defaultFullscreen: true, size: nativeSize, toggledFullscreen: true, closedFromTopRight: true };
  await writeFile('experiments/desktop-verification.json', `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  console.log(result);
} finally {
  if (browser) await browser.close().catch(() => undefined);
  app.kill();
}
