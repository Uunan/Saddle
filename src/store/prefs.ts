import type { Language } from '../ui/i18n';

export type HostToastMode = 'ask' | 'always' | 'never';
export type ThemeMode = 'dark' | 'light' | 'system';
export type ApprovalMode = 'ask' | 'auto';

export interface SaddlePrefs {
  version: 1;
  language: Language;
  theme: ThemeMode;
  defaultApprovalMode: ApprovalMode;
  hostToastMode: Record<string, HostToastMode>;
  maxSteps: number;
  timeoutMs: number;
  bridgeUrl: string;
  bridgeToken: string;
}

const PREFS_KEY = 'saddle:prefs';

export const DEFAULT_PREFS: SaddlePrefs = {
  version: 1,
  language: 'tr',
  theme: 'dark',
  defaultApprovalMode: 'ask',
  hostToastMode: {},
  maxSteps: 12,
  timeoutMs: 600_000,
  bridgeUrl: 'http://127.0.0.1:4319',
  bridgeToken: '',
};

export function migratePrefs(raw: unknown): SaddlePrefs {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_PREFS, hostToastMode: {} };
  }
  const obj = raw as Record<string, unknown>;
  const language: Language = obj.language === 'en' ? 'en' : 'tr';
  const theme: ThemeMode =
    obj.theme === 'light' || obj.theme === 'system' ? obj.theme : 'dark';
  const defaultApprovalMode: ApprovalMode =
    obj.defaultApprovalMode === 'auto' ? 'auto' : 'ask';
  const maxSteps =
    typeof obj.maxSteps === 'number' && obj.maxSteps >= 1 && obj.maxSteps <= 50
      ? Math.floor(obj.maxSteps)
      : DEFAULT_PREFS.maxSteps;
  const timeoutMs =
    typeof obj.timeoutMs === 'number' && obj.timeoutMs >= 10_000 && obj.timeoutMs <= 3_600_000
      ? Math.floor(obj.timeoutMs)
      : DEFAULT_PREFS.timeoutMs;

  const bridgeUrl =
    typeof obj.bridgeUrl === 'string' && obj.bridgeUrl.trim().length > 0
      ? obj.bridgeUrl.trim()
      : DEFAULT_PREFS.bridgeUrl;
  const bridgeToken = typeof obj.bridgeToken === 'string' ? obj.bridgeToken.trim() : '';

  const hostToastMode: Record<string, HostToastMode> = {};
  if (typeof obj.hostToastMode === 'object' && obj.hostToastMode !== null) {
    for (const [k, v] of Object.entries(obj.hostToastMode as Record<string, unknown>)) {
      if (v === 'ask' || v === 'always' || v === 'never') {
        hostToastMode[k] = v;
      }
    }
  }

  return {
    version: 1,
    language,
    theme,
    defaultApprovalMode,
    hostToastMode,
    maxSteps,
    timeoutMs,
    bridgeUrl,
    bridgeToken,
  };
}

export async function loadPrefs(): Promise<SaddlePrefs> {
  if (typeof chrome === 'undefined' || !chrome.storage?.sync) {
    return { ...DEFAULT_PREFS, hostToastMode: {} };
  }
  const result = await chrome.storage.sync.get(PREFS_KEY);
  return migratePrefs(result[PREFS_KEY]);
}

export async function savePrefs(prefs: SaddlePrefs): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.sync) return;
  await chrome.storage.sync.set({ [PREFS_KEY]: prefs });
}

export function getHostToastMode(prefs: SaddlePrefs, hostKey: string): HostToastMode {
  return prefs.hostToastMode[hostKey] ?? 'ask';
}

export async function setHostToastMode(hostKey: string, mode: HostToastMode): Promise<SaddlePrefs> {
  const prefs = await loadPrefs();
  const updated: SaddlePrefs = {
    ...prefs,
    hostToastMode: {
      ...prefs.hostToastMode,
      [hostKey]: mode,
    },
  };
  await savePrefs(updated);
  return updated;
}
