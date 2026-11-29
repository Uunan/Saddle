import { describe, expect, it } from 'vitest';
import { mountOverlayHost } from '../../src/content/overlay-host';

describe('overlay-host scaffold', () => {
  it('mounts shadow root on documentElement and cleans up on unmount', () => {
    const handle = mountOverlayHost();
    const host = document.getElementById('saddle-overlay-host');
    expect(host).not.toBeNull();
    expect(host?.parentElement).toBe(document.documentElement);
    expect(handle.shadowRoot.getElementById('saddle-app-root')).toBe(handle.container);
    expect(document.documentElement.style.overflow).toBe('hidden');

    handle.unmount();
    expect(document.getElementById('saddle-overlay-host')).toBeNull();
    expect(document.documentElement.style.overflow).toBe('');
  });
});
