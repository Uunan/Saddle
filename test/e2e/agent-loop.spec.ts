import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startMockServer, type MockServer } from './mock-server';

async function seedOpfsFiles(page: Page, files: Record<string, string>, dirName = 'saddle-workspace') {
  await page.evaluate(
    async ({ files: entries, dirName: name }) => {
      const root = await navigator.storage.getDirectory();
      try {
        await root.removeEntry(name, { recursive: true });
      } catch {
        // Folder might not exist yet.
      }
      const dir = await root.getDirectoryHandle(name, { create: true });
      for (const [relPath, content] of Object.entries(entries)) {
        const parts = relPath.split('/');
        const fileName = parts.pop()!;
        let cur = dir;
        for (const seg of parts) {
          cur = await cur.getDirectoryHandle(seg, { create: true });
        }
        const fh = await cur.getFileHandle(fileName, { create: true });
        const w = await fh.createWritable();
        await w.write(content);
        await w.close();
      }
    },
    { files, dirName },
  );
}

async function readOpfsFile(page: Page, relPath: string, dirName = 'saddle-workspace'): Promise<string | null> {
  return page.evaluate(
    async ({ relPath: p, dirName: name }) => {
      try {
        const root = await navigator.storage.getDirectory();
        let cur = await root.getDirectoryHandle(name, { create: false });
        const parts = p.split('/');
        const fileName = parts.pop()!;
        for (const seg of parts) {
          cur = await cur.getDirectoryHandle(seg, { create: false });
        }
        const fh = await cur.getFileHandle(fileName, { create: false });
        const f = await fh.getFile();
        return await f.text();
      } catch {
        return null;
      }
    },
    { relPath, dirName },
  );
}

let server: MockServer;
let userDataDir: string;
let context: BrowserContext;
let page: Page;

test.describe('ChatGPT mock agent-loop scenarios', () => {
  test.beforeAll(async () => {
    const mockRoot = path.resolve(process.cwd(), 'test/mock-hosts');
    server = await startMockServer(mockRoot);
    userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'saddle-e2e-m6-'));
    const extPath = path.resolve(process.cwd(), 'dist-test');

    context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      args: [
        '--headless=new',
        `--disable-extensions-except=${extPath}`,
        `--load-extension=${extPath}`,
      ],
    });
    page = await context.newPage();
    await page.goto(`${server.url}/chatgpt/`);
    await page.locator('#saddle-toast-host').getByRole('button', { name: 'Aç', exact: true }).click();
    const overlay = page.locator('#saddle-overlay-host');
    await expect(overlay).toBeVisible();
    await overlay.getByRole('button', { name: 'Klasör seç' }).click();
    await expect(overlay.locator('textarea.composer-textarea')).toBeEnabled();
  });

  test.afterAll(async () => {
    await context.close();
    await server.close();
    await fs.rm(userDataDir, { recursive: true, force: true });
  });

  test('Sor mode: landing page write, diff cards, approve, and undo', async () => {
    await page.goto(`${server.url}/chatgpt/`);
    await seedOpfsFiles(page, {});
    const overlay = page.locator('#saddle-overlay-host');
    const composer = overlay.locator('textarea.composer-textarea');
    await expect(composer).toBeEnabled();
    await overlay.getByRole('button', { name: 'Sor', exact: true }).click();
    await overlay.getByTitle('Yeni oturum').click();

    await composer.fill('make a landing page');
    await overlay.getByRole('button', { name: 'Gönder' }).click();

    const approvalBox = overlay.locator('.approval-box');
    await expect(approvalBox).toBeVisible();
    await approvalBox.getByRole('button', { name: 'Tümünü uygula' }).click();

    await expect(overlay.locator('.action-card').first()).toBeVisible();
    await overlay.locator('.action-card-head').first().click();
    await expect(overlay.locator('.diff-view').first()).toBeVisible();

    expect(await readOpfsFile(page, 'index.html')).toContain('Saddle Demo');
    expect(await readOpfsFile(page, 'styles.css')).toContain('font-family');
    expect(await readOpfsFile(page, 'app.js')).toContain('console.log');

    await overlay.getByRole('button', { name: 'Geri al' }).click();
    await expect.poll(() => readOpfsFile(page, 'index.html')).toBeNull();
  });

  test('Sor mode: reject leaves folder untouched', async () => {
    await page.goto(`${server.url}/chatgpt/`);
    await seedOpfsFiles(page, {});
    const overlay = page.locator('#saddle-overlay-host');
    const composer = overlay.locator('textarea.composer-textarea');
    await expect(composer).toBeEnabled();
    await overlay.getByRole('button', { name: 'Sor', exact: true }).click();
    await overlay.getByTitle('Yeni oturum').click();

    await composer.fill('make a landing page');
    await overlay.getByRole('button', { name: 'Gönder' }).click();
    const approvalBox = overlay.locator('.approval-box');
    await expect(approvalBox).toBeVisible();
    await approvalBox.getByRole('button', { name: 'Reddet' }).click();
    expect(await readOpfsFile(page, 'index.html')).toBeNull();
  });

  test('Otomatik mode: read-then-write loop', async () => {
    await page.goto(`${server.url}/chatgpt/?scenario=read-then-write`);
    await seedOpfsFiles(page, { 'README.md': 'Secret: TOKEN_42\n' });
    const overlay = page.locator('#saddle-overlay-host');
    const composer = overlay.locator('textarea.composer-textarea');
    await expect(composer).toBeEnabled();
    await overlay.getByRole('button', { name: 'Otomatik', exact: true }).click();
    await overlay.getByTitle('Yeni oturum').click();

    await composer.fill('read README and summarize');
    await overlay.getByRole('button', { name: 'Gönder' }).click();
    await expect.poll(() => readOpfsFile(page, 'SUMMARY.md')).toContain('TOKEN_42');
  });

  test('edit failure recovery and undo', async () => {
    await page.goto(`${server.url}/chatgpt/?scenario=edit-fail-then-fix`);
    await seedOpfsFiles(page, { 'app.js': 'const count = 1;\n' });
    const overlay = page.locator('#saddle-overlay-host');
    const composer = overlay.locator('textarea.composer-textarea');
    await expect(composer).toBeEnabled();
    await overlay.getByRole('button', { name: 'Otomatik', exact: true }).click();
    await overlay.getByTitle('Yeni oturum').click();

    await composer.fill('increment count');
    await overlay.getByRole('button', { name: 'Gönder' }).click();
    await expect.poll(() => readOpfsFile(page, 'app.js')).toContain('const count = 2;');

    await overlay.getByRole('button', { name: 'Geri al' }).click();
    await expect.poll(() => readOpfsFile(page, 'app.js')).toContain('const count = 1;');
  });

  test('truncation continue', async () => {
    await page.goto(`${server.url}/chatgpt/?scenario=truncated`);
    await seedOpfsFiles(page, {});
    const overlay = page.locator('#saddle-overlay-host');
    const composer = overlay.locator('textarea.composer-textarea');
    await expect(composer).toBeEnabled();
    await overlay.getByRole('button', { name: 'Otomatik', exact: true }).click();
    await overlay.getByTitle('Yeni oturum').click();

    await composer.fill('write both parts');
    await overlay.getByRole('button', { name: 'Gönder' }).click();
    await expect.poll(() => readOpfsFile(page, 'part2.txt')).toBe('hello from part 2');
  });

  test('protocol failure reminder retry', async () => {
    await page.goto(`${server.url}/chatgpt/?scenario=no-protocol`);
    await seedOpfsFiles(page, {});
    const overlay = page.locator('#saddle-overlay-host');
    const composer = overlay.locator('textarea.composer-textarea');
    await expect(composer).toBeEnabled();
    await overlay.getByRole('button', { name: 'Otomatik', exact: true }).click();
    await overlay.getByTitle('Yeni oturum').click();

    await composer.fill('write fixed.txt');
    await overlay.getByRole('button', { name: 'Gönder' }).click();
    await expect(overlay.getByText('Model protokole uymadı')).toBeVisible();
    await overlay.getByRole('button', { name: 'Hatırlat ve tekrar dene' }).click();
    await expect.poll(() => readOpfsFile(page, 'fixed.txt')).toBe('fixed content');
  });

  test('rate-limit blocker banner, stop mid-generation, and clean close', async () => {
    await page.goto(`${server.url}/chatgpt/?scenario=rate-limit`);
    const overlay = page.locator('#saddle-overlay-host');
    const composer = overlay.locator('textarea.composer-textarea');
    await expect(composer).toBeEnabled();
    await overlay.getByTitle('Yeni oturum').click();

    await composer.fill('trigger rate limit');
    await overlay.getByRole('button', { name: 'Gönder' }).click();
    await expect(overlay.getByText(/hız sınırına ulaşıldı/i)).toBeVisible();

    await page.goto(`${server.url}/chatgpt/?scenario=slow-stream`);
    await seedOpfsFiles(page, {});
    await expect(composer).toBeEnabled();
    await overlay.getByRole('button', { name: 'Otomatik', exact: true }).click();
    await overlay.getByTitle('Yeni oturum').click();

    await composer.fill('slow task');
    await overlay.getByRole('button', { name: 'Gönder' }).click();
    const stopBtn = overlay.getByRole('button', { name: 'Durdur' });
    await expect(stopBtn).toBeVisible();
    await stopBtn.click();
    await expect(overlay.getByRole('button', { name: 'Gönder' })).toBeVisible();

    await overlay.locator('.topbar').getByRole('button', { name: 'Kapat', exact: true }).click();
    await expect(overlay).toHaveCount(0);
    await expect(page.locator('#prompt-textarea')).toBeVisible();
  });
});
