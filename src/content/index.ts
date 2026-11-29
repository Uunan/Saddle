import { mountOverlayHost, type OverlayHostHandle } from './overlay-host';

const SESSION_ACTIVE_KEY = 'saddle:active';
let activeOverlay: OverlayHostHandle | null = null;

function mountShellOverlay(): void {
  if (activeOverlay) return;
  const handle = mountOverlayHost();
  activeOverlay = handle;

  const shell = document.createElement('div');
  shell.setAttribute('role', 'dialog');
  shell.setAttribute('aria-label', 'Saddle');
  shell.style.width = '100%';
  shell.style.height = '100%';
  shell.style.background = '#0f1115';
  shell.style.color = '#e6edf3';
  shell.style.fontFamily = 'ui-sans-serif, system-ui, -apple-system, sans-serif';
  shell.style.display = 'flex';
  shell.style.alignItems = 'center';
  shell.style.justifyContent = 'center';

  const title = document.createElement('h1');
  title.textContent = 'Saddle';
  shell.appendChild(title);

  handle.container.appendChild(shell);
  try {
    sessionStorage.setItem(SESSION_ACTIVE_KEY, '1');
  } catch {
    // Ignore sessionStorage restrictions.
  }
}

function unmountShellOverlay(): void {
  if (!activeOverlay) return;
  activeOverlay.unmount();
  activeOverlay = null;
  try {
    sessionStorage.removeItem(SESSION_ACTIVE_KEY);
  } catch {
    // Ignore sessionStorage restrictions.
  }
}

function toggleOverlay(): void {
  if (activeOverlay) {
    unmountShellOverlay();
  } else {
    mountShellOverlay();
  }
}

chrome.runtime.onMessage.addListener((msg: unknown) => {
  if (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === 'SADDLE_TOGGLE_OVERLAY'
  ) {
    toggleOverlay();
  }
});

function init(): void {
  try {
    if (sessionStorage.getItem(SESSION_ACTIVE_KEY) === '1' || __SADDLE_TEST__) {
      mountShellOverlay();
    }
  } catch {
    if (__SADDLE_TEST__) {
      mountShellOverlay();
    }
  }
}

init();
