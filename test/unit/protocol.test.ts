import { describe, expect, it } from 'vitest';
import { parseProtocolReply } from '../../src/core/parser';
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
});

describe('prompt builder and feedback formatter', () => {
  it('covers every verb in prompt and parses its embedded example cleanly', () => {
    const nonce = generateNonce();
    expect(nonce).toMatch(/^[0-9a-f]{6}$/);

    const prompt = buildInitialPrompt({
      nonce,
      instructionsMd: 'Always use TypeScript.',
      treeText: 'README.md (42 B)',
      userRequest: 'Add tests',
    });

    for (const verb of ['say', 'write', 'edit', 'find', 'replace', 'delete', 'read', 'list', 'done', 'end']) {
      expect(prompt).toContain(verb);
    }
    expect(prompt).toContain('SADDLE.md');

    const example = buildProtocolExample(nonce);
    const parsed = parseProtocolReply(example, nonce);
    expect(parsed.errors).toEqual([]);
    expect(parsed.truncated).toBe(false);
    expect(parsed.actions.map((a) => a.type)).toEqual([
      'say',
      'list',
      'read',
      'write',
      'edit',
      'delete',
      'done',
    ]);

    expect(buildTurnReminderPrompt({ nonce, userMessage: 'Next step', treeText: 'a.txt' })).toContain(
      nonce,
    );
    expect(buildProtocolCorrectionPrompt(nonce)).toContain(nonce);
  });

  it('caps read results at 200 KB and formats feedback message', () => {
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
      readResults: [{ path: 'big.txt', content: huge }],
      listResults: [{ path: 'src', entries: ['index.ts', 'app.ts'] }],
    });

    expect(feedback).toContain('write path=a.txt: ok');
    expect(feedback).toContain('edit path=b.txt: FAILED - find matched 0 times');
    expect(feedback).toContain('@@f00ba7 read-result path=big.txt');
    expect(feedback).toContain('[truncated]');
    expect(feedback).toContain('@@f00ba7 list-result path=src');
    expect(feedback).toContain('@@f00ba7 end-result');
  });
});
