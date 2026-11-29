import { BaseAdapter } from './base';
import { detectHost } from './host-detect';
import type { SelectorMap } from './types';

// TODO(v2): Inject Saddle's harness system prompt into AI Studio's dedicated
// system-instructions textarea/panel instead of prepending it to the user turn.
// For v1, everything is sent as a normal chat message for reliability across layouts.

export const AISTUDIO_SELECTORS: SelectorMap = {
  composer: [
    'textarea[aria-label*="Type something" i]', // UNVERIFIED: AI Studio prompt textarea aria-label
    'ms-autosize-textarea textarea', // UNVERIFIED: AI Studio Angular autosize textarea
    'textarea[placeholder*="Start typing" i]', // UNVERIFIED: AI Studio placeholder
    '[role="textbox"][contenteditable="true"]',
  ],
  sendButton: [
    'button[aria-label="Run"]', // UNVERIFIED: AI Studio Run button aria-label
    'button[data-testid="run-button"]', // UNVERIFIED: assumed Run button testid
    'run-button button', // UNVERIFIED: AI Studio custom run-button component
    'button[aria-label*="Send" i]',
  ],
  stopButton: [
    'button[aria-label*="Stop" i]',
    'run-button button[aria-label*="Cancel" i]', // UNVERIFIED: AI Studio cancel button state
  ],
  newChatButton: [
    'a[href*="/prompts/new_chat"]', // UNVERIFIED: AI Studio new prompt route link
    'button[aria-label*="New prompt" i]', // UNVERIFIED: AI Studio new prompt button
  ],
  assistantMessage: [
    'ms-chat-turn[data-turn-role="Model"]', // UNVERIFIED: AI Studio model turn element
    '[data-message-author-role="model"]', // UNVERIFIED: assumed model turn attribute
    '.model-turn', // UNVERIFIED: AI Studio model turn class
  ],
  messageContainer: [
    'ms-chat-session', // UNVERIFIED: AI Studio chat session container
    'main',
  ],
  attachmentChip: [
    '.attachment-chip', // UNVERIFIED: assumed attachment chip
    '[data-testid="attachment-chip"]', // UNVERIFIED: assumed attachment testid
  ],
  loginWall: [
    'a[href*="accounts.google.com/ServiceLogin"]',
    'button[aria-label*="Sign in" i]',
  ],
  rateLimitBanner: [
    '[data-testid="rate-limit-banner"]', // UNVERIFIED: assumed rate-limit banner
    '[role="alert"][data-type="rate-limit"]', // UNVERIFIED: assumed rate-limit alert
  ],
  captchaGate: [
    'iframe[src*="recaptcha"]',
  ],
  errorBanner: [
    'ms-error-banner', // UNVERIFIED: AI Studio error banner tag
    'div[role="alert"]:not([data-type="rate-limit"])',
  ],
};

export function createAIStudioAdapter(): BaseAdapter {
  return new BaseAdapter({
    id: 'aistudio',
    displayName: 'AI Studio',
    selectors: AISTUDIO_SELECTORS,
    quietPeriodMs: __SADDLE_TEST__ ? 400 : 1500,
    matches: (url) => detectHost(url)?.id === 'aistudio',
  });
}
