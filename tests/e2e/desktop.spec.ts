import { expect, test } from '@playwright/test';

test('runs, archives, exports and replays a simulation', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('基于小语言模型的无人系统仿真平台');
  await expect(page.locator('canvas[data-renderer=three]')).toBeVisible();
  await expect(page.getByText('任务约束已校验，参考航线已生成')).toBeVisible();
  await page.screenshot({ path: 'experiments/screenshots/simulation.png' });
  await page.getByRole('button', { name: '俯视视角' }).click();
  await expect(page.getByRole('button', { name: '俯视视角' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '开始实验' }).click();
  await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '暂停', exact: true }).click();
  await expect(page.getByRole('button', { name: '继续实验' })).toBeVisible();
  await page.getByRole('button', { name: '运行至结束' }).click();
  await expect(page.getByText('已完成', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '科研结果', exact: true }).click();
  await expect(page.getByRole('cell', { name: '8/8', exact: true })).toBeVisible();
  const exportFile = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  expect((await exportFile).suggestedFilename()).toMatch(/\.csv$/);
  await page.getByRole('button', { name: '回放', exact: true }).click();
  await expect(page.getByRole('heading', { name: '实验回放' })).toBeVisible();
  await expect(page.getByRole('slider', { name: '回放时间' })).toBeVisible();
});

test('executes the bundled INT8 encoder and applies its structured mission', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: '智能任务', exact: true }).click();
  await page.getByRole('button', { name: '解析指令' }).click();
  await expect(page.getByRole('button', { name: '载入模型任务' })).toBeVisible({ timeout: 40000 });
  await expect(page.getByRole('columnheader', { name: '小语言模型', exact: true })).toBeVisible();
  await expect(page.getByText(/推理 [\d.]+ ms/)).toBeVisible();
  await page.screenshot({ path: 'experiments/screenshots/mission.png' });
  await page.getByRole('button', { name: '载入模型任务' }).click();
  await expect(page.getByRole('heading', { name: '三维仿真工作台' })).toBeVisible();
  await page.getByRole('button', { name: '运行至结束' }).click();
  await expect(page.getByText('已完成', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('filters data, edits a scene and restores the saved project', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '数据集管理', exact: true }).click();
  await expect(page.getByText('6,080', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: '数据划分' }).selectOption('test');
  await expect(page.getByText(/576 条/)).toBeVisible();
  await page.getByRole('button', { name: '三维仿真', exact: true }).click();
  await page.getByRole('button', { name: '场景编辑' }).click();
  await page.getByLabel('场景名称', { exact: true }).fill('复现校验场景');
  await page.getByLabel('随机种子', { exact: true }).fill('743');
  await page.getByRole('button', { name: '应用并重置' }).click();
  await expect(page.getByText('BAY-01 / SEED 743')).toBeVisible();
  await page.getByRole('button', { name: '项目工作台', exact: true }).click();
  await expect(page.getByText('已写入本地')).toBeVisible();
  await page.reload();
  await expect(page.getByText('BAY-01 / SEED 743')).toBeVisible();
});
