import { beforeEach, describe, expect, it } from 'vitest';
import { createChatGPTAdapter } from '../../src/adapters/chatgpt';
import {
  extractAssistantContent,
  queryWithFallbacks,
  setComposerText,
} from '../../src/adapters/dom-utils';

describe('adapter dom-utils and ChatGPT adapter', () => {
  beforeEach(() => {
    document.body.textContent = '';
  });

  it('finds first matching fallback selector', () => {
    const btn = document.createElement('button');
    btn.setAttribute('aria-label', 'Send message');
    document.body.appendChild(btn);

    const res = queryWithFallbacks(['[data-testid="missing"]', 'button[aria-label*="Send" i]']);
    expect(res.element).toBe(btn);
    expect(res.totalCount).toBe(1);
    expect(res.matchedSelector).toBe('button[aria-label*="Send" i]');
  });

  it('injects text into textarea and contenteditable and verifies content', async () => {
    const ta = document.createElement('textarea');
    document.body.appendChild(ta);
    await setComposerText(ta, 'hello saddle');
    expect(ta.value).toBe('hello saddle');

    const ce = document.createElement('div');
    ce.setAttribute('contenteditable', 'true');
    document.body.appendChild(ce);
    await setComposerText(ce, 'line 1\nline 2');
    expect(ce.textContent).toBe('line 1\nline 2');
  });

  it('throws when host converts prompt into attachment chip', async () => {
    const ce = document.createElement('div');
    ce.setAttribute('contenteditable', 'true');
    const chip = document.createElement('div');
    chip.setAttribute('data-testid', 'file-attachment');
    document.body.append(ce, chip);

    await expect(setComposerText(ce, 'long text', ['[data-testid="file-attachment"]'])).rejects.toThrow(
      /attachment/i,
    );
  });

  it('extracts code blocks via textContent without collapsing newlines', () => {
    const msg = document.createElement('div');
    const p = document.createElement('p');
    p.textContent = 'Here is the file:';
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = 'line1\n  line2\nline3';
    pre.appendChild(code);
    msg.append(p, pre);

    const extracted = extractAssistantContent(msg);
    expect(extracted.codeBlocks).toEqual(['line1\n  line2\nline3']);
    expect(extracted.text).toContain('Here is the file:');
  });

  it('reports selectors and blockers via ChatGPT adapter selfCheck', () => {
    const composer = document.createElement('div');
    composer.id = 'prompt-textarea';
    composer.setAttribute('contenteditable', 'true');
    const sendBtn = document.createElement('button');
    sendBtn.setAttribute('data-testid', 'send-button');
    const rateBanner = document.createElement('div');
    rateBanner.setAttribute('data-testid', 'rate-limit-banner');
    document.body.append(composer, sendBtn, rateBanner);

    const adapter = createChatGPTAdapter();
    expect(adapter.detectBlocker()).toBe('rate_limit');
    expect(adapter.isReady()).toBe(false);

    const report = adapter.selfCheck();
    expect(report.entries.find((e) => e.key === 'composer')?.found).toBe(true);
    expect(report.entries.find((e) => e.key === 'sendButton')?.found).toBe(true);
    expect(report.blocker).toBe('rate_limit');
  });
});
