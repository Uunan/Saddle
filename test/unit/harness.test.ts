import { spawn } from 'node:child_process';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BlockerType, HostAdapter, SelectorReport } from '../../src/adapters/types';
import {
  applyActionBatch,
  diffStats,
  previewActionBatch,
  undoHistoryBatch,
} from '../../src/core/actions';
import { runAgentLoop } from '../../src/core/agent-loop';
import { checkBridgeHealth, execBridgeCommand, normalizeBridgeUrl } from '../../src/core/bridge';
import { resolveLocalAssetRef, runStaticChecks } from '../../src/core/checker';
import { buildPreviewBundleHtml, PREVIEW_ERROR_MESSAGE_TYPE } from '../../src/core/preview';
import { EXAMPLE_NONCE } from '../../src/core/protocol';
import { globFiles, grepFiles, sliceFileLines, summarizePackageJson } from '../../src/core/search';
import { MemoryProjectFS } from '../../src/fs/project-fs';

function extractLiveNonce(prompt: string): string {
  const m =
    prompt.match(/Live Nonce for THIS reply ONLY:\s*([0-9a-f]{6})/i) ||
    prompt.match(/Nonce:\s*([0-9a-f]{6})/i) ||
    prompt.match(/@@([0-9a-f]{6})\b/i);
  return m ? m[1]! : 'a1b2c3';
}

class HarnessAdapter implements HostAdapter {
  readonly id = 'chatgpt' as const;
  readonly displayName = 'ChatGPT';
  sentPrompts: string[] = [];
  private lastReply: { text: string; codeBlocks: string[] } | null = null;
  private turn = 0;

  constructor(private readonly responder: (prompt: string, nonce: string, turn: number) => string) {}

  matches(): boolean {
    return true;
  }
  isReady(): boolean {
    return true;
  }
  async newChat(): Promise<void> {}
  async openConversation(): Promise<void> {}
  currentConversationUrl(): string | null {
    return 'https://chatgpt.com/c/harness';
  }
  async send(text: string): Promise<void> {
    this.sentPrompts.push(text);
    this.turn += 1;
    const nonce = extractLiveNonce(text);
    const reply = this.responder(text, nonce, this.turn);
    this.lastReply = { text: reply, codeBlocks: [] };
  }
  isGenerating(): boolean {
    return false;
  }
  async stop(): Promise<void> {}
  async waitForCompletion(): Promise<void> {}
  getLastAssistantMessage(): { text: string; codeBlocks: string[] } | null {
    return this.lastReply;
  }
  detectBlocker(): BlockerType | null {
    return null;
  }
  selfCheck(): SelectorReport {
    return {
      hostId: 'chatgpt',
      displayName: 'ChatGPT',
      url: 'https://chatgpt.com/',
      timestamp: '',
      ready: true,
      blocker: null,
      entries: [],
    };
  }
}

describe('workspace search and package inspection', () => {
  it('supports glob, grep, line slicing, and package.json summarization', async () => {
    const fs = new MemoryProjectFS({
      'package.json': JSON.stringify({
        name: 'demo-app',
        scripts: { test: 'vitest run', build: 'vite build' },
        dependencies: { preact: '^10.25.0' },
        devDependencies: { vite: '^6.0.0' },
      }),
      'src/index.ts': 'export const MAGIC_KEY = "alpha";\nconsole.log(MAGIC_KEY);\n',
      'src/utils/math.ts': 'export function add(a: number, b: number) {\n  return a + b;\n}\n',
      'notes/todo.txt': 'magic_key lowercase note\nline2\nline3\nline4\n',
    });

    const tsFiles = await globFiles(fs, 'src/**/*.ts');
    expect(tsFiles.matches).toEqual(['src/index.ts', 'src/utils/math.ts']);

    const caseSensitive = await grepFiles(fs, { pattern: 'MAGIC_KEY' });
    expect(caseSensitive.matches).toEqual([
      'src/index.ts:1: export const MAGIC_KEY = "alpha";',
      'src/index.ts:2: console.log(MAGIC_KEY);',
    ]);

    const caseInsensitive = await grepFiles(fs, { pattern: 'magic_key', caseInsensitive: true });
    expect(caseInsensitive.matches.some((m) => m.startsWith('notes/todo.txt:1:'))).toBe(true);

    const sliced = sliceFileLines('a\nb\nc\nd\ne', 2, 4);
    expect(sliced.content).toBe('b\nc\nd');
    expect(sliced.startLine).toBe(2);
    expect(sliced.endLine).toBe(4);
    expect(sliced.totalLines).toBe(5);
    expect(sliced.truncated).toBe(true);

    const pkgSummary = await summarizePackageJson(fs);
    expect(pkgSummary).toContain('name: demo-app');
    expect(pkgSummary).toContain('scripts:');
    expect(pkgSummary).toContain('preact');
  });
});

describe('static checks and multi-file preview bundling', () => {
  it('catches syntax errors and missing HTML assets without false positives', async () => {
    const fs = new MemoryProjectFS({
      'index.html':
        '<!doctype html><html><head><link rel="stylesheet" href="css/site.css"><link rel="icon" href="/favicon.ico"></head><body><img src="assets/logo.svg"><script src="app.js"></script></body></html>',
      'css/site.css': 'body { color: #111; }',
      'assets/logo.svg': '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
      'app.js': 'const msg = `hello {world}`;\n// ignore unclosed ( in comment\nconsole.log(msg);\n',
      'data.json': '{"ok": true}',
    });

    expect(resolveLocalAssetRef('sub/page.html', '../css/site.css')).toBe('css/site.css');
    expect(resolveLocalAssetRef('index.html', 'https://example.com/a.js')).toBeNull();

    const clean = await runStaticChecks(fs, '.');
    expect(clean.issues).toEqual(['index.html: Referenced local asset "/favicon.ico" (resolved: "favicon.ico") does not exist.']);

    await fs.writeText('favicon.ico', 'ico');
    const cleanNow = await runStaticChecks(fs, '.');
    expect(cleanNow.issues).toEqual([]);

    await fs.writeText('bad.json', '{ invalid');
    await fs.writeText('broken.js', 'function f( { return 1; }');
    const broken = await runStaticChecks(fs, '.');
    expect(broken.issues.some((i) => i.startsWith('bad.json:'))).toBe(true);
    expect(broken.issues.some((i) => i.startsWith('broken.js:'))).toBe(true);
  });

  it('inlines CSS, JS, and SVG assets into standalone preview HTML with error capture', async () => {
    const fs = new MemoryProjectFS({
      'index.html':
        '<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><img src="icon.svg"><script src="main.js"></script></body></html>',
      'styles.css': 'body { background: #000; }',
      'icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"></svg>',
      'main.js': 'console.log("</script>");',
    });

    const bundled = await buildPreviewBundleHtml(fs, 'index.html');
    expect(bundled.warnings).toEqual([]);
    expect(bundled.html).toContain(PREVIEW_ERROR_MESSAGE_TYPE);
    expect(bundled.html).toContain('body { background: #000; }');
    expect(bundled.html).toContain('<\\/script>');
    expect(bundled.html).toContain('data:image/svg+xml;charset=utf-8,');
  });
});

describe('move, mkdir, diffStats, and agent harness loop', () => {
  it('applies move and mkdir with full undo restoration and accurate diffStats', async () => {
    const fs = new MemoryProjectFS({
      'old/file.txt': 'line1\nline2\n',
    });

    const previews = await previewActionBatch(fs, [
      { type: 'mkdir', path: 'nested/dir' },
      { type: 'move', from: 'old/file.txt', to: 'nested/dir/renamed.txt' },
      { type: 'write', path: 'old/file.txt', content: 'line1\nline2-edited\nline3\n' },
    ]);
    const writeStats = diffStats(previews[2]!.diff);
    expect(writeStats.added).toBe(2);
    expect(writeStats.removed).toBe(1);

    const out = await applyActionBatch(fs, [
      { type: 'mkdir', path: 'nested/dir' },
      { type: 'move', from: 'old/file.txt', to: 'nested/dir/renamed.txt' },
    ], 1);

    expect(out.filesChanged).toBe(true);
    expect(await fs.exists('old/file.txt')).toBe(false);
    expect(await fs.readText('nested/dir/renamed.txt')).toBe('line1\nline2\n');
    expect(out.historyBatch).not.toBeNull();

    await undoHistoryBatch(fs, out.historyBatch!);
    expect(await fs.exists('nested/dir/renamed.txt')).toBe(false);
    expect(await fs.readText('old/file.txt')).toBe('line1\nline2\n');
  });

  it('rejects echoed EXAMPLE_NONCE 000000 and completes inspect -> edit -> check -> run loop', async () => {
    const fs = new MemoryProjectFS({
      'package.json': JSON.stringify({ name: 'proj', scripts: { test: 'echo ok' } }),
      'src/app.js': 'const status = "broken";\n',
    });

    // 1) Greeting / accidental echo of dummy example must NOT apply edits
    const dummyAdapter = new HarnessAdapter(() =>
      [
        '`````saddle',
        `@@${EXAMPLE_NONCE} write path=hacked.txt`,
        'oops',
        `@@${EXAMPLE_NONCE} end`,
        '`````',
      ].join('\n'),
    );
    const dummyRes = await runAgentLoop({
      adapter: dummyAdapter,
      fs,
      userRequest: 'selam',
      isFirstTurn: true,
      approvalMode: 'auto',
      signal: new AbortController().signal,
    });
    expect(dummyRes.status).toBe('protocol_failure');
    expect(await fs.exists('hacked.txt')).toBe(false);

    // 2) Real multi-step inspect -> edit -> check -> run loop with action cards & detail drawers
    const cardsSeen: string[] = [];
    const adapter = new HarnessAdapter((prompt, nonce, turn) => {
      if (turn === 1) {
        expect(prompt).toContain('PACKAGE SUMMARY');
        return [
          '`````saddle',
          `@@${nonce} glob pattern=src/**/*.js`,
          `@@${nonce} grep pattern=broken path=src`,
          `@@${nonce} read path=src/app.js start=1 end=5`,
          `@@${nonce} end`,
          '`````',
        ].join('\n');
      }
      expect(prompt).toContain('src/app.js');
      expect(prompt).toContain('const status = "broken";');
      return [
        '`````saddle',
        `@@${nonce} say`,
        'Fixed status and verified checks.',
        `@@${nonce} edit path=src/app.js`,
        `@@${nonce} find`,
        'const status = "broken";',
        `@@${nonce} replace`,
        'const status = "fixed";',
        `@@${nonce} check path=src`,
        `@@${nonce} run cmd="npm test"`,
        `@@${nonce} done`,
        `@@${nonce} end`,
        '`````',
      ].join('\n');
    });

    const loopRes = await runAgentLoop({
      adapter,
      fs,
      userRequest: 'Fix src/app.js and run tests',
      isFirstTurn: true,
      approvalMode: 'auto',
      bridgeConnected: true,
      runCommand: async (cmd) => ({
        cmd,
        exitCode: 0,
        stdout: 'all tests passed\n',
        stderr: '',
        durationMs: 12,
      }),
      callbacks: {
        onStepOutput: (report) => {
          for (const card of report.cards ?? []) {
            cardsSeen.push(`${card.verb}:${card.detail ?? ''}`);
          }
        },
      },
      signal: new AbortController().signal,
    });

    expect(loopRes.status).toBe('done');
    expect(loopRes.stepsUsed).toBe(2);
    expect(await fs.readText('src/app.js')).toBe('const status = "fixed";\n');
    expect(cardsSeen.some((c) => c.startsWith('glob:src/app.js'))).toBe(true);
    expect(cardsSeen.some((c) => c.startsWith('run:') && c.includes('all tests passed'))).toBe(true);
  });
});

describe('terminal bridge protocol and live HTTP script', () => {
  it('validates localhost-only bridge URLs and communicates with saddle-bridge.mjs', async () => {
    expect(normalizeBridgeUrl('http://127.0.0.1:4319/')).toBe('http://127.0.0.1:4319');
    expect(() => normalizeBridgeUrl('http://192.168.1.10:4319')).toThrow();
    expect(() => normalizeBridgeUrl('https://127.0.0.1:4319')).toThrow();

    const tmpDir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'saddle-bridge-test-'));
    const token = 'test-secret-token-123';
    const child = spawn(
      process.execPath,
      [path.resolve(process.cwd(), 'scripts/saddle-bridge.mjs'), '--dir', tmpDir, '--port', '0', '--token', token],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    try {
      const url = await new Promise<string>((resolve, reject) => {
        let out = '';
        const timeout = setTimeout(() => reject(new Error(`Bridge startup timed out: ${out}`)), 5000);
        child.stdout.on('data', (chunk: Buffer) => {
          out += chunk.toString('utf8');
          const match = out.match(/URL:\s+(http:\/\/127\.0\.0\.1:\d+)/);
          if (match) {
            clearTimeout(timeout);
            resolve(match[1]!);
          }
        });
        child.stderr.on('data', (chunk: Buffer) => {
          out += chunk.toString('utf8');
        });
      });

      const badAuth = await checkBridgeHealth(url, 'wrong-token');
      expect(badAuth.ok).toBe(false);

      const goodAuth = await checkBridgeHealth(url, token);
      expect(goodAuth.ok).toBe(true);
      expect(await fsPromises.realpath(goodAuth.cwd!)).toBe(await fsPromises.realpath(tmpDir));

      const execOut = await execBridgeCommand(url, token, 'node -e "console.log(21 + 21)"');
      expect(execOut.exitCode).toBe(0);
      expect(execOut.stdout.trim()).toBe('42');

      const failOut = await execBridgeCommand(url, token, 'node -e "process.exit(3)"');
      expect(failOut.exitCode).toBe(3);
    } finally {
      child.kill('SIGTERM');
      await fsPromises.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
