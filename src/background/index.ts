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
