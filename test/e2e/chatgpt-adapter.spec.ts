import { chromium, expect, test } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AISTUDIO_SELECTORS } from '../../src/adapters/aistudio';
import { CHATGPT_SELECTORS } from '../../src/adapters/chatgpt';
import { CLAUDE_SELECTORS } from '../../src/adapters/claude';
import { GEMINI_SELECTORS } from '../../src/adapters/gemini';
import { startMockServer } from './mock-server';

test('ChatGPT adapter diagnostics selfCheck, test ping, and all CSS selectors are valid in real Chromium', async () => {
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

    // Verify every single selector across all 4 adapters parses without SyntaxError in real Chromium
    const allSelectors = [
      ...Object.values(CHATGPT_SELECTORS).flat(),
      ...Object.values(GEMINI_SELECTORS).flat(),
      ...Object.values(CLAUDE_SELECTORS).flat(),
      ...Object.values(AISTUDIO_SELECTORS).flat(),
    ];
    const invalidSelectors = await page.evaluate((sels) => {
      const bad: Array<{ selector: string; error: string }> = [];
      for (const s of sels) {
        try {
          document.querySelectorAll(s);
        } catch (err) {
          bad.push({ selector: s, error: String(err) });
        }
      }
      return bad;
    }, allSelectors);
    expect(invalidSelectors).toEqual([]);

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

    // Run a second consecutive ping while a stale hidden duplicate DOM subtree exists earlier in DOM
    await page.evaluate(() => {
      const hidden = document.createElement('div');
      hidden.style.display = 'none';

      const turn = document.createElement('div');
      turn.className = 'group flex flex-col';
      const md = document.createElement('div');
      md.className = 'MarkdownRoot-rZKhxa';
      md.textContent = 'stale cached reply';
      const controls = document.createElement('div');
      controls.className = 'turn-action-controls';
      const voiceBtn = document.createElement('button');
      voiceBtn.setAttribute('aria-label', 'Sesli oku');
      controls.appendChild(voiceBtn);
      turn.append(md, controls);

      const pm = document.createElement('div');
      pm.className = 'ProseMirror';
      pm.setAttribute('contenteditable', 'true');
      const sendBtn = document.createElement('button');
      sendBtn.type = 'submit';
      sendBtn.setAttribute('aria-label', 'Gönder');

      hidden.append(turn, pm, sendBtn);
      document.body.prepend(hidden);
    });

    await overlay.getByRole('button', { name: 'Test pingi gönder' }).click();
    await expect(pingReport).toContainText('Test Ping: PASS');
    await expect(pingReport).toContainText('Reply preview: pong');
  } finally {
    await context.close();
    await server.close();
    await fs.rm(userDataDir, { recursive: true, force: true });
  }
});
