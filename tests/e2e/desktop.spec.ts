import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const shipping = '用四架无人机把所有邮包送到嵊泗，送完回来';

test('opens directly into a full-viewport scene with collapsible radio and use-based locations', async ({ page }) => {
  await page.goto('/');
  const world = page.locator('canvas[data-renderer=three]');
  const command = page.getByRole('textbox', { name: '任务指令' });
  await expect(world).toBeVisible();
  await expect(command).toBeVisible();
  await expect(page.getByText('一句话下达仿真任务')).toHaveCount(0);
  await expect(page.getByText('模型训练', { exact: true })).toHaveCount(0);
  const measure = () => page.evaluate(() => {
    const rect = document.querySelector('canvas[data-renderer]')!.getBoundingClientRect();
    return { surface: Math.abs(rect.height - innerHeight) < 2 && Math.abs(rect.width - innerWidth) < 2,
      scroll: document.documentElement.scrollHeight - innerHeight };
  });
  expect(await measure()).toEqual({ surface: true, scroll: 0 });
  await page.locator('.game-fleet select').getByRole('option').last().waitFor({ state: 'attached' });
  await page.getByRole('button', { name: '收起对话' }).click();
  await expect(command).toHaveCount(0);
  await page.getByRole('button', { name: '打开对话' }).click();
  await expect(command).toBeVisible();
  await page.setViewportSize({ width: 860, height: 640 });
  await expect.poll(measure).toEqual({ surface: true, scroll: 0 });
  await page.getByRole('button', { name: '选择场景' }).click();
  await expect(page.getByRole('tab', { name: '农业' })).toHaveAttribute('aria-selected', 'true');
  const regions = {
    农业: ['黑龙江佳木斯'],
    山地: ['陕西汉中'],
    风电: ['内蒙古乌兰察布'],
    运输: ['浙江舟山', '广东广州'],
    测绘巡检: ['山东青岛', '广东深圳'],
    水域观测: ['上海崇明', '海南海口', '山东东营'],
    漂浮物: ['福建厦门'],
    设备演练: ['江苏无锡', '广东珠海'],
  };
  for (const [use, places] of Object.entries(regions)) {
    await page.getByRole('tab', { name: use }).click();
    await expect(page.locator('.scene-choice-name small')).toHaveText(places);
  }
  await page.getByRole('tab', { name: '运输' }).click();
  await page.getByRole('button', { name: /南沙港箱货转运/ }).click();
  await expect(page.getByRole('button', { name: '选择场景' })).toContainText('南沙港箱货转运');
  await expect(page.getByRole('combobox', { name: '选择设备' }).getByRole('option')).toHaveCount(3);
  expect(await measure()).toEqual({ surface: true, scroll: 0 });
  await expect(world).toBeVisible();
});

test('local model launches an aerial fleet that carries six parcels and records the individual deliveries', async ({ page }) => {
  const issues: string[] = [];
  page.on('pageerror', error => issues.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && /THREE\.WebGLProgram|framebuffer/i.test(message.text())) issues.push(message.text());
  });
  await page.goto('/');
  await expect(page.locator('canvas[data-renderer=three]')).toBeVisible();
  await page.getByRole('textbox', { name: '任务指令' }).fill(shipping);
  await page.getByRole('button', { name: '发送指令' }).click();
  const execute = page.getByRole('button', { name: '开始任务', exact: true });
  await expect(execute).toBeEnabled({ timeout: 42000 });
  await expect(page.getByText('4架无人机 · 6件货物', { exact: true })).toBeVisible();
  await expect(page.getByText('完成后返航', { exact: true })).toBeVisible();
  await expect(page.getByText(shipping, { exact: true })).toHaveCount(0);
  await execute.click();
  await page.getByRole('button', { name: '运行至结束' }).click();
  await expect(page.getByText('任务完成', { exact: true })).toBeVisible();
  await expect(page.locator('.game-progress-count')).toHaveText(/6\s*\/\s*6/);
  await page.getByRole('button', { name: '任务记录' }).click();
  const record = page.getByRole('dialog', { name: '任务记录' });
  await expect(record.getByText('嵊泗岛间邮航', { exact: true })).toBeVisible();
  const file = page.waitForEvent('download');
  await record.getByRole('button', { name: '导出实验' }).click();
  const result = JSON.parse(await readFile(await (await file).path(), 'utf8'));
  expect(result.config.interpretation.source.version).toBe('mission-encoder-v3');
  expect(result.config.fleet).toEqual({ uav: 4, usv: 0 });
  expect(result.observations.filter((item: { kind: string }) => item.kind === 'delivery')).toHaveLength(6);
  expect(new Set(result.observations.map((item: { vehicleId: string }) => item.vehicleId)).size).toBe(4);
  await record.getByRole('button', { name: /嵊泗岛间邮航/ }).click();
  await page.getByRole('slider', { name: '回放时间' }).press('End');
  await expect(page.locator('.game-progress-count')).toHaveText(/6\s*\/\s*6/);
  expect(issues).toEqual([]);
});

test('debris scene keeps the mixed fleet and object camera after the game layout change', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '选择场景' }).click();
  await page.getByRole('tab', { name: '漂浮物' }).click();
  await page.getByRole('button', { name: /厦门湾漂浮物追踪/ }).click();
  await expect(page.getByRole('combobox', { name: '选择设备' }).getByRole('option')).toHaveCount(5);
  const camera = page.getByRole('combobox', { name: '观察漂浮物' });
  await camera.selectOption('3');
  await expect(page.locator('.map-scale b')).toHaveText(/^(0\.5|1|2) m$/);
  await page.getByRole('button', { name: '复位视角' }).click();
  await page.getByRole('textbox', { name: '任务指令' }).fill('开始');
  await page.getByRole('button', { name: '发送指令' }).click();
  await page.getByRole('button', { name: '运行至结束' }).click();
  await expect(page.getByText('任务完成', { exact: true })).toBeVisible();
  await expect(page.locator('.game-progress-count')).toHaveText(/4\s*\/\s*4/);
});

test('the local model assigns a farm mission with aerial surveys and separate tractor work', async ({ page }) => {
  await page.goto('/');
  const menu = page.getByRole('button', { name: '选择场景' });
  await expect(menu).toContainText('建三江智慧农田');
  const command = page.getByRole('textbox', { name: '任务指令' });
  await command.fill('用两架无人机巡田，三辆无人车补播四块田，做完返场');
  await page.getByRole('button', { name: '发送指令' }).click();
  const play = page.getByRole('button', { name: '开始任务', exact: true });
  await expect(play).toBeEnabled({ timeout: 42000 });
  await expect(page.getByText('2架无人机、3辆无人车 · 4块田')).toBeVisible();
  await page.getByRole('button', { name: '优化方案', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '优化方案' }).getByText('地头掉头')).toBeVisible();
  await page.getByRole('button', { name: '优化方案', exact: true }).click();
  await play.click();
  await page.getByRole('button', { name: '运行至结束' }).click();
  await expect(page.locator('.game-progress-count')).toHaveText(/8\s*\/\s*8/);
  await page.getByRole('button', { name: '任务记录' }).click();
  const archive = page.getByRole('dialog', { name: '任务记录' });
  const file = page.waitForEvent('download');
  await archive.getByRole('button', { name: '导出实验' }).click();
  const experiment = JSON.parse(await readFile(await (await file).path(), 'utf8'));
  expect(experiment.config.interpretation.proposed.task).toBe('farm');
  expect(experiment.config.interpretation.source.version).toBe('mission-encoder-v3');
  expect(experiment.observations.filter((row: { kind: string }) => row.kind === 'row-seeding')).toHaveLength(4);
});
