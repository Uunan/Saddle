import type { HostId } from '../adapters/host-detect';
import type { ActionPreview, HistoryBatch } from '../core/actions';
import type { ActionResult } from '../core/protocol';

const PROJECTS_KEY = 'saddle:projects';

export interface SessionActionCard {
  verb: string;
  path?: string;
  sizeBytes?: number;
  ok: boolean;
  reason?: string;
  detail?: string;
  diff?: ActionPreview['diff'];
  diffStats?: { added: number; removed: number };
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  timestamp: string;
  durationSec?: number;
  actions?: SessionActionCard[];
  blocker?: 'login' | 'rate_limit' | 'captcha' | 'error';
  protocolError?: boolean;
}

export interface ProjectSession {
  id: string;
  projectId: string;
  title: string;
  hostId: HostId;
  conversationUrl: string | null;
  messages: ChatMessage[];
  undoStack: HistoryBatch[];
  lastResults?: ActionResult[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMeta {
  id: string;
  name: string;
  createdAt: string;
}

export interface ProjectsStoreData {
  version: 1;
  projects: ProjectMeta[];
  sessions: ProjectSession[];
  activeProjectId: string | null;
  activeSessionId: string | null;
}

export const EMPTY_PROJECTS_STORE: ProjectsStoreData = {
  version: 1,
  projects: [],
  sessions: [],
  activeProjectId: null,
  activeSessionId: null,
};

export function migrateProjectsStore(raw: unknown): ProjectsStoreData {
  if (typeof raw !== 'object' || raw === null) {
    return { ...EMPTY_PROJECTS_STORE, projects: [], sessions: [] };
  }
  const obj = raw as Record<string, unknown>;
  const projects = Array.isArray(obj.projects)
    ? (obj.projects.filter(
        (p): p is ProjectMeta =>
          typeof p === 'object' &&
          p !== null &&
          typeof (p as ProjectMeta).id === 'string' &&
          typeof (p as ProjectMeta).name === 'string',
      ) as ProjectMeta[])
    : [];

  const sessions = Array.isArray(obj.sessions)
    ? (obj.sessions.filter(
        (s): s is ProjectSession =>
          typeof s === 'object' &&
          s !== null &&
          typeof (s as ProjectSession).id === 'string' &&
          typeof (s as ProjectSession).projectId === 'string',
      ) as ProjectSession[])
    : [];

  return {
    version: 1,
    projects,
    sessions,
    activeProjectId: typeof obj.activeProjectId === 'string' ? obj.activeProjectId : null,
    activeSessionId: typeof obj.activeSessionId === 'string' ? obj.activeSessionId : null,
  };
}

export async function loadProjectsStore(): Promise<ProjectsStoreData> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return { ...EMPTY_PROJECTS_STORE, projects: [], sessions: [] };
  }
  const res = await chrome.storage.local.get(PROJECTS_KEY);
  return migrateProjectsStore(res[PROJECTS_KEY]);
}

export async function saveProjectsStore(data: ProjectsStoreData): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
  await chrome.storage.local.set({ [PROJECTS_KEY]: data });
}

export async function resetAllProjectData(): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.remove(PROJECTS_KEY);
  }
}

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
