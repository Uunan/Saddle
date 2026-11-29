import { chromium, expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startMockServer } from './mock-server';

test('captures screenshots of key UI states for visual review', async () => {
  const shotsDir = path.resolve(process.cwd(), 'artifacts/screenshots');
  await fs.mkdir(shotsDir, { recursive: true });

  const mockRoot = path.resolve(process.cwd(), 'test/mock-hosts');
  const server = await startMockServer(mockRoot);
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'saddle-e2e-shots-'));
  const extPath = path.resolve(process.cwd(), 'dist-test');

  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      '--headless=new',
      `--disable-extensions-except=${extPath}`,
      `--load-extension=${extPath}`,
    ],
  });

  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1366, height: 860 });
    await page.goto(`${server.url}/chatgpt/`);

    // 1. Toast screenshot
    const toastHost = page.locator('#saddle-toast-host');
    await expect(toastHost).toBeVisible();
    await page.screenshot({ path: path.join(shotsDir, 'toast.png') });

    // 2. Empty state onboarding
    await toastHost.getByRole('button', { name: 'Aç', exact: true }).click();
    const overlay = page.locator('#saddle-overlay-host');
    await expect(overlay).toBeVisible();
    await page.screenshot({ path: path.join(shotsDir, 'empty-state.png') });

    // 3. Active workspace dark with action cards, expanded diff, and file tree
    await overlay.getByRole('button', { name: 'Klasör seç' }).click();
    const composer = overlay.locator('textarea.composer-textarea');
    await expect(composer).toBeEnabled();
    await overlay.getByRole('button', { name: 'Otomatik', exact: true }).click();
    await composer.fill('make a landing page');
    await overlay.getByRole('button', { name: 'Gönder' }).click();
    await expect(overlay.locator('.action-card').first()).toBeVisible();
    await overlay.locator('.action-card-head').first().click();
    await expect(overlay.locator('.diff-view').first()).toBeVisible();
    await page.screenshot({ path: path.join(shotsDir, 'workspace-dark.png') });

    // 4. Diagnostics modal
    await overlay.getByRole('button', { name: 'Ayarlar' }).first().click();
    await overlay.getByRole('tab', { name: 'Tanılama' }).click();
    await expect(overlay.locator('.diag-table')).toBeVisible();
    await page.screenshot({ path: path.join(shotsDir, 'diagnostics.png') });

    // 5. Switch to light theme
    await overlay.getByRole('tab', { name: 'Genel' }).click();
    await overlay.locator('#saddle-theme').selectOption('light');
    await overlay.getByRole('dialog', { name: 'Ayarlar' }).getByRole('button', { name: 'Kapat', exact: true }).click();
    await page.screenshot({ path: path.join(shotsDir, 'workspace-light.png') });

    // 6. Narrow responsive viewport (~920px)
    await page.setViewportSize({ width: 920, height: 760 });
    await page.screenshot({ path: path.join(shotsDir, 'responsive-920.png') });
  } finally {
    await context.close();
    await server.close();
    await fs.rm(userDataDir, { recursive: true, force: true });
  }
});
