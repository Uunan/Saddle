import { chromium, expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startMockServer } from './mock-server';

test('loads dist-test extension and mounts shell overlay on localhost', async () => {
  const mockRoot = path.resolve(process.cwd(), 'test/mock-hosts');
  const server = await startMockServer(mockRoot);
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'saddle-e2e-'));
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
    const host = page.locator('#saddle-overlay-host');
    await expect(host).toBeVisible();
    const heading = host.locator('h1');
    await expect(heading).toHaveText('Saddle');
  } finally {
    await context.close();
    await server.close();
    await fs.rm(userDataDir, { recursive: true, force: true });
  }
});
