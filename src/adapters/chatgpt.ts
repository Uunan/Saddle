import { BaseAdapter } from './base';
import { detectHost } from './host-detect';
import type { SelectorMap } from './types';

export const CHATGPT_SELECTORS: SelectorMap = {
  composer: [
    '#prompt-textarea[contenteditable="true"]',
    'div.ProseMirror[contenteditable="true"]',
    'textarea[data-id="root"]',
    '[role="textbox"][contenteditable="true"]',
  ],
  sendButton: [
    'button[data-testid="send-button"]',
    'button[aria-label="Gönder"][type="submit"]',
    'button[aria-label="Send"][type="submit"]',
    'button[aria-label*="Send" i]',
    'button[aria-label*="Gönder" i]',
    'form button[type="submit"]',
  ],
  stopButton: [
    'button[data-testid="stop-button"]',
    'button[aria-label*="Stop streaming" i]',
    'button[aria-label*="Stop generating" i]',
    'button[aria-label="Stop" i]',
    'button[aria-label*="durdur" i]',
    'form button[aria-label*="stop" i]',
    'form button[aria-label*="cancel" i]',
    'form button[aria-label*="iptal" i]',
    'button[data-composer-streaming="true"]',
  ],
  newChatButton: [
    'button[aria-label="Yeni sohbet"]',
    'button[aria-label*="New chat" i]',
    'a[data-testid="create-new-chat-button"]', // UNVERIFIED: older ChatGPT sidebar new chat link
    'button[data-testid="create-new-chat-button"]',
    'a[aria-label*="New chat" i]',
  ],
  assistantMessage: [
    '[data-message-author-role="assistant"]',
    'div.group.flex.flex-col:not(.min-w-0) > div:not(.turn-action-controls):has([class*="MarkdownRoot-"]), div:has(+ .turn-action-controls)',
    '[class*="MarkdownRoot-"]:not([class*="user-message"] *)',
    'article[data-testid^="conversation-turn-"]:has([data-message-author-role="assistant"])', // UNVERIFIED: older turn wrapper structure
    'article[data-testid^="conversation-turn-"]:has(.markdown)', // UNVERIFIED: older markdown turn fallback
  ],
  messageContainer: [
    'main',
  ],
  attachmentChip: [
    '[data-testid="file-attachment"]', // UNVERIFIED: pasted long-text attachment chip
    '[data-testid="composer-attachment"]', // UNVERIFIED: composer attachment chip
  ],
  loginWall: [
    '[data-testid="login-button"]', // UNVERIFIED: logged-out login prompt button
    'a[href*="/auth/login"]', // UNVERIFIED: ChatGPT auth redirect link
  ],
  rateLimitBanner: [
    '[data-testid="rate-limit-banner"]', // UNVERIFIED: assumed rate-limit testid
    '[role="alert"][data-type="rate-limit"]', // UNVERIFIED: generic rate-limit alert
  ],
  captchaGate: [
    'iframe[src*="challenges.cloudflare.com"]',
    '#challenge-running',
  ],
  errorBanner: [
    '[data-testid="error-banner"]', // UNVERIFIED: assumed error banner testid
    'div[role="alert"]:not([data-type="rate-limit"])',
  ],
};

export function createChatGPTAdapter(): BaseAdapter {
  return new BaseAdapter({
    id: 'chatgpt',
    displayName: 'ChatGPT',
    selectors: CHATGPT_SELECTORS,
    quietPeriodMs: __SADDLE_TEST__ ? 400 : 1500,
    matches: (url) => detectHost(url)?.id === 'chatgpt',
  });
}
