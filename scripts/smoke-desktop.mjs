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
  const brief = page.getByRole('heading', { name: '花带果园', exact: true });
  await brief.waitFor({ timeout: 22000 });
  await page.getByRole('button', { name: '退出全屏' }).waitFor({ timeout: 18000 });
  const title = '基于小语言模型的无人系统仿真平台';
  assert.equal(await page.title(), title);
  const briefFontPx = await brief.evaluate(node => Number.parseFloat(getComputedStyle(node).fontSize));
  const brandBackground = await page.locator('.base-brand').evaluate(node => getComputedStyle(node).backgroundColor);
  assert.ok(briefFontPx <= 22);
  assert.equal(brandBackground, 'rgba(0, 0, 0, 0)');
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight,
    fullscreen: innerWidth >= screen.width - 2 && innerHeight >= screen.height - 2,
    scroll: document.documentElement.scrollHeight - innerHeight }));
  assert.equal(viewport.fullscreen, true);
  assert.equal(viewport.scroll, 0);
  const screenshots = 'experiments/screenshots';
  await mkdir(screenshots, { recursive: true });
  const capture = name => page.screenshot({ path: join(screenshots, name + '.png'), animations: 'disabled', timeout: 22000 });
  const preview = page.locator('.scene-preview canvas[data-drawn=true]');
  await preview.waitFor({ timeout: 20000 });
  const previewBounds = await preview.boundingBox();
  assert.deepEqual([previewBounds.width, previewBounds.height], [viewport.width, viewport.height]);
  await delay(530);
  await capture('mission-lobby');
  const map = page.getByRole('complementary', { name: '作业地图' });
  const marker = map.getByRole('button', { name: '定位作业点 2', exact: true });
  await marker.click();
  assert.equal(await marker.getAttribute('aria-pressed'), 'true');
  await map.getByRole('button', { name: '复位预览视角' }).click();
  assert.equal(await marker.getAttribute('aria-pressed'), 'false');
  await page.getByRole('button', { name: '水域调查', exact: true }).click();
  await page.getByRole('heading', { name: '海湾测绘', exact: true }).waitFor();
  await preview.waitFor({ timeout: 20000 });
  await delay(410);
  await capture('mission-lobby-coast');
  assert.equal(await page.locator('.game-stage').count(), 0);

  // Enter the active project without replacing its saved scene configuration.
  const resume = page.getByRole('button', { name: /^当前任务 · / });
  if (await resume.count()) await resume.click();
  else await page.getByRole('button', { name: '进入场景', exact: true }).click();

  const surface = page.locator('canvas[data-renderer=three]');
  await surface.waitFor();
  const rect = await surface.boundingBox();
  assert.deepEqual([rect.width, rect.height], [viewport.width, viewport.height]);
  const input = page.getByRole('textbox', { name: '任务指令' });
  await page.getByRole('button', { name: '收起对话' }).click();
  await input.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '打开对话' }).click();

  const tested = [];
  for (const step of [
    { name: '花带果园', units: 4, key: '访花活跃', phrase: '用两架无人机送物资，两辆无人车给四排果树补播护花，保留野蜂访花空间' },
    { name: '混播轮牧', units: 7, key: '牧草覆盖', phrase: '派两架无人机运料、两辆无人车补播白三叶，三只机器狗查四处轮休围栏' },
    { name: '林地更新', units: 5, key: '补植存活', phrase: '用两架无人机运树苗，三只机器狗在四处样地补植，保护表土' },
    { name: '稻鱼共作', units: 4, key: '溶氧指数', phrase: '两辆无人车开四处鱼沟闸，两架无人机给稻田里的鱼送饵料' },
    { name: '桑蚕鱼循环', units: 4, key: '已回用物料', phrase: '两辆无人车运桑叶和塘泥，两架无人机转运蚕沙，完成四口鱼塘的循环' },
  ]) {
    await input.fill(step.phrase);
    await page.getByRole('button', { name: '发送指令' }).click();
    await page.getByRole('button', { name: '选择场景' }).getByText(step.name, { exact: true }).waitFor({ timeout: 46000 });
    await page.waitForFunction(() => document.querySelector('.radio-action button')?.disabled === false, null, { timeout: 46000 });
    const options = page.getByRole('combobox', { name: '选择设备' });
    assert.equal(await options.getByRole('option').count(), step.units);
    const panel = page.getByRole('complementary', { name: '生态观测' });
    await panel.getByText(step.key, { exact: true }).waitFor();
    await page.getByRole('button', { name: '优化方案', exact: true }).click();
    const plans = page.getByRole('group', { name: '生态作业策略' });
    await plans.getByRole('button', { name: /保育作业/ }).waitFor();
    await plans.getByRole('button', { name: /连续作业/ }).waitFor();
    if (step.name === '稻鱼共作') await capture('ecology-native-ricefish');
    await page.getByRole('button', { name: '优化方案', exact: true }).click();
    tested.push({ name: step.name, units: step.units, indicator: step.key, draftReady: true, comparedPlans: 2 });
  }

  await page.getByRole('button', { name: '返回主页' }).click();
  await page.getByRole('button', { name: '机器人训练' }).click();
  await page.getByRole('region', { name: '四足负重训练' }).getByRole('heading', { name: '负重交接与稳姿' }).waitFor();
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
    lobby: { fullscreenPreview: true, previewedSites: ['花带果园', '海湾测绘'], focusAndReset: true, previewRunsTasks: false,
      briefFontPx, brandBackground },
    radioCollapses: true, closedFromTopRight: true, tested, robotTrainingEntries: ['B2', 'SuperMimic'] };
  await writeFile('experiments/desktop-verification.json', JSON.stringify(report, null, 2) + '\n');
  console.log(report);
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (app.exitCode === null) app.kill();
}
