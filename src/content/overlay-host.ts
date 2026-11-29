const OVERLAY_HOST_ID = 'saddle-overlay-host';
const ISOLATED_EVENTS = [
  'keydown',
  'keypress',
  'keyup',
  'paste',
  'copy',
  'cut',
  'input',
] as const;

export interface OverlayHostHandle {
  shadowRoot: ShadowRoot;
  container: HTMLDivElement;
  unmount: () => void;
}

export function mountOverlayHost(onReattach?: () => void): OverlayHostHandle {
  const existing = document.getElementById(OVERLAY_HOST_ID);
  if (existing) {
    existing.remove();
  }

  const host = document.createElement('div');
  host.id = OVERLAY_HOST_ID;
  host.style.position = 'fixed';
  host.style.inset = '0';
  host.style.zIndex = '2147483647';
  host.style.display = 'block';
  host.style.width = '100vw';
  host.style.height = '100vh';

  const shadowRoot = host.attachShadow({ mode: 'open' });
  const container = document.createElement('div');
  container.id = 'saddle-app-root';
  container.style.width = '100%';
  container.style.height = '100%';
  shadowRoot.appendChild(container);

  const prevOverflow = document.documentElement.style.overflow;
  const prevBodyOverflow = document.body ? document.body.style.overflow : '';
  document.documentElement.style.overflow = 'hidden';
  if (document.body) {
    document.body.style.overflow = 'hidden';
  }

  const stopBubble = (event: Event): void => {
    event.stopPropagation();
  };
  for (const eventName of ISOLATED_EVENTS) {
    host.addEventListener(eventName, stopBubble);
  }

  const attach = (): void => {
    if (!host.isConnected && document.documentElement) {
      document.documentElement.appendChild(host);
    }
  };
  attach();

  let unmounted = false;
  const observer = new MutationObserver(() => {
    if (unmounted) return;
    if (!host.isConnected) {
      attach();
      onReattach?.();
    }
  });
  observer.observe(document.documentElement, { childList: true });

  const unmount = (): void => {
    unmounted = true;
    observer.disconnect();
    for (const eventName of ISOLATED_EVENTS) {
      host.removeEventListener(eventName, stopBubble);
    }
    host.remove();
    document.documentElement.style.overflow = prevOverflow;
    if (document.body) {
      document.body.style.overflow = prevBodyOverflow;
    }
  };

  return { shadowRoot, container, unmount };
}
