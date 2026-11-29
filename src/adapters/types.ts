import type { HostId } from './host-detect';

export type BlockerType = 'login' | 'rate_limit' | 'captcha' | 'error';

export type SelectorKey =
  | 'composer'
  | 'sendButton'
  | 'stopButton'
  | 'newChatButton'
  | 'assistantMessage'
  | 'messageContainer'
  | 'attachmentChip'
  | 'loginWall'
  | 'rateLimitBanner'
  | 'captchaGate'
  | 'errorBanner';

export type SelectorMap = Record<SelectorKey, readonly string[]>;

export interface SelectorEntryResult {
  key: SelectorKey;
  found: boolean;
  count: number;
  matchedSelector: string | null;
}

export interface SelectorReport {
  hostId: HostId;
  displayName: string;
  url: string;
  timestamp: string;
  ready: boolean;
  blocker: BlockerType | null;
  entries: SelectorEntryResult[];
}

export interface PingStageResult {
  stage:
    | 'composer_found'
    | 'text_injected'
    | 'sent'
    | 'generation_detected'
    | 'completion_detected'
    | 'reply_read';
  ok: boolean;
  detail?: string;
}

export interface DiagnosticPingReport {
  hostId: HostId;
  ok: boolean;
  stages: PingStageResult[];
  replyPreview?: string;
  error?: string;
}

export interface HostAdapter {
  id: HostId;
  displayName: string;
  matches(url: URL): boolean;
  isReady(): boolean;
  newChat(): Promise<void>;
  openConversation(url: string): Promise<void>;
  currentConversationUrl(): string | null;
  send(text: string): Promise<void>;
  isGenerating(): boolean;
  stop(): Promise<void>;
  waitForCompletion(opts: {
    timeoutMs: number;
    onProgress?: (s: string) => void;
    signal: AbortSignal;
  }): Promise<void>;
  getLastAssistantMessage(): { text: string; codeBlocks: string[] } | null;
  detectBlocker(): BlockerType | null;
  selfCheck(): SelectorReport;
}
