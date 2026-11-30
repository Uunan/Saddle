import {
  extractAssistantContent,
  isElementEnabled,
  queryAllWithFallbacks,
  queryWithFallbacks,
  setComposerText,
  triggerEnterKey,
  waitForEnabledElement,
} from './dom-utils';
import type { HostId } from './host-detect';
import type {
  BlockerType,
  DiagnosticPingReport,
  HostAdapter,
  PingStageResult,
  SelectorEntryResult,
  SelectorKey,
  SelectorMap,
  SelectorReport,
} from './types';

const SELECTOR_KEYS: readonly SelectorKey[] = [
  'composer',
  'sendButton',
  'stopButton',
  'newChatButton',
  'assistantMessage',
  'messageContainer',
  'attachmentChip',
  'loginWall',
  'rateLimitBanner',
  'captchaGate',
  'errorBanner',
];

export interface BaseAdapterConfig {
  id: HostId;
  displayName: string;
  selectors: SelectorMap;
  quietPeriodMs?: number;
  matches(url: URL): boolean;
}

export class BaseAdapter implements HostAdapter {
  readonly id: HostId;
  readonly displayName: string;
  protected readonly selectors: SelectorMap;
  protected readonly quietPeriodMs: number;
  private readonly matcher: (url: URL) => boolean;
  private pendingBaseline: { count: number; lastText: string; capturedAt: number } | null = null;

  constructor(config: BaseAdapterConfig) {
    this.id = config.id;
    this.displayName = config.displayName;
    this.selectors = config.selectors;
    this.quietPeriodMs = config.quietPeriodMs ?? 1500;
    this.matcher = config.matches;
  }

  matches(url: URL): boolean {
    return this.matcher(url);
  }

  isReady(): boolean {
    if (this.detectBlocker() !== null) return false;
    return queryWithFallbacks(this.selectors.composer).element !== null;
  }

  async newChat(): Promise<void> {
    this.pendingBaseline = null;
    const btn = queryWithFallbacks(this.selectors.newChatButton).element;
    if (btn instanceof HTMLElement) {
      btn.click();
      const maxWait = __SADDLE_TEST__ ? 300 : 2500;
      const start = Date.now();
      await new Promise((r) => setTimeout(r, 80));
      while (Date.now() - start < maxWait) {
        if (this.getAssistantMessages().length === 0 && this.isReady()) {
          break;
        }
        await new Promise((r) => setTimeout(r, 80));
      }
    }
  }

  async openConversation(url: string): Promise<void> {
    if (!url) return;
    if (window.location.href === url) return;
    window.location.assign(url);
  }

  currentConversationUrl(): string | null {
    return window.location.href || null;
  }

  async send(text: string): Promise<void> {
    const blocker = this.detectBlocker();
    if (blocker) {
      throw new Error(`Host blocked (${blocker}). Resolve it on the host page first.`);
    }

    const composerRes = queryWithFallbacks(this.selectors.composer);
    if (!(composerRes.element instanceof HTMLElement)) {
      throw new Error(`Composer element not found on ${this.displayName}.`);
    }

    this.pendingBaseline = {
      count: this.getAssistantMessages().length,
      lastText: this.getLastAssistantMessage()?.text ?? '',
      capturedAt: Date.now(),
    };

    await setComposerText(composerRes.element, text, this.selectors.attachmentChip);

    const sendBtn = await waitForEnabledElement(
      () => queryWithFallbacks(this.selectors.sendButton).element,
      2000,
    );
    if (sendBtn instanceof HTMLElement) {
      sendBtn.click();
    } else {
      triggerEnterKey(composerRes.element);
    }
  }

  isGenerating(): boolean {
    const stopEl = queryWithFallbacks(this.selectors.stopButton).element;
    return stopEl !== null && isElementEnabled(stopEl);
  }

  async stop(): Promise<void> {
    const stopEl = queryWithFallbacks(this.selectors.stopButton).element;
    if (stopEl instanceof HTMLElement) {
      stopEl.click();
    }
  }

  async waitForCompletion(opts: {
    timeoutMs: number;
    onProgress?: (s: string) => void;
    signal: AbortSignal;
  }): Promise<void> {
    const { timeoutMs, onProgress, signal } = opts;
    const freshBaseline =
      this.pendingBaseline && Date.now() - this.pendingBaseline.capturedAt < 10_000
        ? this.pendingBaseline
        : null;
    this.pendingBaseline = null;

    const baselineCount = freshBaseline?.count ?? this.getAssistantMessages().length;
    const baselineLastText = freshBaseline?.lastText ?? this.getLastAssistantMessage()?.text ?? '';

    const startTime = Date.now();
    let sawActivity = this.isGenerating();
    let lastMutationAt = Date.now();
    let lastTextSnapshot = baselineLastText;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      let observer: MutationObserver | null = null;
      let pollId: ReturnType<typeof setInterval> | null = null;
      let mutationDebounce: ReturnType<typeof setTimeout> | null = null;

      const cleanup = (): void => {
        settled = true;
        observer?.disconnect();
        if (pollId !== null) clearInterval(pollId);
        if (mutationDebounce !== null) clearTimeout(mutationDebounce);
        signal.removeEventListener('abort', onAbort);
      };

      const finishOk = (): void => {
        if (settled) return;
        cleanup();
        resolve();
      };

      const finishErr = (err: Error): void => {
        if (settled) return;
        cleanup();
        reject(err);
      };

      const onAbort = (): void => {
        void this.stop();
        finishErr(new DOMException('Aborted', 'AbortError'));
      };

      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });

      let observedTarget: Element | null = null;
      const attachObserver = (target: Element | null): void => {
        if (!target || target === observedTarget) return;
        observer?.disconnect();
        observer = new MutationObserver(() => {
          lastMutationAt = Date.now();
          if (mutationDebounce === null && !settled) {
            mutationDebounce = setTimeout(() => {
              mutationDebounce = null;
              checkState();
            }, 60);
          }
        });
        observer.observe(target, { childList: true, subtree: true, characterData: true });
        observedTarget = target;
        lastMutationAt = Date.now();
      };

      const checkState = (): void => {
        if (settled) return;

        const blocker = this.detectBlocker();
        if (blocker) {
          finishErr(new Error(`Host blocked during generation: ${blocker}`));
          return;
        }

        if (Date.now() - startTime > timeoutMs) {
          finishErr(new Error(`Timed out waiting for ${this.displayName} reply (${timeoutMs}ms).`));
          return;
        }

        const generating = this.isGenerating();
        const messages = this.getAssistantMessages();
        const lastEl = messages[messages.length - 1] ?? null;
        if (lastEl && lastEl !== observedTarget) {
          attachObserver(lastEl);
        }

        const currentLastText = this.getLastAssistantMessage()?.text ?? '';

        if (generating || messages.length > baselineCount || currentLastText !== baselineLastText) {
          sawActivity = true;
        }

        if (currentLastText !== lastTextSnapshot) {
          lastTextSnapshot = currentLastText;
          lastMutationAt = Date.now();
          onProgress?.(currentLastText);
        }

        if (sawActivity && !generating) {
          const quietElapsed = Date.now() - lastMutationAt;
          const composerReady = queryWithFallbacks(this.selectors.composer).element !== null;
          if (quietElapsed >= this.quietPeriodMs && composerReady && currentLastText.length > 0) {
            finishOk();
          }
        }
      };

      pollId = setInterval(checkState, 100);
      checkState();
    });
  }

  protected getAssistantMessages(): Element[] {
    return queryAllWithFallbacks(this.selectors.assistantMessage).elements;
  }

  getLastAssistantMessage(): { text: string; codeBlocks: string[] } | null {
    const messages = this.getAssistantMessages();
    if (messages.length === 0) return null;
    const last = messages[messages.length - 1]!;
    return extractAssistantContent(last);
  }

  detectBlocker(): BlockerType | null {
    if (queryWithFallbacks(this.selectors.captchaGate).element) return 'captcha';
    if (queryWithFallbacks(this.selectors.loginWall).element) return 'login';
    if (queryWithFallbacks(this.selectors.rateLimitBanner).element) return 'rate_limit';
    if (queryWithFallbacks(this.selectors.errorBanner).element) return 'error';
    return null;
  }

  selfCheck(): SelectorReport {
    const entries: SelectorEntryResult[] = SELECTOR_KEYS.map((key) => {
      const res = queryWithFallbacks(this.selectors[key]);
      return {
        key,
        found: res.element !== null,
        count: res.totalCount,
        matchedSelector: res.matchedSelector,
      };
    });

    return {
      hostId: this.id,
      displayName: this.displayName,
      url: window.location.href,
      timestamp: new Date().toISOString(),
      ready: this.isReady(),
      blocker: this.detectBlocker(),
      entries,
    };
  }
}

export async function runDiagnosticPing(
  adapter: HostAdapter,
  timeoutMs = 15_000,
): Promise<DiagnosticPingReport> {
  const stages: PingStageResult[] = [];
  const report = adapter.selfCheck();
  const composerFound = report.entries.find((e) => e.key === 'composer')?.found ?? false;
  stages.push({ stage: 'composer_found', ok: composerFound });
  if (!composerFound) {
    return { hostId: adapter.id, ok: false, stages, error: 'Composer not found' };
  }

  const controller = new AbortController();
  const prevText = adapter.getLastAssistantMessage()?.text ?? '';
  const prevMsgCount = report.entries.find((e) => e.key === 'assistantMessage')?.count ?? 0;

  try {
    await adapter.send('ping');
    stages.push({ stage: 'text_injected', ok: true });
    stages.push({ stage: 'sent', ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stages.push({ stage: 'text_injected', ok: false, detail: message });
    return { hostId: adapter.id, ok: false, stages, error: message };
  }

  let sawGen = adapter.isGenerating();
  const genDeadline = Date.now() + 2000;
  while (!sawGen && Date.now() < genDeadline) {
    const curMsgCount =
      adapter.selfCheck().entries.find((e) => e.key === 'assistantMessage')?.count ?? 0;
    if (
      curMsgCount > prevMsgCount ||
      (adapter.getLastAssistantMessage()?.text ?? '') !== prevText
    ) {
      sawGen = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 80));
    sawGen = adapter.isGenerating();
  }
  stages.push({ stage: 'generation_detected', ok: sawGen });

  try {
    await adapter.waitForCompletion({ timeoutMs, signal: controller.signal });
    stages.push({ stage: 'completion_detected', ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stages.push({ stage: 'completion_detected', ok: false, detail: message });
    return { hostId: adapter.id, ok: false, stages, error: message };
  }

  const reply = adapter.getLastAssistantMessage();
  const replyOk = Boolean(reply && reply.text.trim().length > 0);
  stages.push({ stage: 'reply_read', ok: replyOk });

  return {
    hostId: adapter.id,
    ok: replyOk,
    stages,
    replyPreview: reply?.text.slice(0, 140),
  };
}

export function formatSelectorReportText(
  report: SelectorReport,
  ping?: DiagnosticPingReport | null,
): string {
  const lines = [
    `Saddle Diagnostics (${report.displayName} / ${report.hostId})`,
    `URL: ${report.url}`,
    `Time: ${report.timestamp}`,
    `Ready: ${report.ready} | Blocker: ${report.blocker ?? 'none'}`,
    '',
    'Selectors:',
    ...report.entries.map(
      (e) =>
        `- ${e.key}: ${e.found ? `OK (${e.count}) via ${e.matchedSelector}` : 'MISSING'}`,
    ),
  ];

  if (ping) {
    lines.push('', `Test Ping: ${ping.ok ? 'PASS' : 'FAIL'}`);
    for (const s of ping.stages) {
      lines.push(`- ${s.stage}: ${s.ok ? 'ok' : 'fail'}${s.detail ? ` (${s.detail})` : ''}`);
    }
    if (ping.replyPreview) {
      lines.push(`Reply preview: ${ping.replyPreview}`);
    }
    if (ping.error) {
      lines.push(`Error: ${ping.error}`);
    }
  }

  return lines.join('\n');
}
