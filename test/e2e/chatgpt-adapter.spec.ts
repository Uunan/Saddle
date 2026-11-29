import { chromium, expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startMockServer } from './mock-server';

test('ChatGPT adapter diagnostics selfCheck and test ping work end-to-end', async () => {
  const mockRoot = path.resolve(process.cwd(), 'test/mock-hosts');
  const server = await startMockServer(mockRoot);
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'saddle-e2e-m3-'));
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
    await page.goto(`${server.url}/chatgpt/`);

    await page.locator('#saddle-toast-host').getByRole('button', { name: 'Aç', exact: true }).click();
    const overlay = page.locator('#saddle-overlay-host');
    await expect(overlay).toBeVisible();

    // Open Settings -> Diagnostics
    await overlay.getByRole('button', { name: 'Ayarlar' }).first().click();
    await overlay.getByRole('tab', { name: 'Tanılama' }).click();

    // Verify selector table shows composer and sendButton as found
    const diagTable = overlay.locator('.diag-table');
    await expect(diagTable).toBeVisible();
    await expect(diagTable.locator('tr', { hasText: 'composer' })).toContainText('Bulundu');
    await expect(diagTable.locator('tr', { hasText: 'sendButton' })).toContainText('Bulundu');

    // Run Send test ping
    await overlay.getByRole('button', { name: 'Test pingi gönder' }).click();
    const pingReport = overlay.locator('.ping-report');
    await expect(pingReport).toBeVisible();
    await expect(pingReport).toContainText('Test Ping: PASS');
    await expect(pingReport).toContainText('Reply preview: pong');
  } finally {
    await context.close();
    await server.close();
    await fs.rm(userDataDir, { recursive: true, force: true });
  }
});
