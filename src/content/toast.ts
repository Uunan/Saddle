import saddleEmblemUrl from '../assets/saddle-emblem.png';
import type { Messages } from '../ui/i18n';

const TOAST_HOST_ID = 'saddle-toast-host';
const AUTO_HIDE_MS = 12_000;

export interface ToastCallbacks {
  onOpen: () => void;
  onNotNow: () => void;
  onAlwaysHost: () => void;
  onNeverHost: () => void;
}

const TOAST_CSS = `
:host {
  all: initial;
  position: fixed;
  top: 16px;
  right: 16px;
  z-index: 2147483647;
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
.toast {
  width: 310px;
  background: #17181c;
  color: #eceef2;
  border: 1px solid #2a2d35;
  border-radius: 11px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
}
.mark-img {
  width: 22px;
  height: 19px;
  object-fit: contain;
  display: block;
  flex-shrink: 0;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
button {
  font-family: inherit;
  font-size: 12px;
  line-height: 1.2;
  border-radius: 7px;
  padding: 6px 10px;
  cursor: pointer;
  border: 1px solid #2a2d35;
  background: #1e2025;
  color: #d0d4dc;
}
button:hover {
  background: #252830;
}
button:focus-visible {
  outline: 2px solid #2589ff;
  outline-offset: 1px;
}
button.primary {
  background: #2589ff;
  border-color: #2589ff;
  color: #ffffff;
  font-weight: 600;
}
button.primary:hover {
  background: #3b96ff;
}
`;

export function showActivationToast(messages: Messages, callbacks: ToastCallbacks): () => void {
  const existing = document.getElementById(TOAST_HOST_ID);
  if (existing) existing.remove();

  const host = document.createElement('div');
  host.id = TOAST_HOST_ID;
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = TOAST_CSS;
  shadow.appendChild(style);

  const card = document.createElement('div');
  card.className = 'toast';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', messages.toastQuestion);

  const header = document.createElement('div');
  header.className = 'header';
  const mark = document.createElement('img');
  mark.className = 'mark-img';
  mark.src = saddleEmblemUrl;
  mark.alt = '';
  const title = document.createElement('span');
  title.textContent = messages.toastQuestion;
  header.append(mark, title);

  const actions = document.createElement('div');
  actions.className = 'actions';

  let timer: ReturnType<typeof setTimeout> | null = null;
  const dismiss = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    host.remove();
  };

  const makeButton = (label: string, className: string, handler: () => void): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    if (className) btn.className = className;
    btn.textContent = label;
    btn.addEventListener('click', () => {
      dismiss();
      handler();
    });
    return btn;
  };

  actions.append(
    makeButton(messages.toastOpen, 'primary', callbacks.onOpen),
    makeButton(messages.toastNotNow, '', callbacks.onNotNow),
    makeButton(messages.toastAlwaysHost, '', callbacks.onAlwaysHost),
    makeButton(messages.toastNeverHost, '', callbacks.onNeverHost),
  );

  card.append(header, actions);
  shadow.appendChild(card);

  if (document.documentElement) {
    document.documentElement.appendChild(host);
  }

  timer = setTimeout(dismiss, AUTO_HIDE_MS);
  return dismiss;
}
