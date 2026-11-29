import { describe, expect, it } from 'vitest';
import {
  applyActionBatch,
  applyEditsToText,
  computeLineDiff,
  listHistoryBatches,
  undoHistoryBatch,
} from '../../src/core/actions';
import { buildProjectTreeSummary } from '../../src/core/tree';
import {
  assertValidTextBytes,
  assertWriteSize,
  MAX_FILE_BYTES,
  sanitizeListPath,
  sanitizeRelativePath,
} from '../../src/fs/path-sandbox';
import { MemoryProjectFS } from '../../src/fs/project-fs';
import { migrateProjectsStore } from '../../src/store/projects';

describe('path-sandbox', () => {
  it('accepts valid relative forward-slash paths', () => {
    expect(sanitizeRelativePath('README.md')).toBe('README.md');
    expect(sanitizeRelativePath('src/core/app.ts')).toBe('src/core/app.ts');
    expect(sanitizeListPath('.')).toBe('.');
    expect(sanitizeListPath('src/')).toBe('src');
  });

  it('rejects every unsafe path rule', () => {
    const invalid = [
      '',
      '/etc/passwd',
      'C:/secret.txt',
      'D:foo.txt',
      'src\\app.ts',
      '../outside.txt',
      'src/../secret.txt',
      './file.txt',
      'src//app.ts',
      'src/app.ts/',
      'bad\x00file.txt',
      'bad\nfile.txt',
      '.git/config',
      '.git',
      '.saddle/history/x',
      '.saddle',
      'a'.repeat(520),
    ];

    for (const p of invalid) {
      expect(() => sanitizeRelativePath(p), `expected reject for "${p}"`).toThrow();
    }
  });

  it('rejects binary bytes, invalid UTF-8, and files over 1 MB', () => {
    expect(() => assertValidTextBytes(new Uint8Array([65, 0, 66]), 'bin.dat')).toThrow(/binary/i);
    expect(() => assertValidTextBytes(new Uint8Array([0xff, 0xfe]), 'bad.txt')).toThrow(/UTF-8/i);
    expect(() => assertWriteSize('a'.repeat(MAX_FILE_BYTES + 1), 'huge.txt')).toThrow(/1 MB/i);
  });
});

describe('edit applier and diff', () => {
  it('applies single and multi-pair edits and preserves CRLF', () => {
    const original = 'const a = 1;\r\nconst b = 2;\r\n';
    const updated = applyEditsToText(original, [
      { find: 'const a = 1;', replace: 'const a = 10;' },
      { find: 'const b = 2;', replace: 'const b = 20;' },
    ]);
    expect(updated).toBe('const a = 10;\r\nconst b = 20;\r\n');
  });

  it('fails atomically on 0 or multiple matches', () => {
    expect(() =>
      applyEditsToText('x = 1;\ny = 2;\n', [
        { find: 'x = 1;', replace: 'x = 9;' },
        { find: 'missing', replace: 'z' },
      ]),
    ).toThrow(/matched 0 times/i);

    expect(() =>
      applyEditsToText('dup\ndup\n', [{ find: 'dup', replace: 'one' }]),
    ).toThrow(/matched 2 times/i);
  });

  it('computes readable line diffs', () => {
    const diff = computeLineDiff('a\nb\nc', 'a\nx\nc');
    expect(diff).toEqual([
      { kind: 'context', text: 'a' },
      { kind: 'remove', text: 'b' },
      { kind: 'add', text: 'x' },
      { kind: 'context', text: 'c' },
    ]);
  });
});

describe('tree summarizer, backup, undo, and projects store', () => {
  it('ignores excluded dirs, marks lockfiles, and caps at 400 entries', async () => {
    const initial: Record<string, string> = {
      'README.md': 'hi',
      'package-lock.json': '{"lock":true}',
      'node_modules/pkg/index.js': 'ignored',
    };
    for (let i = 0; i < 420; i += 1) {
      initial[`src/f${String(i).padStart(3, '0')}.ts`] = 'x';
    }
    const fs = new MemoryProjectFS(initial);
    const summary = await buildProjectTreeSummary(fs, 400);
    expect(summary).not.toContain('node_modules');
    expect(summary).toContain('package-lock.json');
    expect(summary).toContain('[lockfile]');
    expect(summary).toContain('truncated at 400 entries');
  });

  it('backs up overwritten/deleted files and restores via undo', async () => {
    const fs = new MemoryProjectFS({
      'app.js': 'const x = 1;\n',
      'old.txt': 'goodbye',
    });

    const batchOut = await applyActionBatch(
      fs,
      [
        { type: 'edit', path: 'app.js', edits: [{ find: 'const x = 1;', replace: 'const x = 2;' }] },
        { type: 'write', path: 'new.txt', content: 'brand new' },
        { type: 'delete', path: 'old.txt' },
      ],
      1,
    );

    expect(batchOut.results.every((r) => r.ok)).toBe(true);
    expect(await fs.readText('app.js')).toBe('const x = 2;\n');
    expect(await fs.readText('new.txt')).toBe('brand new');
    expect(await fs.exists('old.txt')).toBe(false);

    const history = await listHistoryBatches(fs);
    expect(history).toHaveLength(1);

    await undoHistoryBatch(fs, history[0]!);
    expect(await fs.readText('app.js')).toBe('const x = 1;\n');
    expect(await fs.exists('new.txt')).toBe(false);
    expect(await fs.readText('old.txt')).toBe('goodbye');
  });

  it('migrates projects store safely', () => {
    const migrated = migrateProjectsStore({
      projects: [{ id: 'p1', name: 'demo', createdAt: '2026-01-01' }, { bad: true }],
      sessions: [{ id: 's1', projectId: 'p1', title: 'S1', hostId: 'chatgpt', messages: [] }],
      activeProjectId: 'p1',
    });
    expect(migrated.projects).toHaveLength(1);
    expect(migrated.sessions).toHaveLength(1);
    expect(migrated.activeProjectId).toBe('p1');
  });
});
