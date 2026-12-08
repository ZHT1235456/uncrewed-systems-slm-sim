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
  const externalRequests = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && !['tauri.localhost', 'ipc.localhost'].includes(url.hostname)) externalRequests.push(url.hostname);
  });
  await page.getByRole('heading', { name: '用一句话下达仿真任务' }).waitFor({ timeout: 22000 });
  assert.equal(await page.title(), '基于小语言模型的无人系统仿真平台');
  await page.locator('.window-controls[data-window-ready=true]').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: '退出全屏' }).waitFor({ timeout: 12000 });
  const nativeSize = await page.evaluate(() => ({ full: innerWidth >= screen.width - 2 && innerHeight >= screen.height - 2,
    width: innerWidth, height: innerHeight, screenWidth: screen.width, screenHeight: screen.height }));
  assert.equal(nativeSize.full, true, 'The initial window covers the display');
  await page.locator('canvas[data-renderer=three]').waitFor({ timeout: 18000 });
  await page.getByRole('button', { name: '协同测绘', exact: true }).click();
  await mkdir('experiments/screenshots', { recursive: true });
  await page.waitForTimeout(360);
  await page.screenshot({ path: 'experiments/screenshots/native.png', timeout: 16000 });
  await page.getByRole('button', { name: '退出全屏' }).click();
  await page.getByRole('button', { name: '进入全屏' }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: '进入全屏' }).click();
  await page.getByRole('button', { name: '退出全屏' }).waitFor({ timeout: 10000 });
  const instruction = await page.getByRole('textbox', { name: '自然语言任务指令' }).inputValue();
  await page.getByRole('button', { name: '用本地模型解析' }).click();
  const confirm = page.getByRole('button', { name: '确认并运行仿真' });
  const review = page.getByRole('region', { name: '确认任务方案' });
  await confirm.waitFor({ timeout: 35000 });
  await review.getByRole('heading', { name: '双域测绘' }).waitFor();
  const inference = (await review.locator('.solution-note .mono').innerText()).trim();
  assert.match(inference, /^\d+(\.\d+)? ms$/);
  await review.getByText('解析与规划详情', { exact: true }).click();
  const model = await review.getByText(/ONNX INT8/).innerText();
  assert.match(await review.getByLabel('原始解析输出').innerText(), /"platform": "both"/);
  await review.getByText('解析与规划详情', { exact: true }).click();
  await page.getByText('任务约束已校验，参考航线已生成').waitFor({ timeout: 18000 });
  await confirm.click();
  await page.getByRole('button', { name: '运行至结束' }).click({ timeout: 12000 });
  await page.getByText('已完成', { exact: true }).waitFor({ timeout: 18000 });
  await page.getByRole('button', { name: '查看本次记录' }).click();
  await page.getByRole('cell', { name: '8/8', exact: true }).first().waitFor({ timeout: 15000 });
  assert.equal(await page.getByLabel('原始任务指令').innerText(), instruction);
  await page.getByRole('button', { name: '回放', exact: true }).click();
  await page.getByRole('heading', { name: '实验回放' }).waitFor({ timeout: 12000 });
  await page.getByRole('button', { name: '项目管理', exact: true }).click();
  await page.getByText('已写入本地', { exact: true }).waitFor({ timeout: 12000 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '实验记录', exact: true }).click();
  await page.getByRole('cell', { name: '8/8', exact: true }).first().waitFor({ timeout: 18000 });
  assert.equal(await page.getByLabel('原始任务指令').innerText(), instruction);
  await page.getByRole('button', { name: '任务工作台', exact: true }).click();
  await page.getByRole('button', { name: '漂浮物', exact: true }).click();
  await page.getByRole('button', { name: '用本地模型解析' }).click();
  await confirm.waitFor({ timeout: 35000 });
  await review.getByRole('heading', { name: '漂浮物追踪' }).waitFor();
  const objectCamera = page.getByRole('combobox', { name: '观察漂浮物' });
  assert.equal(await objectCamera.getByRole('option').count(), 5);
  await objectCamera.selectOption('3');
  await page.getByText(/^(0\.5|1|2) m$/, { exact: true }).waitFor({ timeout: 14000 });
  await page.getByRole('button', { name: '复位视角' }).click();
  await confirm.click();
  await page.getByRole('button', { name: '运行至结束' }).click({ timeout: 12000 });
  await page.getByText('已完成', { exact: true }).waitFor({ timeout: 18000 });
  await page.locator('.mission-readout').getByText('4/4', { exact: true }).last().waitFor();
  await page.screenshot({ path: 'experiments/screenshots/debris-native.png', animations: 'disabled', timeout: 16000 });
  await page.getByRole('button', { name: '查看本次记录' }).click();
  await page.getByRole('cell', { name: '近距核验', exact: true }).last().waitFor();
  assert.equal(await page.getByRole('cell', { name: '定位漂浮物', exact: true }).count(), 4);
  assert.equal(await page.getByRole('cell', { name: '近距核验', exact: true }).count(), 4);
  assert.deepEqual(externalRequests, []);
  assert.deepEqual(errors, []);
  const title = await page.title();
  const exit = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Exit control did not close the app')), 15000);
    app.once('exit', code => { clearTimeout(timer); resolve(code); });
  });
  await page.getByRole('button', { name: '退出软件' }).click({ noWaitAfter: true });
  assert.equal(await exit, 0);
  const result = { checkedAt: new Date().toISOString(), runtime: 'Tauri / WebView2', title,
    webgl: true, offlineInference: { model, elapsed: inference, instruction }, simulation: 'completed 8/8', savedAndRestored: true,
    recordsOriginalInstruction: true, replay: true, debris: { modeled: 4, aerialDetections: 4, closeVerifications: 4 },
    defaultFullscreen: true, size: nativeSize, toggledFullscreen: true, closedFromTopRight: true };
  await writeFile('experiments/desktop-verification.json', `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  console.log(result);
} finally {
  if (browser) await browser.close().catch(() => undefined);
  app.kill();
}
