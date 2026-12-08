import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const appPath = resolve(process.argv[2] ?? 'src-tauri/target/x86_64-pc-windows-msvc/release/uncrewed-systems-lab.exe');
const port = '48332';
const endpoint = 'http://127.0.0.1:' + port;
async function reachable() {
  try { return (await fetch(endpoint + '/json/version', { signal: AbortSignal.timeout(950) })).ok; }
  catch { return false; }
}
assert.equal(await reachable(), false, 'The desktop test requires an unused local debug port');
await mkdir('.local', { recursive: true });
const profile = await mkdtemp(resolve('.local/field-webview-'));
const app = spawn(appPath, [], {
  windowsHide: true, stdio: 'ignore',
  env: { ...process.env, WEBVIEW2_USER_DATA_FOLDER: profile, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port },
});
let browser, startupError;
app.on('error', error => { startupError = error; });
try {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (startupError) throw startupError;
    if (await reachable()) break;
    await delay(420);
  }
  browser = await chromium.connectOverCDP(endpoint, { timeout: 16000 });
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? await context.waitForEvent('page', { timeout: 18000 });
  const errors = [], external = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && /WebGLProgram|framebuffer|GLTFLoader/i.test(message.text())) errors.push(message.text());
  });
  page.on('request', request => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && !['tauri.localhost','ipc.localhost'].includes(url.hostname)) external.push(url.hostname);
  });
  await page.getByRole('heading', { name: '田野作业' }).waitFor({ timeout: 22000 });
  await page.getByRole('button', { name: '退出全屏' }).waitFor({ timeout: 18000 });
  const title = '基于小语言模型的无人系统仿真平台';
  assert.equal(await page.title(), title);
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight,
    fullscreen: innerWidth >= screen.width - 2 && innerHeight >= screen.height - 2,
    scroll: document.documentElement.scrollHeight - innerHeight }));
  assert.equal(viewport.fullscreen, true);
  assert.equal(viewport.scroll, 0);
  const screenshots = 'experiments/screenshots';
  await mkdir(screenshots, { recursive: true });
  const capture = name => page.screenshot({ path: join(screenshots, name + '.png'), animations: 'disabled', timeout: 22000 });
  await page.locator('.base-hero img').evaluate(img => img.decode());
  await capture('field-home');

  const tested = [];
  for (const step of [
    { card: '平原农田', units: 5, plan: '地头掉头', phrase: '让两架无人机喷洒农药，三辆无人车补播四块田，做完返场' },
    { card: '丘陵牧场', units: 7, plan: '路线最大坡度', phrase: '用两架无人机运饲料、两辆无人车送料，三只机器狗给四处饮水槽补给' },
    { card: '山地林场', units: 5, plan: '路线最大坡度', phrase: '两架无人机把工具吊运到林间，三只机器狗巡查四处林道' },
  ]) {
    await page.locator('.base-field').getByText(step.card, { exact: true }).click();
    const surface = page.locator('canvas[data-renderer=three]');
    await surface.waitFor();
    const rect = await surface.boundingBox();
    assert.deepEqual([rect.width, rect.height], [viewport.width, viewport.height]);
    const input = page.getByRole('textbox', { name: '任务指令' });
    await page.getByRole('button', { name: '收起对话' }).click();
    await input.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: '打开对话' }).click();
    await input.fill(step.phrase);
    await page.getByRole('button', { name: '发送指令' }).click();
    await page.waitForFunction(() => document.querySelector('.radio-action button')?.disabled === false, null, { timeout: 46000 });
    await page.getByRole('button', { name: '选择场景' }).getByText(step.card, { exact: true }).waitFor();
    const options = page.getByRole('combobox', { name: '选择设备' });
    assert.equal(await options.getByRole('option').count(), step.units);
    await page.getByRole('button', { name: '优化方案', exact: true }).click();
    await page.locator('.plan-panel').getByText(step.plan).waitFor();
    await page.getByRole('button', { name: '优化方案', exact: true }).click();
    if (step.card === '山地林场') {
      await options.selectOption('DOG-01');
      await page.getByRole('button', { name: '跟随视角' }).click();
      await delay(950);
      await capture('field-b2');
    }
    tested.push({ name: step.card, units: step.units, plan: true });
    await page.getByRole('button', { name: '返回主页' }).click();
  }

  await page.getByRole('button', { name: '机器人训练' }).click();
  const training = page.getByRole('region', { name: '四足负重训练' });
  await training.getByRole('button', { name: '开始训练' }).click();
  await training.getByText('训练中', { exact: true }).waitFor({ timeout: 16000 });
  await page.waitForFunction(() => {
    const status = document.querySelector('.train-status')?.getAttribute('data-status');
    return status === 'completed' || status === 'failed' || Boolean(document.querySelector('.train-error'));
  }, null, { timeout: 135000 });
  const trainingStatus = await training.locator('.train-status').innerText();
  const log = await page.locator('.train-console').allTextContents();
  assert.equal(trainingStatus, '训练完成', JSON.stringify(log));
  assert.match(await training.locator('.train-evaluation').innerText(), /本次策略评估/);
  assert.match(await training.locator('.train-evaluation').innerText(), /3\s*\/\s*3/);
  await capture('field-training');
  await page.getByRole('button', { name: /SuperMimic/ }).click();
  await page.getByRole('heading', { name: 'G1 参考动作跟踪' }).waitFor();
  assert.equal(await page.getByRole('button', { name: '开始训练' }).isDisabled(), true);

  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  const exit = new Promise((done, fail) => {
    const timeout = setTimeout(() => fail(new Error('Closing the app did not exit')), 16000);
    app.once('exit', code => { clearTimeout(timeout); done(code); });
  });
  await page.getByRole('button', { name: '退出软件' }).click({ noWaitAfter: true });
  assert.equal(await exit, 0);
  const report = { checkedAt: new Date().toISOString(), runtime: 'Tauri / WebView2', title, viewport, fullscreenCanvas: true,
    radioCollapses: true, closedFromTopRight: true, tested, b2NativeTraining: { profile: 'forest', passed: 3, tests: 3 },
    superMimicEntry: true, superMimicCudaRun: false };
  await writeFile('experiments/desktop-verification.json', JSON.stringify(report, null, 2) + '\n');
  console.log(report);
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (app.exitCode === null) app.kill();
}
