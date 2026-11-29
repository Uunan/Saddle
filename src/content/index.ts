import { h, render } from 'preact';
import { detectHost, type HostDescriptor } from '../adapters/host-detect';
import {
  getHostToastMode,
  loadPrefs,
  setHostToastMode,
  type SaddlePrefs,
} from '../store/prefs';
import { App } from '../ui/App';
import { getMessages } from '../ui/i18n';
import { mountOverlayHost, type OverlayHostHandle } from './overlay-host';
import { showActivationToast } from './toast';

const SESSION_ACTIVE_KEY = 'saddle:active';

let activeOverlay: OverlayHostHandle | null = null;
let dismissToast: (() => void) | null = null;
let toastShownThisLoad = false;

function getSafeSessionFlag(): boolean {
  try {
    return sessionStorage.getItem(SESSION_ACTIVE_KEY) === '1';
  } catch {
    return false;
  }
}

function setSafeSessionFlag(active: boolean): void {
  try {
    if (active) {
      sessionStorage.setItem(SESSION_ACTIVE_KEY, '1');
    } else {
      sessionStorage.removeItem(SESSION_ACTIVE_KEY);
    }
  } catch {
    // Ignore restricted sessionStorage contexts.
  }
}

async function mountOverlay(host: HostDescriptor, prefs?: SaddlePrefs): Promise<void> {
  if (activeOverlay) return;
  dismissToast?.();
  dismissToast = null;

  const resolvedPrefs = prefs ?? (await loadPrefs());
  const handle = mountOverlayHost();
  activeOverlay = handle;
  setSafeSessionFlag(true);

  render(
    h(App, {
      host,
      initialPrefs: resolvedPrefs,
      onClose: () => unmountOverlay(),
    }),
    handle.container,
  );
}

function unmountOverlay(): void {
  if (!activeOverlay) return;
  render(null, activeOverlay.container);
  activeOverlay.unmount();
  activeOverlay = null;
  setSafeSessionFlag(false);
}

async function toggleOverlay(host: HostDescriptor): Promise<void> {
  if (activeOverlay) {
    unmountOverlay();
  } else {
    await mountOverlay(host);
  }
}

async function bootstrap(): Promise<void> {
  const host = detectHost(new URL(window.location.href));
  if (!host) return;

  chrome.runtime.onMessage.addListener((msg: unknown) => {
    if (
      typeof msg === 'object' &&
      msg !== null &&
      (msg as { type?: unknown }).type === 'SADDLE_TOGGLE_OVERLAY'
    ) {
      void toggleOverlay(host);
    }
  });

  const prefs = await loadPrefs();
  if (getSafeSessionFlag()) {
    await mountOverlay(host, prefs);
    return;
  }

  const mode = getHostToastMode(prefs, host.hostKey);
  if (mode === 'always') {
    await mountOverlay(host, prefs);
    return;
  }
  if (mode === 'never' || toastShownThisLoad) {
    return;
  }

  toastShownThisLoad = true;
  const messages = getMessages(prefs.language);
  dismissToast = showActivationToast(messages, {
    onOpen: () => {
      void mountOverlay(host, prefs);
    },
    onNotNow: () => {
      // Do nothing; stays dismissed for this page load.
    },
    onAlwaysHost: () => {
      void setHostToastMode(host.hostKey, 'always').then((updated) => mountOverlay(host, updated));
    },
    onNeverHost: () => {
      void setHostToastMode(host.hostKey, 'never');
    },
  });
}

void bootstrap();
