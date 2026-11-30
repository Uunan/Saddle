import { normalizeBridgeUrl, type BridgeMessagePayload } from '../core/bridge';

const TOGGLE_MESSAGE = { type: 'SADDLE_TOGGLE_OVERLAY' } as const;

async function toggleTabOverlay(tabId?: number): Promise<void> {
  if (typeof tabId !== 'number') return;
  try {
    await chrome.tabs.sendMessage(tabId, TOGGLE_MESSAGE);
  } catch {
    // Content script may not be injected on unsupported tabs; ignore safely.
  }
}

chrome.action.onClicked.addListener((tab) => {
  void toggleTabOverlay(tab.id);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-overlay') return;
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await toggleTabOverlay(activeTab?.id);
});

async function handleBridgeMessage(msg: BridgeMessagePayload) {
  try {
    const baseUrl = normalizeBridgeUrl(msg.baseUrl);
    if (!baseUrl) {
      return { ok: false, error: 'Bridge URL is required.' };
    }
    if (msg.path !== '/health' && msg.path !== '/exec') {
      return { ok: false, error: 'Unsupported bridge path.' };
    }
    const res = await fetch(`${baseUrl}${msg.path}`, {
      method: msg.method,
      headers: {
        Authorization: `Bearer ${msg.token}`,
        ...(msg.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: msg.body ? JSON.stringify(msg.body) : undefined,
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`,
      };
    }
    return { ok: true, status: res.status, data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

chrome.runtime.onMessage.addListener((msg: unknown, _sender, sendResponse) => {
  if (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === 'SADDLE_BRIDGE_REQUEST'
  ) {
    void handleBridgeMessage(msg as BridgeMessagePayload).then(sendResponse);
    return true;
  }
  return false;
});
