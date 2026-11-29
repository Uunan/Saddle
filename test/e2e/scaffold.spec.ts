import { chromium, expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startMockServer } from './mock-server';

test('activation toast, overlay UI shell, event isolation, reload restore, and never-ask persistence', async () => {
  const mockRoot = path.resolve(process.cwd(), 'test/mock-hosts');
  const server = await startMockServer(mockRoot);
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'saddle-e2e-m2-'));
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

    // 1. Toast appears with Turkish prompt
    const toastHost = page.locator('#saddle-toast-host');
    await expect(toastHost).toBeVisible();
    await expect(toastHost.getByText('Saddle açılsın mı?')).toBeVisible();

    // 2. Clicking "Aç" opens the full-screen UI shell
    await toastHost.getByRole('button', { name: 'Aç', exact: true }).click();
    const overlay = page.locator('#saddle-overlay-host');
    await expect(overlay).toBeVisible();
    await expect(overlay.getByText('Bağlı: ChatGPT · hazır')).toBeVisible();

    // 3. Pick OPFS project folder & verify event isolation: typing "/" inside Saddle composer must NOT trigger host listener
    await overlay.getByRole('button', { name: 'Klasör seç' }).click();
    const composer = overlay.locator('textarea.composer-textarea');
    await composer.click();
    await composer.type('/help');
    await expect(composer).toHaveValue('/help');
    const hostCount = await page.evaluate(() => (window as unknown as { __hostShortcutCount: number }).__hostShortcutCount);
    expect(hostCount).toBe(0);

    // 4. Esc must NOT close the overlay
    await page.keyboard.press('Escape');
    await expect(overlay).toBeVisible();

    // 5. Page reload restores overlay via sessionStorage
    await page.reload();
    await expect(overlay).toBeVisible();

    // 6. Language switch in Settings works and explicit close button unmounts overlay
    await overlay.getByRole('button', { name: 'Ayarlar' }).first().click();
    await overlay.locator('#saddle-lang').selectOption('en');
    await expect(overlay.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    // Switch back to Turkish
    await overlay.locator('#saddle-lang').selectOption('tr');
    await overlay.getByRole('dialog', { name: 'Ayarlar' }).getByRole('button', { name: 'Kapat', exact: true }).click();

    await overlay.locator('.topbar').getByRole('button', { name: 'Kapat', exact: true }).click();
    await expect(overlay).toHaveCount(0);

    // 7. Reload -> toast appears -> "Bu sitede bir daha sorma" persists across reload
    await page.reload();
    await expect(toastHost).toBeVisible();
    await toastHost.getByRole('button', { name: 'Bu sitede bir daha sorma' }).click();
    await expect(toastHost).toHaveCount(0);

    await page.reload();
    await page.waitForTimeout(500);
    await expect(toastHost).toHaveCount(0);
    await expect(overlay).toHaveCount(0);
  } finally {
    await context.close();
    await server.close();
    await fs.rm(userDataDir, { recursive: true, force: true });
  }
});
