export interface QueryFallbackResult {
  element: Element | null;
  matchedSelector: string | null;
  totalCount: number;
}

export function isElementVisible(el: Element): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (cur instanceof HTMLElement && cur.hidden) {
      return false;
    }
    if (cur.getAttribute('aria-hidden') === 'true' || cur.hasAttribute('inert')) {
      return false;
    }
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const style = window.getComputedStyle(cur);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
    }
    cur = cur.parentElement;
  }

  // Only enforce geometric rects when running in a real layout engine (skip in JSDOM where all rects are 0).
  if (
    typeof document !== 'undefined' &&
    document.documentElement &&
    document.documentElement.getBoundingClientRect().width > 0
  ) {
    if (el.getClientRects().length === 0) {
      return false;
    }
  }
  return true;
}

export function queryWithFallbacks(
  selectors: readonly string[],
  root: ParentNode = document,
): QueryFallbackResult {
  let hiddenFallback: QueryFallbackResult | null = null;

  for (const selector of selectors) {
    try {
      const matches = Array.from(root.querySelectorAll(selector));
      if (matches.length === 0) continue;

      const visibleMatches = matches.filter(isElementVisible);
      if (visibleMatches.length > 0) {
        return {
          element: visibleMatches[0] ?? null,
          matchedSelector: selector,
          totalCount: visibleMatches.length,
        };
      }

      if (!hiddenFallback) {
        hiddenFallback = {
          element: matches[0] ?? null,
          matchedSelector: selector,
          totalCount: matches.length,
        };
      }
    } catch {
      // Ignore invalid selector syntax from defensive fallbacks.
    }
  }
  return hiddenFallback ?? { element: null, matchedSelector: null, totalCount: 0 };
}

export function queryAllWithFallbacks(
  selectors: readonly string[],
  root: ParentNode = document,
): { elements: Element[]; matchedSelector: string | null } {
  let hiddenFallback: { elements: Element[]; matchedSelector: string | null } | null = null;

  for (const selector of selectors) {
    try {
      const matches = Array.from(root.querySelectorAll(selector));
      if (matches.length === 0) continue;

      const visibleMatches = matches.filter(isElementVisible);
      if (visibleMatches.length > 0) {
        return { elements: visibleMatches, matchedSelector: selector };
      }

      if (!hiddenFallback) {
        hiddenFallback = { elements: matches, matchedSelector: selector };
      }
    } catch {
      // Ignore invalid selector syntax.
    }
  }
  return hiddenFallback ?? { elements: [], matchedSelector: null };
}

export function isElementEnabled(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) {
    if (el.disabled) return false;
  }
  if (el.getAttribute('aria-disabled') === 'true') return false;
  if (el.hasAttribute('disabled')) return false;
  return isElementVisible(el);
}

export function normalizeComposerText(value: string): string {
  return value
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b\ufeff]/g, '')
    .trimEnd();
}

function extractEditableNodeText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }
  const el = node as HTMLElement;
  if (el.tagName === 'BR') {
    const parent = el.parentElement;
    const isTrailingInBlock =
      el.classList.contains('ProseMirror-trailingBreak') ||
      (parent !== null &&
        (parent.tagName === 'P' || parent.tagName === 'DIV') &&
        el.nextSibling === null);
    return isTrailingInBlock ? '' : '\n';
  }
  let out = '';
  for (const child of Array.from(el.childNodes)) {
    out += extractEditableNodeText(child);
  }
  if ((el.tagName === 'DIV' || el.tagName === 'P') && el.nextSibling !== null) {
    out += '\n';
  }
  return out;
}

export function readComposerText(el: HTMLElement): string {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    return el.value;
  }
  let out = '';
  for (const child of Array.from(el.childNodes)) {
    out += extractEditableNodeText(child);
  }
  return out;
}

function setNativeInputValue(el: HTMLTextAreaElement | HTMLInputElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function tryExecCommandInsert(el: HTMLElement, text: string): boolean {
  try {
    el.focus();
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    if (typeof document.execCommand === 'function') {
      document.execCommand('selectAll', false);
      const ok = document.execCommand('insertText', false, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      if (ok && normalizeComposerText(readComposerText(el)) === normalizeComposerText(text)) {
        return true;
      }
    }
  } catch {
    // Fall through to synthetic paste.
  }
  return false;
}

function trySyntheticPaste(el: HTMLElement, text: string): boolean {
  try {
    if (typeof DataTransfer === 'undefined' || typeof ClipboardEvent === 'undefined') {
      return false;
    }
    el.focus();
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    const pasteEvent = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dt,
    });
    el.dispatchEvent(pasteEvent);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return normalizeComposerText(readComposerText(el)) === normalizeComposerText(text);
  } catch {
    return false;
  }
}

function setContentEditableParagraphs(el: HTMLElement, text: string): void {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  el.textContent = '';
  for (const line of lines) {
    const p = document.createElement('p');
    if (line.length === 0) {
      p.appendChild(document.createElement('br'));
    } else {
      p.textContent = line;
    }
    el.appendChild(p);
  }
  el.dispatchEvent(
    new InputEvent('input', {
      bubbles: true,
      inputType: 'insertText',
      data: text,
    }),
  );
}

export async function setComposerText(
  el: HTMLElement,
  text: string,
  attachmentSelectors: readonly string[] = [],
): Promise<void> {
  el.focus();

  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    setNativeInputValue(el, text);
  } else {
    const inserted = tryExecCommandInsert(el, text) || trySyntheticPaste(el, text);
    if (!inserted) {
      setContentEditableParagraphs(el, text);
    }
  }

  await new Promise((r) => setTimeout(r, 30));

  if (attachmentSelectors.length > 0) {
    const attachment = queryWithFallbacks(attachmentSelectors);
    if (attachment.element) {
      throw new Error(
        'Prompt was converted into an attachment by the host site instead of inline text.',
      );
    }
  }

  const expected = normalizeComposerText(text);
  const actual = normalizeComposerText(readComposerText(el));
  if (actual !== expected) {
    throw new Error(
      `Composer text mismatch after injection (expected ${expected.length} chars, got ${actual.length}).`,
    );
  }
}

export async function waitForEnabledElement(
  findFn: () => Element | null,
  timeoutMs = 2000,
): Promise<Element | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const el = findFn();
    if (isElementEnabled(el)) {
      return el;
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  return null;
}

export function triggerEnterKey(el: HTMLElement): void {
  const init: KeyboardEventInit = {
    key: 'Enter',
    code: 'Enter',
    keyCode: 13,
    which: 13,
    bubbles: true,
    cancelable: true,
  };
  el.dispatchEvent(new KeyboardEvent('keydown', init));
  el.dispatchEvent(new KeyboardEvent('keypress', init));
  el.dispatchEvent(new KeyboardEvent('keyup', init));
}

function readCodeText(node: Element): string {
  const raw = node.textContent ?? '';
  if (!raw.includes('\n') && node instanceof HTMLElement && typeof node.innerText === 'string') {
    const inner = node.innerText;
    if (inner.includes('\n')) {
      return inner;
    }
  }
  return raw;
}

export function extractAssistantContent(messageEl: Element): {
  text: string;
  codeBlocks: string[];
} {
  const codeBlocks: string[] = [];
  const preNodes = messageEl.querySelectorAll('pre');
  for (const pre of Array.from(preNodes)) {
    const code = pre.querySelector('code');
    const raw = readCodeText(code ?? pre);
    if (raw.length > 0) {
      codeBlocks.push(raw);
    }
  }

  if (codeBlocks.length === 0) {
    const standaloneCodes = messageEl.querySelectorAll('code');
    for (const code of Array.from(standaloneCodes)) {
      const raw = readCodeText(code);
      if (raw.length > 0 && (raw.includes('\n') || code.classList.contains('block'))) {
        codeBlocks.push(raw);
      }
    }
  }

  const innerText =
    messageEl instanceof HTMLElement && typeof messageEl.innerText === 'string'
      ? messageEl.innerText
      : '';
  const text = innerText || messageEl.textContent || '';
  return { text, codeBlocks };
}

export function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
