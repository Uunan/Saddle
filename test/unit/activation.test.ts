import { describe, expect, it, vi } from 'vitest';
import { detectHost } from '../../src/adapters/host-detect';
import { showActivationToast } from '../../src/content/toast';
import { DEFAULT_PREFS, getHostToastMode, migratePrefs } from '../../src/store/prefs';
import { formatMessage, getMessages } from '../../src/ui/i18n';

describe('prefs migration and host detection', () => {
  it('migrates invalid or missing prefs safely', () => {
    expect(migratePrefs(null)).toEqual(DEFAULT_PREFS);
    const migrated = migratePrefs({
      language: 'en',
      theme: 'light',
      defaultApprovalMode: 'auto',
      maxSteps: 999,
      hostToastMode: { 'chatgpt.com': 'never', bad: 'invalid' },
    });
    expect(migrated.language).toBe('en');
    expect(migrated.theme).toBe('light');
    expect(migrated.defaultApprovalMode).toBe('auto');
    expect(migrated.maxSteps).toBe(DEFAULT_PREFS.maxSteps);
    expect(migrated.hostToastMode).toEqual({ 'chatgpt.com': 'never' });
    expect(getHostToastMode(migrated, 'chatgpt.com')).toBe('never');
    expect(getHostToastMode(migrated, 'claude.ai')).toBe('ask');
  });

  it('detects supported hosts and localhost test routes', () => {
    expect(detectHost(new URL('https://chatgpt.com/c/123'))?.id).toBe('chatgpt');
    expect(detectHost(new URL('https://chat.openai.com/'))?.id).toBe('chatgpt');
    expect(detectHost(new URL('https://gemini.google.com/app'))?.id).toBe('gemini');
    expect(detectHost(new URL('https://claude.ai/new'))?.id).toBe('claude');
    expect(detectHost(new URL('https://aistudio.google.com/prompts/new_chat'))?.id).toBe('aistudio');
    expect(detectHost(new URL('https://example.com/'))).toBeNull();
    expect(detectHost(new URL('http://localhost:3000/claude/'))?.id).toBe('claude');
  });
});

describe('i18n and toast', () => {
  it('provides Turkish by default and formats placeholders', () => {
    const tr = getMessages('tr');
    expect(tr.toastQuestion).toBe('Saddle açılsın mı?');
    expect(formatMessage(tr.stepCounter, { step: 3, max: 12 })).toBe('adım 3/12');
    expect(getMessages('en').toastOpen).toBe('Open');
  });

  it('renders toast buttons and triggers callbacks', () => {
    const onOpen = vi.fn();
    const onNotNow = vi.fn();
    const onAlwaysHost = vi.fn();
    const onNeverHost = vi.fn();

    const dismiss = showActivationToast(getMessages('tr'), {
      onOpen,
      onNotNow,
      onAlwaysHost,
      onNeverHost,
    });

    const host = document.getElementById('saddle-toast-host');
    expect(host).not.toBeNull();
    const buttons = host!.shadowRoot!.querySelectorAll('button');
    expect(buttons).toHaveLength(4);
    buttons[0]!.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(document.getElementById('saddle-toast-host')).toBeNull();
    dismiss();
  });
});
