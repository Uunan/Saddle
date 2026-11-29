import { chromium, expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startMockServer } from './mock-server';

const HOSTS = [
  { route: 'chatgpt', badge: 'ChatGPT' },
  { route: 'gemini', badge: 'Gemini' },
  { route: 'claude', badge: 'Claude' },
  { route: 'aistudio', badge: 'AI Studio' },
] as const;

for (const host of HOSTS) {
  test(`core landing-page scenario works end-to-end on ${host.badge} mock`, async () => {
    const mockRoot = path.resolve(process.cwd(), 'test/mock-hosts');
    const server = await startMockServer(mockRoot);
    const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), `saddle-e2e-${host.route}-`));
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
      await page.goto(`${server.url}/${host.route}/`);

      await page.locator('#saddle-toast-host').getByRole('button', { name: 'Aç', exact: true }).click();
      const overlay = page.locator('#saddle-overlay-host');
      await expect(overlay).toBeVisible();
      await expect(overlay.getByText(`Bağlı: ${host.badge}`)).toBeVisible();

      await overlay.getByRole('button', { name: 'Klasör seç' }).click();
      const composer = overlay.locator('textarea.composer-textarea');
      await expect(composer).toBeEnabled();

      await overlay.getByRole('button', { name: 'Otomatik', exact: true }).click();
      await composer.fill('make a landing page');
      await overlay.getByRole('button', { name: 'Gönder' }).click();

      await expect(overlay.locator('.action-card').first()).toBeVisible();

      const indexHtml = await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('saddle-workspace', { create: false });
        const fh = await dir.getFileHandle('index.html', { create: false });
        return await (await fh.getFile()).text();
      });
      expect(indexHtml).toContain('Saddle Demo');
    } finally {
      await context.close();
      await server.close();
      await fs.rm(userDataDir, { recursive: true, force: true });
    }
  });
}
