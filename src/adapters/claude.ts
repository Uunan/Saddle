import { BaseAdapter } from './base';
import { detectHost } from './host-detect';
import type { SelectorMap } from './types';

export const CLAUDE_SELECTORS: SelectorMap = {
  composer: [
    'div.ProseMirror[contenteditable="true"]', // UNVERIFIED: Claude ProseMirror composer
    '[data-testid="chat-input"][contenteditable="true"]', // UNVERIFIED: assumed Claude testid
    '[role="textbox"][contenteditable="true"]',
  ],
  sendButton: [
    'button[aria-label*="Send message" i]',
    'button[data-testid="send-button"]', // UNVERIFIED: assumed send button testid
    'button[aria-label*="Send" i]',
  ],
  stopButton: [
    'button[aria-label*="Stop response" i]',
    'button[data-testid="stop-button"]', // UNVERIFIED: assumed stop button testid
    'button[aria-label*="Stop" i]',
  ],
  newChatButton: [
    'a[href="/new"]', // UNVERIFIED: Claude new chat link
    'button[aria-label*="New chat" i]',
    '[data-testid="new-chat"]', // UNVERIFIED: assumed testid
  ],
  assistantMessage: [
    '[data-testid="assistant-message"]', // UNVERIFIED: assumed assistant message testid
    '.font-claude-response', // UNVERIFIED: Claude response typography container
    '[data-is-streaming]', // UNVERIFIED: Claude streaming container attribute
  ],
  messageContainer: [
    'main [role="region"]', // UNVERIFIED: Claude thread container
    'main',
  ],
  attachmentChip: [
    '[data-testid="file-thumbnail"]', // UNVERIFIED: Claude pasted text/file thumbnail
    '[data-testid="attachment-preview"]', // UNVERIFIED: assumed attachment chip
  ],
  loginWall: [
    'form[action*="login"]', // UNVERIFIED: Claude auth login form
    'button[data-testid="login-button"]', // UNVERIFIED: assumed login button
  ],
  rateLimitBanner: [
    '[data-testid="rate-limit-banner"]', // UNVERIFIED: assumed rate-limit banner
    '[role="alert"][data-type="rate-limit"]', // UNVERIFIED: assumed rate-limit alert
  ],
  captchaGate: [
    'iframe[src*="challenges.cloudflare.com"]',
    '#challenge-running',
  ],
  errorBanner: [
    'div[role="alert"]:not([data-type="rate-limit"])',
    '[data-testid="error-message"]', // UNVERIFIED: assumed error banner
  ],
};

export function createClaudeAdapter(): BaseAdapter {
  return new BaseAdapter({
    id: 'claude',
    displayName: 'Claude',
    selectors: CLAUDE_SELECTORS,
    quietPeriodMs: __SADDLE_TEST__ ? 400 : 1500,
    matches: (url) => detectHost(url)?.id === 'claude',
  });
}
