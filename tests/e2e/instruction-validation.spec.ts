import { expect, test, type Page } from '@playwright/test';

async function enterFarm(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '陆地作业', exact: true }).click();
  await page.getByRole('button', { name: '进入场景', exact: true }).click();
}

test('rejected instructions stay editable and cannot be launched as a draft', async ({ page }) => {
  const modelLoads: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.endsWith('/models/manifest.json')) modelLoads.push(request.url()); });
  await enterFarm(page);

  const input = page.getByRole('textbox', { name: '任务指令' });
  const start = page.getByRole('button', { name: '开始任务', exact: true });
  const send = async (text: string) => { await input.fill(text); await input.press('Enter'); };
  for (const [instruction, message] of [
    ['请帮我写一篇关于海湾测绘的文章', '请输入要执行的仿真任务'],
    ['派7架无人机投递6件邮包', '无人机数量须为 1–6 的整数'],
    ['派3架无人机采4处河口水样', '河口采样支持无人艇'],
    ['派两艘无人艇取样，完成后返航，原地结束', '返程要求有冲突'],
  ]) {
    await send(instruction);
    await expect(page.locator('#radio-feedback')).toContainText(message);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveValue(instruction);
    await expect(start).toHaveCount(0);
  }
  expect(modelLoads).toEqual([]);

  const valid = '派４架无人机投递六件邮包，送完返航';
  await send(valid);
  await expect(start).toBeEnabled({ timeout: 42000 });
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await expect(page.getByText('4架无人机 · 6件货物', { exact: true })).toBeVisible();
  expect(modelLoads).toHaveLength(1);

  await send('派4架无人机投递0件邮包');
  await expect(page.getByText('货物数量须为 1–6 的整数', { exact: true })).toBeVisible();
  await expect(start).toHaveCount(0);
  await expect(page.getByRole('button', { name: '选择场景', exact: true })).toContainText('平原农田');
  await send(valid);
  await expect(start).toBeEnabled({ timeout: 42000 });
  await start.click();
  await expect(page.getByText('执行中', { exact: true })).toBeVisible();
  await send('开始！');
  await expect(page.getByText('任务正在执行', { exact: true })).toBeVisible();
  await send('运行至结束');
  await expect(page.getByText('任务完成', { exact: true })).toBeVisible();
  await expect(page.locator('.game-progress-count')).toHaveText(/6\s*\/\s*6/);
});

test('a failed route preview reports the planning reason and blocks the start command', async ({ page }) => {
  await page.route('**/assets/simulation.worker-*.js', async route => {
    const response = await route.fetch();
    const rejectDraft = `
      const publishSnapshot = self.postMessage.bind(self);
      let rejectedEpoch;
      self.addEventListener('message', ({ data }) => {
        if (data.type === 'reset' && data.config.interpretation) rejectedEpoch = data.epoch;
      });
      self.postMessage = message => {
        if (message.type === 'snapshot' && message.epoch === rejectedEpoch) {
          message.snapshot.status = 'failed';
          message.snapshot.logs.push({ t: 0, level: 'error', text: '目标 (5, 7) 无满足净距的路径' });
        }
        publishSnapshot(message);
      };
    `;
    await route.fulfill({ response, body: rejectDraft + await response.text() });
  });
  await enterFarm(page);
  const input = page.getByRole('textbox', { name: '任务指令' });
  const instruction = '派四架无人机投递六件邮包，送完返航';
  await input.fill(instruction);
  await input.press('Enter');
  await expect(page.locator('#radio-feedback')).toContainText('无满足净距的路径', { timeout: 42000 });
  await expect(input).toHaveValue(instruction);
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: '开始任务', exact: true })).toHaveCount(0);
  await input.fill('开始');
  await input.press('Enter');
  await expect(input).toHaveValue(instruction);
  await expect(page.getByText('任务终止', { exact: true })).toBeVisible();
});
