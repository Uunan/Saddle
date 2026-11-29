import { createAIStudioAdapter } from './aistudio';
import { createChatGPTAdapter } from './chatgpt';
import { createClaudeAdapter } from './claude';
import { createGeminiAdapter } from './gemini';
import type { HostId } from './host-detect';
import type { HostAdapter } from './types';

export function createAdapterForHost(hostId: HostId): HostAdapter {
  switch (hostId) {
    case 'chatgpt':
      return createChatGPTAdapter();
    case 'gemini':
      return createGeminiAdapter();
    case 'claude':
      return createClaudeAdapter();
    case 'aistudio':
      return createAIStudioAdapter();
  }
}
