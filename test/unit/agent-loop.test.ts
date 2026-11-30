import { describe, expect, it } from 'vitest';
import type { BlockerType, HostAdapter, SelectorReport } from '../../src/adapters/types';
import { runAgentLoop } from '../../src/core/agent-loop';
import { MemoryProjectFS } from '../../src/fs/project-fs';

function extractNonceFromPrompt(prompt: string): string {
  const m =
    prompt.match(/Nonce(?:\s+for\s+this\s+reply)?:\s*([0-9a-f]{6})/i) ||
    prompt.match(/@@([0-9a-f]{6})\b/i);
  return m ? m[1]! : 'aaaaaa';
}

class FakeAdapter implements HostAdapter {
  readonly id = 'chatgpt' as const;
  readonly displayName = 'ChatGPT';
  sentPrompts: string[] = [];
  stopCalled = false;
  blocker: BlockerType | null = null;
  private lastReply: { text: string; codeBlocks: string[] } | null = null;
  private turn = 0;

  constructor(
    private readonly responder: (prompt: string, nonce: string, turn: number) => {
      text: string;
      codeBlocks?: string[];
      blockerDuringWait?: BlockerType;
    },
  ) {}

  matches(): boolean {
    return true;
  }
  isReady(): boolean {
    return this.blocker === null;
  }
  async newChat(): Promise<void> {}
  async openConversation(): Promise<void> {}
  currentConversationUrl(): string | null {
    return 'https://chatgpt.com/c/fake';
  }
  async send(text: string): Promise<void> {
    this.sentPrompts.push(text);
    this.turn += 1;
    const nonce = extractNonceFromPrompt(text);
    const res = this.responder(text, nonce, this.turn);
    if (res.blockerDuringWait) {
      this.blocker = res.blockerDuringWait;
    }
    this.lastReply = { text: res.text, codeBlocks: res.codeBlocks ?? [] };
  }
  isGenerating(): boolean {
    return false;
  }
  async stop(): Promise<void> {
    this.stopCalled = true;
  }
  async waitForCompletion(opts: { signal: AbortSignal }): Promise<void> {
    if (this.blocker) {
      throw new Error(`Blocked: ${this.blocker}`);
    }
    if (opts.signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
  }
  getLastAssistantMessage(): { text: string; codeBlocks: string[] } | null {
    return this.lastReply;
  }
  detectBlocker(): BlockerType | null {
    return this.blocker;
  }
  selfCheck(): SelectorReport {
    return {
      hostId: 'chatgpt',
      displayName: 'ChatGPT',
      url: 'https://chatgpt.com/',
      timestamp: '',
      ready: true,
      blocker: this.blocker,
      entries: [],
    };
  }
}

describe('agent-loop state machine', () => {
  it('completes happy path write + done and sends SADDLE.md on first turn', async () => {
    const fs = new MemoryProjectFS({ 'SADDLE.md': 'Use strict mode.' });
    const adapter = new FakeAdapter((_prompt, nonce) => ({
      text: `\`\`\`\`\`saddle\n@@${nonce} say\nDone!\n@@${nonce} write path=hello.txt\nworld\n@@${nonce} done\n@@${nonce} end\n\`\`\`\`\``,
    }));

    const result = await runAgentLoop({
      adapter,
      fs,
      userRequest: 'Create hello.txt',
      isFirstTurn: true,
      approvalMode: 'auto',
      signal: new AbortController().signal,
    });

    expect(result.status).toBe('done');
    expect(result.stepsUsed).toBe(1);
    expect(adapter.sentPrompts[0]).toContain('Use strict mode.');
    expect(await fs.readText('hello.txt')).toBe('world');
  });

  it('executes automatic read loop and passes file contents back', async () => {
    const fs = new MemoryProjectFS({ 'secret.txt': 'VALUE=777' });
    const adapter = new FakeAdapter((prompt, nonce, turn) => {
      if (turn === 1) {
        return {
          text: `\`\`\`\`\`saddle\n@@${nonce} read path=secret.txt\n@@${nonce} end\n\`\`\`\`\``,
        };
      }
      expect(prompt).toContain('VALUE=777');
      return {
        text: `\`\`\`\`\`saddle\n@@${nonce} write path=out.txt\nVALUE=777\n@@${nonce} done\n@@${nonce} end\n\`\`\`\`\``,
      };
    });

    const result = await runAgentLoop({
      adapter,
      fs,
      userRequest: 'Copy secret',
      isFirstTurn: true,
      approvalMode: 'auto',
      signal: new AbortController().signal,
    });

    expect(result.status).toBe('done');
    expect(result.stepsUsed).toBe(2);
    expect(await fs.readText('out.txt')).toBe('VALUE=777');
  });

  it('retries failed edit automatically via feedback', async () => {
    const fs = new MemoryProjectFS({ 'app.js': 'const n = 1;\n' });
    const adapter = new FakeAdapter((prompt, nonce, turn) => {
      if (turn === 1) {
        return {
          text: `\`\`\`\`\`saddle\n@@${nonce} edit path=app.js\n@@${nonce} find\nWRONG\n@@${nonce} replace\nconst n = 2;\n@@${nonce} end\n\`\`\`\`\``,
        };
      }
      expect(prompt).toContain('FAILED');
      return {
        text: `\`\`\`\`\`saddle\n@@${nonce} edit path=app.js\n@@${nonce} find\nconst n = 1;\n@@${nonce} replace\nconst n = 2;\n@@${nonce} done\n@@${nonce} end\n\`\`\`\`\``,
      };
    });

    const result = await runAgentLoop({
      adapter,
      fs,
      userRequest: 'Update app.js',
      isFirstTurn: false,
      approvalMode: 'auto',
      signal: new AbortController().signal,
    });

    expect(result.status).toBe('done');
    expect(result.stepsUsed).toBe(2);
    expect(await fs.readText('app.js')).toBe('const n = 2;\n');
  });

  it('continues on truncated replies and stops after 3 consecutive truncations', async () => {
    const fs = new MemoryProjectFS();
    const adapter = new FakeAdapter((_prompt, nonce, turn) => {
      if (turn === 1) {
        return { text: `\`\`\`\`\`saddle\n@@${nonce} write path=a.txt\n1` };
      }
      return {
        text: `\`\`\`\`\`saddle\n@@${nonce} write path=b.txt\n2\n@@${nonce} done\n@@${nonce} end\n\`\`\`\`\``,
      };
    });

    const okRes = await runAgentLoop({
      adapter,
      fs,
      userRequest: 'Write files',
      isFirstTurn: false,
      approvalMode: 'auto',
      signal: new AbortController().signal,
    });
    expect(okRes.status).toBe('done');
    expect(okRes.stepsUsed).toBe(2);

    const alwaysTruncated = new FakeAdapter((_p, nonce, t) => ({
      text: `\`\`\`\`\`saddle\n@@${nonce} write path=f${t}.txt\npart`,
    }));
    const failRes = await runAgentLoop({
      adapter: alwaysTruncated,
      fs,
      userRequest: 'Loop forever',
      isFirstTurn: false,
      approvalMode: 'auto',
      signal: new AbortController().signal,
    });
    expect(failRes.status).toBe('error');
    expect(failRes.error).toContain('truncated');
  });

  it('handles protocol failures and stops retrying after 2 consecutive failures', async () => {
    const fs = new MemoryProjectFS();
    const adapter = new FakeAdapter(() => ({ text: 'Plain text without saddle block' }));

    const first = await runAgentLoop({
      adapter,
      fs,
      userRequest: 'Hi',
      isFirstTurn: true,
      approvalMode: 'auto',
      signal: new AbortController().signal,
    });
    expect(first.status).toBe('protocol_failure');
    expect(first.canRetryProtocol).toBe(true);

    const second = await runAgentLoop({
      adapter,
      fs,
      userRequest: '',
      isFirstTurn: false,
      approvalMode: 'auto',
      isProtocolCorrection: true,
      initialProtocolFailures: 1,
      signal: new AbortController().signal,
    });
    expect(second.status).toBe('protocol_failure');
    expect(second.canRetryProtocol).toBe(false);
  });

  it('enforces loop guard, step limit, blockers, and abort', async () => {
    const fs = new MemoryProjectFS({ 'a.txt': 'hi' });

    // Loop guard
    const repeater = new FakeAdapter((_p, nonce) => ({
      text: `\`\`\`\`\`saddle\n@@${nonce} read path=a.txt\n@@${nonce} end\n\`\`\`\`\``,
    }));
    const loopRes = await runAgentLoop({
      adapter: repeater,
      fs,
      userRequest: 'Read',
      isFirstTurn: false,
      approvalMode: 'auto',
      signal: new AbortController().signal,
    });
    expect(loopRes.status).toBe('error');
    expect(loopRes.error).toContain('Loop guard');

    // Step limit
    let counter = 0;
    const stepper = new FakeAdapter((_p, nonce) => {
      counter += 1;
      return {
        text: `\`\`\`\`\`saddle\n@@${nonce} write path=f${counter}.txt\nx\n@@${nonce} read path=a.txt\n@@${nonce} end\n\`\`\`\`\``,
      };
    });
    const stepRes = await runAgentLoop({
      adapter: stepper,
      fs,
      userRequest: 'Many steps',
      isFirstTurn: false,
      approvalMode: 'auto',
      maxSteps: 3,
      signal: new AbortController().signal,
    });
    expect(stepRes.status).toBe('error');
    expect(stepRes.stepsUsed).toBe(3);

    // Blocker
    const blocked = new FakeAdapter((_p, nonce) => ({
      text: `\`\`\`\`\`saddle\n@@${nonce} done\n@@${nonce} end\n\`\`\`\`\``,
    }));
    blocked.blocker = 'rate_limit';
    const blockerRes = await runAgentLoop({
      adapter: blocked,
      fs,
      userRequest: 'Run',
      isFirstTurn: false,
      approvalMode: 'auto',
      signal: new AbortController().signal,
    });
    expect(blockerRes.status).toBe('blocker');
    expect(blockerRes.blocker).toBe('rate_limit');

    // Abort
    const controller = new AbortController();
    controller.abort();
    const abortRes = await runAgentLoop({
      adapter: blocked,
      fs,
      userRequest: 'Run',
      isFirstTurn: false,
      approvalMode: 'auto',
      signal: controller.signal,
    });
    expect(abortRes.status).toBe('aborted');
    expect(blocked.stopCalled).toBe(true);
  });

  it('autoRecoverProtocol silently corrects protocol misses, accepts pure conversational prose, and still rejects dummy 000000', async () => {
    const fs = new MemoryProjectFS();

    // 1) Misses protocol on turn 1, silently corrects and writes file on turn 2
    const recoverAdapter = new FakeAdapter((_p, nonce, turn) => {
      if (turn === 1) {
        return { text: 'Sure, let me create that file:\n```js\nconsole.log(1);\n```', codeBlocks: ['console.log(1);'] };
      }
      return {
        text: `\`\`\`\`\`saddle\n@@${nonce} say\nCreated ok.js\n@@${nonce} write path=ok.js\nconsole.log(1);\n@@${nonce} done\n@@${nonce} end\n\`\`\`\`\``,
      };
    });
    const recRes = await runAgentLoop({
      adapter: recoverAdapter,
      fs,
      userRequest: 'Create ok.js',
      isFirstTurn: true,
      autoRecoverProtocol: true,
      approvalMode: 'auto',
      signal: new AbortController().signal,
    });
    expect(recRes.status).toBe('done');
    expect(recRes.stepsUsed).toBe(2);
    expect(await fs.readText('ok.js')).toBe('console.log(1);');

    // 2) Pure conversational prose twice -> accepted cleanly as sayText
    const said: string[] = [];
    const chatAdapter = new FakeAdapter(() => ({
      text: 'Bu projede Saddle tarayici ajani bulunuyor.',
    }));
    const chatRes = await runAgentLoop({
      adapter: chatAdapter,
      fs,
      userRequest: '.',
      isFirstTurn: false,
      autoRecoverProtocol: true,
      approvalMode: 'auto',
      signal: new AbortController().signal,
      callbacks: {
        onStepOutput: (r) => {
          if (r.sayText) said.push(r.sayText);
        },
      },
    });
    expect(chatRes.status).toBe('done');
    expect(said).toEqual(['Bu projede Saddle tarayici ajani bulunuyor.']);

    // 3) Dummy 000000 nonce is NEVER accepted even with autoRecoverProtocol
    const dummyAdapter = new FakeAdapter(() => ({
      text: '@@000000 write path=bad.txt\nhacked\n@@000000 end',
    }));
    const dummyRes = await runAgentLoop({
      adapter: dummyAdapter,
      fs,
      userRequest: 'hi',
      isFirstTurn: true,
      autoRecoverProtocol: true,
      approvalMode: 'auto',
      signal: new AbortController().signal,
    });
    expect(dummyRes.status).toBe('protocol_failure');
    expect(await fs.exists('bad.txt')).toBe(false);
  });
});
