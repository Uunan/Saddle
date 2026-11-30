import { describe, expect, it } from 'vitest';
import { extractLiveStreamPreview, parseProtocolReply } from '../../src/core/parser';
import {
  buildInitialPrompt,
  buildProtocolCorrectionPrompt,
  buildProtocolExample,
  buildTurnReminderPrompt,
} from '../../src/core/prompt';
import {
  capReadContent,
  formatFeedbackMessage,
  generateNonce,
  MAX_READ_BYTES,
} from '../../src/core/protocol';

describe('protocol parser', () => {
  it('parses all directive types including nested markdown fences and multiple edits', () => {
    const nonce = 'a3f9c1';
    const reply = [
      'Ignored preamble text.',
      '`````saddle',
      `@@${nonce} say`,
      'Building README and app.',
      `@@${nonce} write path=README.md`,
      '# Demo',
      '```ts',
      'const x = 1;',
      '```',
      `@@${nonce} edit path=src/app.js`,
      `@@${nonce} find`,
      'const a = 1;',
      `@@${nonce} replace`,
      'const a = 2;',
      `@@${nonce} find`,
      'const b = 1;',
      `@@${nonce} replace`,
      'const b = 2;',
      `@@${nonce} delete path=old/file.txt`,
      `@@${nonce} read path=src/app.js`,
      `@@${nonce} list path=src`,
      `@@${nonce} done`,
      `@@${nonce} end`,
      '`````',
      'Ignored epilogue.',
    ].join('\n');

    const res = parseProtocolReply(reply, nonce);
    expect(res.errors).toEqual([]);
    expect(res.truncated).toBe(false);
    expect(res.hasProtocolBlock).toBe(true);
    expect(res.actions).toHaveLength(7);
    expect(res.actions[1]).toEqual({
      type: 'write',
      path: 'README.md',
      content: '# Demo\n```ts\nconst x = 1;\n```',
    });
    expect(res.actions[2]).toEqual({
      type: 'edit',
      path: 'src/app.js',
      edits: [
        { find: 'const a = 1;', replace: 'const a = 2;' },
        { find: 'const b = 1;', replace: 'const b = 2;' },
      ],
    });
  });

  it('tolerates CRLF, trailing spaces, NBSP, and shorter/longer fences', () => {
    const nonce = '12ab34';
    const reply =
      '```saddle\r\n' +
      `@@${nonce}\u00a0say   \r\n` +
      'Hi\r\n' +
      `@@${nonce} write path="dir/hello world.txt"  \r\n` +
      'body\r\n' +
      `@@${nonce} end \r\n` +
      '```';

    const res = parseProtocolReply(reply, nonce);
    expect(res.errors).toEqual([]);
    expect(res.warnings.length).toBeGreaterThan(0);
    expect(res.truncated).toBe(false);
    expect(res.actions[1]).toEqual({
      type: 'write',
      path: 'dir/hello world.txt',
      content: 'body',
    });
  });

  it('detects truncation when end directive is missing', () => {
    const nonce = 'beef01';
    const reply = ['`````saddle', `@@${nonce} say`, 'Hello', `@@${nonce} write path=a.txt`, 'abc'].join(
      '\n',
    );
    const res = parseProtocolReply(reply, nonce);
    expect(res.truncated).toBe(true);
    expect(res.actions).toHaveLength(2);
  });

  it('handles missing fence by scanning message body and codeBlocks', () => {
    const nonce = 'cafe99';
    const res = parseProtocolReply(
      {
        text: 'No fence here',
        codeBlocks: [`@@${nonce} say\nFrom code block\n@@${nonce} done\n@@${nonce} end`],
      },
      nonce,
    );
    expect(res.errors).toEqual([]);
    expect(res.actions).toHaveLength(2);

    const plainBody = parseProtocolReply(`@@${nonce} say\nDirect\n@@${nonce} end`, nonce);
    expect(plainBody.errors).toEqual([]);
    expect(plainBody.warnings.some((w) => w.includes('No saddle fence'))).toBe(true);
  });

  it('preserves @@ lines with a different nonce inside file content', () => {
    const nonce = 'a1b2c3';
    const reply = [
      '`````saddle',
      `@@${nonce} write path=notes.txt`,
      '@@deadbe write path=evil.txt',
      'should remain inside notes.txt',
      `@@${nonce} end`,
      '`````',
    ].join('\n');

    const res = parseProtocolReply(reply, nonce);
    expect(res.errors).toEqual([]);
    expect(res.actions).toEqual([
      {
        type: 'write',
        path: 'notes.txt',
        content: '@@deadbe write path=evil.txt\nshould remain inside notes.txt',
      },
    ]);
  });

  it('accepts consistent wrong nonce with a warning', () => {
    const res = parseProtocolReply(
      ['`````saddle', '@@999999 say', 'Hello', '@@999999 end', '`````'].join('\n'),
      '111111',
    );
    expect(res.errors).toEqual([]);
    expect(res.warnings.some((w) => w.includes('@@999999'))).toBe(true);
    expect(res.actions).toEqual([{ type: 'say', text: 'Hello' }]);
  });

  it('reports duplicate find directives and unknown verbs without throwing', () => {
    const nonce = 'abc123';
    const reply = [
      '`````saddle',
      `@@${nonce} bogus arg=1`,
      `@@${nonce} edit path=a.js`,
      `@@${nonce} find`,
      'x',
      `@@${nonce} find`,
      'y',
      `@@${nonce} replace`,
      'z',
      `@@${nonce} end`,
      '`````',
    ].join('\n');

    const res = parseProtocolReply(reply, nonce);
    expect(res.errors.some((e) => e.includes('Unknown directive verb: bogus'))).toBe(true);
    expect(res.errors.some((e) => e.includes("Duplicate 'find'"))).toBe(true);
    expect(() => parseProtocolReply('', nonce)).not.toThrow();
  });

  it('handles huge files and unicode safely', () => {
    const nonce = '00ffaa';
    const big = 'şğüöçıİ🚀 '.repeat(25_000);
    const reply = `\`\`\`\`\`saddle\n@@${nonce} write path=big.txt\n${big}\n@@${nonce} end\n\`\`\`\`\``;
    const res = parseProtocolReply(reply, nonce);
    expect(res.errors).toEqual([]);
    expect(res.actions[0]).toEqual({ type: 'write', path: 'big.txt', content: big });
  });

  it('rejects dummy example nonce 000000 even when echoed verbatim', () => {
    const res = parseProtocolReply(buildProtocolExample(), 'a1b2c3');
    expect(res.usedNonce).toBeNull();
    expect(res.actions).toEqual([]);
    expect(res.errors.length).toBeGreaterThan(0);
  });

  it('parses ranged read, move, mkdir, glob, grep, check, and inline/multiline run', () => {
    const nonce = 'b4c5d6';
    const reply = [
      '`````saddle',
      `@@${nonce} glob pattern=src/**/*.ts`,
      `@@${nonce} grep pattern="hello world" path=src case=i`,
      `@@${nonce} read path=src/app.ts start=10 end=25`,
      `@@${nonce} mkdir path=src/utils`,
      `@@${nonce} move from="old name.ts" to=src/utils/new.ts`,
      `@@${nonce} check path=src`,
      `@@${nonce} run cmd="npm test"`,
      `@@${nonce} run`,
      'npx tsc --noEmit',
      `@@${nonce} end`,
      '`````',
    ].join('\n');

    const res = parseProtocolReply(reply, nonce);
    expect(res.errors).toEqual([]);
    expect(res.actions).toEqual([
      { type: 'glob', pattern: 'src/**/*.ts' },
      { type: 'grep', pattern: 'hello world', path: 'src', caseInsensitive: true },
      { type: 'read', path: 'src/app.ts', start: 10, end: 25 },
      { type: 'mkdir', path: 'src/utils' },
      { type: 'move', from: 'old name.ts', to: 'src/utils/new.ts' },
      { type: 'check', path: 'src' },
      { type: 'run', cmd: 'npm test' },
      { type: 'run', cmd: 'npx tsc --noEmit' },
    ]);
  });

  it('recovers indented directives, colon after nonce, and nonceless directives inside saddle fence', () => {
    const indented = parseProtocolReply(
      '`````saddle\n  @@a1b2c3: say\nMerhaba\n  @@a1b2c3 end\n`````',
      'a1b2c3',
    );
    expect(indented.errors).toEqual([]);
    expect(indented.actions).toEqual([{ type: 'say', text: 'Merhaba' }]);

    const nonceless = parseProtocolReply(
      '`````saddle\n@@say\nDüzeltildi\n@@done\n@@end\n`````',
      'a1b2c3',
    );
    expect(nonceless.errors).toEqual([]);
    expect(nonceless.actions).toEqual([{ type: 'say', text: 'Düzeltildi' }, { type: 'done' }]);
  });

  it('extracts clean live-streamed say markdown and active tool status without leaking protocol lines', () => {
    const partial = [
      '`````saddle',
      '@@a1b2c3 say',
      '## Plan',
      '- **index.html** güncelleniyor',
      '@@a1b2c3 read path=assets/pages.css',
      '@@a1b2c3 write path=index.html',
      '<!doctype html>',
    ].join('\n');

    const live = extractLiveStreamPreview(partial);
    expect(live.sayText).toBe('## Plan\n- **index.html** güncelleniyor');
    expect(live.activeVerb).toBe('write');
    expect(live.activeTarget).toBe('index.html');
    expect(live.actions).toEqual([
      { verb: 'read', target: 'assets/pages.css', active: false },
      { verb: 'write', target: 'index.html', active: true },
    ]);
    expect(live.charCount).toBe(partial.length);

    // Raw HTML or half-typed directive before say must never leak onto screen
    expect(extractLiveStreamPreview('<!doctype html>\n<html><body>hi</body></html>').sayText).toBe('');
    expect(extractLiveStreamPreview('@@a1b2\n<div>secret</div>').sayText).toBe('');
  });
});

describe('prompt builder and feedback formatter', () => {
  it('covers every verb in prompt and guards example with dummy nonce 000000', () => {
    const nonce = generateNonce();
    expect(nonce).toMatch(/^[0-9a-f]{6}$/);
    expect(nonce).not.toBe('000000');

    const promptNoBridge = buildInitialPrompt({
      nonce,
      instructionsMd: 'Always use TypeScript.',
      packageSummary: 'name: demo | scripts: test, build',
      treeText: 'README.md (42 B)',
      userRequest: 'Add tests',
      bridgeConnected: false,
    });

    for (const verb of [
      'say',
      'write',
      'edit',
      'find',
      'replace',
      'move',
      'mkdir',
      'delete',
      'read',
      'list',
      'glob',
      'grep',
      'check',
      'done',
      'end',
    ]) {
      expect(promptNoBridge).toContain(verb);
    }
    expect(promptNoBridge).toContain('SADDLE.md');
    expect(promptNoBridge).toContain('PACKAGE SUMMARY');
    expect(promptNoBridge).not.toContain('run cmd=');

    const promptWithBridge = buildInitialPrompt({
      nonce,
      treeText: 'README.md (42 B)',
      userRequest: 'Run tests',
      bridgeConnected: true,
    });
    expect(promptWithBridge).toContain('run cmd=');

    const example = buildProtocolExample();
    expect(example).toContain('@@000000 say');
    const parsedWithDummy = parseProtocolReply(example, '000000');
    expect(parsedWithDummy.actions).toEqual([]);

    expect(
      buildTurnReminderPrompt({
        nonce,
        userMessage: 'Next step',
        treeText: 'a.txt',
        bridgeConnected: true,
      }),
    ).toContain('check/todowrite/run');
    expect(buildProtocolCorrectionPrompt(nonce)).toContain(nonce);
  });

  it('supports OpenCode harness features: todowrite, edit replaceAll=true, AGENTS.md, <env>, and Claude comments rule', () => {
    const nonce = 'c1004b';
    const reply = [
      '`````saddle',
      `@@${nonce} todowrite`,
      '- [completed] Read project files',
      '- [in_progress] Rename symbol across file',
      '- [pending] Run verification',
      `@@${nonce} edit path=src/app.ts replaceAll=true`,
      `@@${nonce} find`,
      'oldName',
      `@@${nonce} replace`,
      'newName',
      `@@${nonce} end`,
      '`````',
    ].join('\n');

    const parsed = parseProtocolReply(reply, nonce);
    expect(parsed.errors).toEqual([]);
    expect(parsed.actions).toEqual([
      {
        type: 'todowrite',
        items: [
          { content: 'Read project files', status: 'completed' },
          { content: 'Rename symbol across file', status: 'in_progress' },
          { content: 'Run verification', status: 'pending' },
        ],
      },
      {
        type: 'edit',
        path: 'src/app.ts',
        replaceAll: true,
        edits: [{ find: 'oldName', replace: 'newName' }],
      },
    ]);

    const claudePrompt = buildInitialPrompt({
      nonce,
      hostId: 'claude',
      agentsMd: 'Always keep diffs minimal.',
      treeText: 'src/app.ts',
      userRequest: 'Update app',
    });
    expect(claudePrompt).toContain('<env>');
    expect(claudePrompt).toContain('# Code comments');
    expect(claudePrompt).toContain('AGENTS.md');
    expect(claudePrompt).toContain('Always keep diffs minimal.');
  });

  it('caps read results at 200 KB and formats all harness feedback sections', () => {
    const huge = 'a'.repeat(MAX_READ_BYTES + 500);
    const capped = capReadContent(huge);
    expect(capped.truncated).toBe(true);
    expect(capped.text.endsWith('[truncated]')).toBe(true);

    const feedback = formatFeedbackMessage({
      nextNonce: 'f00ba7',
      results: [
        { verb: 'write', path: 'a.txt', ok: true },
        { verb: 'edit', path: 'b.txt', ok: false, reason: 'find matched 0 times' },
      ],
      readResults: [{ path: 'big.txt', content: huge, startLine: 1, endLine: 50, totalLines: 100 }],
      listResults: [{ path: 'src', entries: ['index.ts', 'app.ts'] }],
      globResults: [{ pattern: 'src/**/*.ts', matches: ['src/index.ts'] }],
      grepResults: [{ pattern: 'foo', matches: ['src/index.ts:3: const foo = 1;'] }],
      checkResults: [{ path: '.', issues: ['src/bad.json: Unexpected token'] }],
      runResults: [
        { cmd: 'npm test', exitCode: 1, stdout: '1 failing', stderr: 'AssertionError', durationMs: 42 },
      ],
    });

    expect(feedback).toContain('write path=a.txt: ok');
    expect(feedback).toContain('edit path=b.txt: FAILED - find matched 0 times');
    expect(feedback).toContain('@@f00ba7 read-result path=big.txt lines=1-50 total=100');
    expect(feedback).toContain('[truncated]');
    expect(feedback).toContain('@@f00ba7 list-result path=src');
    expect(feedback).toContain('@@f00ba7 glob-result pattern=src/**/*.ts');
    expect(feedback).toContain('@@f00ba7 grep-result pattern="foo"');
    expect(feedback).toContain('@@f00ba7 check-result path=.');
    expect(feedback).toContain('@@f00ba7 run-result cmd="npm test" exit=1 durationMs=42');
    expect(feedback).toContain('@@f00ba7 end-result');
  });
});
