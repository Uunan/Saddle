import { createChatGPTAdapter } from './chatgpt';
import type { HostId } from './host-detect';
import type { HostAdapter } from './types';

export function createAdapterForHost(hostId: HostId): HostAdapter {
  switch (hostId) {
    case 'chatgpt':
      return createChatGPTAdapter();
    case 'gemini':
    case 'claude':
    case 'aistudio':
      // Remaining adapters implemented in Milestone 7.
      return createChatGPTAdapter();
  }
}
