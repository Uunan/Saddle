import { BaseAdapter } from './base';
import { detectHost } from './host-detect';
import type { SelectorMap } from './types';

export const GEMINI_SELECTORS: SelectorMap = {
  composer: [
    'rich-textarea [contenteditable="true"]', // UNVERIFIED: Gemini rich-textarea Angular wrapper
    'div.ql-editor[contenteditable="true"]', // UNVERIFIED: Gemini Quill editor class
    'textarea[aria-label*="Enter a prompt" i]',
    '[role="textbox"][contenteditable="true"]',
  ],
  sendButton: [
    'button[aria-label*="Send message" i]',
    'button.send-button[aria-label*="Send" i]', // UNVERIFIED: Gemini send button class
    'button[aria-label*="Gönder" i]', // UNVERIFIED: localized Turkish aria-label
    'button[mattooltip*="Send" i]', // UNVERIFIED: Angular Material tooltip attribute
  ],
  stopButton: [
    'button[aria-label*="Stop response" i]',
    'button[aria-label*="Stop generating" i]',
    'button[aria-label="Stop" i]',
    'button[aria-label*="durdur" i]', // UNVERIFIED: localized Turkish aria-label
    'button.stop-button', // UNVERIFIED: Gemini stop button class
  ],
  newChatButton: [
    'a[href="/app"]', // UNVERIFIED: Gemini sidebar new chat link
    'button[aria-label*="New chat" i]',
    'button[data-testid="new-chat-button"]', // UNVERIFIED: assumed testid
  ],
  assistantMessage: [
    'model-response', // UNVERIFIED: Gemini custom model-response tag
    '[data-message-author-role="model"]', // UNVERIFIED: assumed model role attribute
    '.model-response-text', // UNVERIFIED: Gemini response text wrapper
  ],
  messageContainer: [
    'infinite-scroller', // UNVERIFIED: Gemini custom scroller tag
    'main',
  ],
  attachmentChip: [
    '[data-testid="attachment-chip"]', // UNVERIFIED: assumed attachment chip
    '.file-chip', // UNVERIFIED: assumed file chip class
  ],
  loginWall: [
    'a[href*="accounts.google.com/ServiceLogin"]',
    'button[aria-label*="Sign in" i]',
  ],
  rateLimitBanner: [
    '[role="alert"][data-type="rate-limit"]', // UNVERIFIED: assumed rate-limit alert
    '[data-testid="rate-limit-banner"]', // UNVERIFIED: assumed rate-limit banner
  ],
  captchaGate: [
    'iframe[src*="recaptcha"]',
    '#captcha-form',
  ],
  errorBanner: [
    'div[role="alert"]:not([data-type="rate-limit"])',
    '.error-snackbar', // UNVERIFIED: Angular snackbar error banner
  ],
};

export function createGeminiAdapter(): BaseAdapter {
  return new BaseAdapter({
    id: 'gemini',
    displayName: 'Gemini',
    selectors: GEMINI_SELECTORS,
    quietPeriodMs: __SADDLE_TEST__ ? 400 : 1500,
    matches: (url) => detectHost(url)?.id === 'gemini',
  });
}
