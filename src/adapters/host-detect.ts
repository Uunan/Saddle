export type HostId = 'chatgpt' | 'gemini' | 'claude' | 'aistudio';

export interface HostDescriptor {
  id: HostId;
  displayName: string;
  hostKey: string;
}

export function detectHost(url: URL): HostDescriptor | null {
  const hostname = url.hostname.toLowerCase();

  if (hostname === 'chatgpt.com' || hostname === 'chat.openai.com') {
    return { id: 'chatgpt', displayName: 'ChatGPT', hostKey: hostname };
  }
  if (hostname === 'gemini.google.com') {
    return { id: 'gemini', displayName: 'Gemini', hostKey: hostname };
  }
  if (hostname === 'claude.ai') {
    return { id: 'claude', displayName: 'Claude', hostKey: hostname };
  }
  if (hostname === 'aistudio.google.com') {
    return { id: 'aistudio', displayName: 'AI Studio', hostKey: hostname };
  }

  if (__SADDLE_TEST__ && hostname === 'localhost') {
    const path = url.pathname.toLowerCase();
    if (path.startsWith('/gemini')) {
      return { id: 'gemini', displayName: 'Gemini', hostKey: 'localhost/gemini' };
    }
    if (path.startsWith('/claude')) {
      return { id: 'claude', displayName: 'Claude', hostKey: 'localhost/claude' };
    }
    if (path.startsWith('/aistudio')) {
      return { id: 'aistudio', displayName: 'AI Studio', hostKey: 'localhost/aistudio' };
    }
    return { id: 'chatgpt', displayName: 'ChatGPT', hostKey: 'localhost/chatgpt' };
  }

  return null;
}
