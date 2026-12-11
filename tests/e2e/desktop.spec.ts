import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const shipping = '用四架无人机把所有邮包送到各岛，送完回来';

async function enterFarm(page: Page) {
  await page.getByRole('button', { name: '陆地作业', exact: true }).click();
  await page.getByRole('button', { name: '进入场景', exact: true }).click();
}

test('the live mission lobby previews all sites without starting a task and opens full-viewport play', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('基于小语言模型的无人系统仿真平台');
  const brief = page.getByRole('heading', { name: '花带果园' });
  await expect(brief).toBeVisible();
  expect(await brief.evaluate(node => Number.parseFloat(getComputedStyle(node).fontSize))).toBeLessThanOrEqual(22);
  await expect(page.locator('.base-brand')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const preview = page.locator('.scene-preview canvas[data-drawn=true]');
  await expect(preview).toBeVisible();
  const map = page.getByRole('complementary', { name: '作业地图' });
  const anchor = map.getByRole('button', { name: '定位作业点 2', exact: true });
  await anchor.click();
  await expect(anchor).toHaveAttribute('aria-pressed', 'true');
  await map.getByRole('button', { name: '复位预览视角' }).click();
  await expect(anchor).toHaveAttribute('aria-pressed', 'false');
  await page.setViewportSize({ width: 860, height: 640 });
  const rack = page.getByRole('group', { name: '任务场景', exact: true });
  const lobbyCategories = {
    '生态共生': ['花带果园', '混播轮牧', '林地更新', '稻鱼共作', '桑蚕鱼循环'],
    '陆地作业': ['平原农田', '丘陵牧场', '山地林场', '草原风场'],
    '水域调查': ['海湾测绘', '河口采样', '港池巡检', '海峡测流', '潮滩生态观测', '漂浮物追踪'],
    '运输与演练': ['岛间邮航', '港内箱货转运', '湖面续航', '通信恢复演练'],
  };
  for (const [group, names] of Object.entries(lobbyCategories)) {
    await page.getByRole('button', { name: group, exact: true }).click();
    for (const name of names) await expect(rack.getByRole('button', { name, exact: true })).toBeInViewport();
  }
  const aerial = rack.getByRole('button', { name: '岛间邮航', exact: true });
  await aerial.press('ArrowRight');
  await expect(page.getByRole('heading', { name: '港内箱货转运' })).toBeVisible();
  await expect(preview).toBeVisible();
  await expect(page.locator('.game-stage')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
  await page.getByRole('button', { name: '机器人训练' }).click();
  await page.getByRole('button', { name: /SuperMimic/ }).click();
  await expect(page.getByRole('heading', { name: 'G1 参考动作跟踪' })).toBeVisible();
  await page.getByRole('button', { name: '作业大厅' }).click();
  await enterFarm(page);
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
  await expect.poll(measure).toEqual({ surface: true, scroll: 0 });
  await page.getByRole('button', { name: '选择场景' }).click();
  await expect(page.getByRole('tab', { name: '农业' })).toHaveAttribute('aria-selected', 'true');
  const scenes = {
    生态共生: ['花带果园', '混播轮牧', '林地更新', '稻鱼共作', '桑蚕鱼循环'],
    农业: ['平原农田'],
    牧业: ['丘陵牧场'],
    林业: ['山地林场'],
    风电: ['草原风场'],
    运输: ['岛间邮航', '港内箱货转运'],
    测绘巡检: ['海湾测绘', '港池巡检'],
    水域观测: ['河口采样', '海峡测流', '潮滩生态观测'],
    漂浮物: ['漂浮物追踪'],
    设备演练: ['湖面续航', '通信恢复演练'],
  };
  for (const [use, places] of Object.entries(scenes)) {
    await page.getByRole('tab', { name: use }).click();
    await expect(page.locator('.scene-choice-name b')).toHaveText(places);
  }
  await page.getByRole('tab', { name: '运输' }).click();
  await page.getByRole('button', { name: /港内箱货转运/ }).click();
  await expect(page.getByRole('button', { name: '选择场景' })).toContainText('港内箱货转运');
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
  await enterFarm(page);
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
  await expect(record.getByText('岛间邮航', { exact: true })).toBeVisible();
  const file = page.waitForEvent('download');
  await record.getByRole('button', { name: '导出实验' }).click();
  const result = JSON.parse(await readFile(await (await file).path(), 'utf8'));
  expect(result.config.interpretation.source.version).toBe('mission-encoder-v5');
  expect(result.config.fleet).toEqual({ uav: 4, usv: 0 });
  expect(result.observations.filter((item: { kind: string }) => item.kind === 'delivery')).toHaveLength(6);
  expect(new Set(result.observations.map((item: { vehicleId: string }) => item.vehicleId)).size).toBe(4);
  await record.getByRole('button', { name: /岛间邮航/ }).click();
  await page.getByRole('slider', { name: '回放时间' }).press('End');
  await expect(page.locator('.game-progress-count')).toHaveText(/6\s*\/\s*6/);
  expect(issues).toEqual([]);
});

test('debris scene keeps the mixed fleet and object camera after the game layout change', async ({ page }) => {
  await page.goto('/');
  await enterFarm(page);
  await page.getByRole('button', { name: '选择场景' }).click();
  await page.getByRole('tab', { name: '漂浮物' }).click();
  await page.getByRole('button', { name: /漂浮物追踪/ }).click();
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

test('the local model assigns crop spraying and separate ground seeding', async ({ page }) => {
  await page.goto('/');
  await enterFarm(page);
  const menu = page.getByRole('button', { name: '选择场景' });
  await expect(menu).toContainText('平原农田');
  const command = page.getByRole('textbox', { name: '任务指令' });
  await command.fill('让两架无人机喷洒农药，三辆无人车补播四块田，做完返场');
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
  expect(experiment.config.interpretation.source.version).toBe('mission-encoder-v5');
  expect(experiment.observations.filter((row: { kind: string }) => row.kind === 'row-seeding')).toHaveLength(4);
  expect(experiment.observations.filter((row: { kind: string }) => row.kind === 'crop-spray')).toHaveLength(4);
});

test('the orchard supports a no-spray instruction, ecological policy comparison and replay', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '花带果园', exact: true })).toBeVisible();
  const orchard = page.getByRole('group', { name: '任务场景', exact: true }).getByRole('button', { name: /^花带果园/ });
  await expect(orchard).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '进入场景', exact: true }).click();
  await expect(page.getByRole('button', { name: '选择场景', exact: true })).toContainText('花带果园');
  const panel = page.getByRole('complementary', { name: '生态观测' });
  await expect(panel.getByText('访花活跃', { exact: true })).toBeVisible();
  await expect(panel).toHaveAttribute('data-day', '0');
  await page.getByRole('textbox', { name: '任务指令' }).fill('派两架无人机给四排果树送物资，保护野蜂，不喷洒');
  await page.getByRole('button', { name: '发送指令' }).click();
  const start = page.getByRole('button', { name: '开始任务', exact: true });
  await expect(start).toBeEnabled({ timeout: 42000 });
  const plan = page.getByRole('button', { name: '优化方案', exact: true });
  await plan.click();
  const strategies = page.getByRole('group', { name: '生态作业策略' });
  await expect(strategies.getByRole('button', { name: /保育作业/ })).toHaveAttribute('aria-pressed', 'true');
  await strategies.getByRole('button', { name: /连续作业/ }).click();
  await expect(strategies.getByRole('button', { name: /连续作业/ })).toHaveAttribute('aria-pressed', 'true');
  await plan.click();
  await start.click();
  await page.getByRole('button', { name: '运行至结束' }).click();
  await expect(panel).toHaveAttribute('data-day', '14');
  await page.getByRole('button', { name: '任务记录', exact: true }).click();
  const archive = page.getByRole('dialog', { name: '任务记录' });
  const download = page.waitForEvent('download');
  await archive.getByRole('button', { name: '导出实验', exact: true }).click();
  const result = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(result.config.spray).toBe('off');
  expect(result.config.ecoPolicy).toBe('quick');
  expect(result.observations.every((item: { kind: string }) => item.kind !== 'orchard-spray')).toBe(true);
  await archive.getByRole('button', { name: /花带果园/ }).click();
  await expect(panel).toHaveAttribute('data-day', '0');
  await page.getByRole('slider', { name: '回放时间' }).press('End');
  await expect(panel).toHaveAttribute('data-day', '14');
});
