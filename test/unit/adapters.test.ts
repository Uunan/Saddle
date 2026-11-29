import { beforeEach, describe, expect, it } from 'vitest';
import { createAdapterForHost } from '../../src/adapters';
import { createChatGPTAdapter } from '../../src/adapters/chatgpt';
import {
  extractAssistantContent,
  queryWithFallbacks,
  readComposerText,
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

  it('injects text into textarea and contenteditable and handles ProseMirror paragraphs', async () => {
    const ta = document.createElement('textarea');
    document.body.appendChild(ta);
    await setComposerText(ta, 'hello saddle');
    expect(ta.value).toBe('hello saddle');

    const ce = document.createElement('div');
    ce.setAttribute('contenteditable', 'true');
    document.body.appendChild(ce);
    await setComposerText(ce, 'line 1\n\nline 2');
    expect(readComposerText(ce)).toBe('line 1\n\nline 2');

    // Verify ProseMirror trailingBreak inside empty <p> does not double-count newlines
    const pm = document.createElement('div');
    pm.setAttribute('contenteditable', 'true');
    const p1 = document.createElement('p');
    p1.textContent = 'First';
    const pEmpty = document.createElement('p');
    const br = document.createElement('br');
    br.className = 'ProseMirror-trailingBreak';
    pEmpty.appendChild(br);
    const p2 = document.createElement('p');
    p2.textContent = 'Second';
    pm.append(p1, pEmpty, p2);
    expect(readComposerText(pm)).toBe('First\n\nSecond');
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

  it('detects Gemini, Claude, and AI Studio DOM elements', () => {
    // Gemini
    document.body.textContent = '';
    const rt = document.createElement('rich-textarea');
    const gEdit = document.createElement('div');
    gEdit.setAttribute('contenteditable', 'true');
    rt.appendChild(gEdit);
    const gSend = document.createElement('button');
    gSend.setAttribute('aria-label', 'Send message');
    const gResp = document.createElement('model-response');
    gResp.textContent = 'gemini ok';
    document.body.append(rt, gSend, gResp);
    const gemini = createAdapterForHost('gemini');
    expect(gemini.isReady()).toBe(true);
    expect(gemini.getLastAssistantMessage()?.text).toBe('gemini ok');

    // Claude
    document.body.textContent = '';
    const cEdit = document.createElement('div');
    cEdit.className = 'ProseMirror';
    cEdit.setAttribute('contenteditable', 'true');
    const cSend = document.createElement('button');
    cSend.setAttribute('aria-label', 'Send message');
    const cResp = document.createElement('div');
    cResp.setAttribute('data-testid', 'assistant-message');
    cResp.textContent = 'claude ok';
    document.body.append(cEdit, cSend, cResp);
    const claude = createAdapterForHost('claude');
    expect(claude.isReady()).toBe(true);
    expect(claude.getLastAssistantMessage()?.text).toBe('claude ok');

    // AI Studio
    document.body.textContent = '';
    const aInput = document.createElement('textarea');
    aInput.setAttribute('aria-label', 'Type something');
    const aRun = document.createElement('button');
    aRun.setAttribute('aria-label', 'Run');
    const aTurn = document.createElement('ms-chat-turn');
    aTurn.setAttribute('data-turn-role', 'Model');
    aTurn.textContent = 'aistudio ok';
    document.body.append(aInput, aRun, aTurn);
    const aistudio = createAdapterForHost('aistudio');
    expect(aistudio.isReady()).toBe(true);
    expect(aistudio.getLastAssistantMessage()?.text).toBe('aistudio ok');
  });

  it('detects new ChatGPT turn-action-controls layout and block code without pre', () => {
    document.body.textContent = '';
    const main = document.createElement('main');
    const turn = document.createElement('div');
    turn.className = 'group flex flex-col';

    const body = document.createElement('div');
    const code = document.createElement('code');
    code.className = 'whitespace-pre! block text-size-code';
    code.textContent = '@@ae7d8a say\npong\n@@ae7d8a end';
    body.appendChild(code);

    const actions = document.createElement('div');
    actions.className = 'turn-action-controls';
    const readAloud = document.createElement('button');
    readAloud.setAttribute('aria-label', 'Sesli oku');
    actions.appendChild(readAloud);

    turn.append(body, actions);
    main.appendChild(turn);

    const composer = document.createElement('div');
    composer.className = 'ProseMirror';
    composer.setAttribute('contenteditable', 'true');
    const sendBtn = document.createElement('button');
    sendBtn.type = 'submit';
    sendBtn.setAttribute('aria-label', 'Gönder');
    main.append(composer, sendBtn);
    document.body.appendChild(main);

    const adapter = createChatGPTAdapter();
    const report = adapter.selfCheck();
    expect(report.entries.find((e) => e.key === 'assistantMessage')?.found).toBe(true);
    expect(report.entries.find((e) => e.key === 'sendButton')?.found).toBe(true);
    const msg = adapter.getLastAssistantMessage();
    expect(msg?.codeBlocks).toEqual(['@@ae7d8a say\npong\n@@ae7d8a end']);
  });
});
