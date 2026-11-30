import { useEffect, useRef, useState } from 'preact/hooks';
import saddleEmblemUrl from '../assets/saddle-emblem.png';
import { formatSelectorReportText, runDiagnosticPing } from '../adapters/base';
import type { HostDescriptor } from '../adapters/host-detect';
import type {
  BlockerType,
  DiagnosticPingReport,
  HostAdapter,
  SelectorReport,
} from '../adapters/types';
import type { ActionPreview } from '../core/actions';
import { diffStats, undoHistoryBatch } from '../core/actions';
import {
  isApprovalRequiredAction,
  runAgentLoop,
  type AgentLoopState,
} from '../core/agent-loop';
import {
  checkBridgeHealth,
  execBridgeCommand,
  type BridgeHealthResult,
} from '../core/bridge';
import { extractLiveStreamPreview } from '../core/parser';
import { buildPreviewBundleHtml, PREVIEW_ERROR_MESSAGE_TYPE } from '../core/preview';
import {
  formatConversationHistory,
  isRootConversationUrl,
  normalizeConversationUrl,
} from '../core/prompt';
import type { TodoItem } from '../core/protocol';
import { formatBytes } from '../core/tree';
import {
  DirectoryHandleProjectFS,
  pickProjectDirectory,
  type FsEntry,
  type ProjectFS,
} from '../fs/project-fs';
import {
  clearAllProjectHandles,
  loadProjectHandle,
  queryHandlePermission,
  requestHandlePermission,
  saveProjectHandle,
  type HandlePermissionState,
} from '../store/handles';
import {
  getHostToastMode,
  savePrefs,
  type ApprovalMode,
  type HostToastMode,
  type SaddlePrefs,
  type ThemeMode,
} from '../store/prefs';
import {
  createId,
  EMPTY_PROJECTS_STORE,
  loadProjectsStore,
  resetAllProjectData,
  saveProjectsStore,
  type ChatMessage,
  type ProjectMeta,
  type ProjectSession,
  type ProjectsStoreData,
  type SessionActionCard,
} from '../store/projects';
import { ActionCardView, DiffBlock } from './ActionCard';
import { formatMessage, getMessages, type Language, type Messages } from './i18n';
import { SafeMarkdown } from './markdown';
import styles from './styles.css?inline';

export interface AppProps {
  host: HostDescriptor;
  adapter: HostAdapter;
  initialPrefs: SaddlePrefs;
  onClose: () => void;
}

interface PendingApprovalState {
  previews: ActionPreview[];
  selected: Set<number>;
  allowCmds: Set<string>;
  resolve: (decision: Set<number> | null) => void;
}

function blockerText(blocker: BlockerType, m: Messages): string {
  switch (blocker) {
    case 'login':
      return m.blockerLogin;
    case 'rate_limit':
      return m.blockerRateLimit;
    case 'captcha':
      return m.blockerCaptcha;
    case 'error':
      return m.blockerError;
  }
}

function loopStateLabel(loopState: AgentLoopState, m: Messages): string {
  switch (loopState) {
    case 'error':
      return m.statusError;
    case 'sending':
      return m.statusSending;
    case 'waiting':
      return m.statusGenerating;
    case 'parsing':
      return m.statusParsing;
    case 'approval':
      return m.statusApproval;
    case 'applying':
      return m.statusApplying;
    case 'feedback':
      return m.statusFeedback;
    default:
      return m.statusReady;
  }
}

export function App({ host, adapter, initialPrefs, onClose }: AppProps) {
  const [prefs, setPrefs] = useState<SaddlePrefs>(initialPrefs);
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(initialPrefs.defaultApprovalMode);
  const [store, setStore] = useState<ProjectsStoreData>(EMPTY_PROJECTS_STORE);
  const [fs, setFs] = useState<ProjectFS | null>(null);
  const [handleState, setHandleState] = useState<'none' | 'prompt' | 'granted'>('none');
  const [activeHandle, setActiveHandle] = useState<FileSystemDirectoryHandle | null>(null);

  const [treeEntries, setTreeEntries] = useState<FsEntry[]>([]);
  const [fileFilter, setFileFilter] = useState<string>('');
  const [changedPaths, setChangedPaths] = useState<Set<string>>(new Set());
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedFileContent, setSelectedFileContent] = useState<string>('');
  const [selectedDiffCard, setSelectedDiffCard] = useState<SessionActionCard | null>(null);

  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(
    typeof window !== 'undefined' ? window.innerWidth > 960 : true,
  );
  const [rightTab, setRightTab] = useState<'files' | 'viewer' | 'diff' | 'preview'>('files');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewErrors, setPreviewErrors] = useState<string[]>([]);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [settingsTab, setSettingsTab] = useState<'general' | 'diagnostics'>('general');

  const [bridgeStatus, setBridgeStatus] = useState<BridgeHealthResult | null>(null);
  const [bridgeTesting, setBridgeTesting] = useState<boolean>(false);

  const [diagReport, setDiagReport] = useState<SelectorReport | null>(null);
  const [pingReport, setPingReport] = useState<DiagnosticPingReport | null>(null);
  const [pingRunning, setPingRunning] = useState<boolean>(false);
  const [copiedDiag, setCopiedDiag] = useState<boolean>(false);

  const [composerText, setComposerText] = useState<string>('');
  const [loopState, setLoopState] = useState<AgentLoopState>('idle');
  const [progressText, setProgressText] = useState<string>('');
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [stepProgress, setStepProgress] = useState<{ step: number; max: number }>({
    step: 0,
    max: initialPrefs.maxSteps,
  });
  const [pendingApproval, setPendingApproval] = useState<PendingApprovalState | null>(null);
  const [protocolFailureState, setProtocolFailureState] = useState<{
    canRetry: boolean;
    failures: number;
  } | null>(null);
  const [blockerBanner, setBlockerBanner] = useState<BlockerType | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [sessionTodos, setSessionTodos] = useState<TodoItem[]>([]);
  const [todosCollapsed, setTodosCollapsed] = useState<boolean>(false);

  const abortRef = useRef<AbortController | null>(null);
  const runStartRef = useRef<number | null>(null);
  const storeRef = useRef<ProjectsStoreData>(store);
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const sessionAllowedCommandsRef = useRef<Set<string>>(new Set());
  const rightTabRef = useRef<'files' | 'viewer' | 'diff' | 'preview'>(rightTab);
  rightTabRef.current = rightTab;

  const m = getMessages(prefs.language);
  const isRunning =
    loopState !== 'idle' && loopState !== 'done' && loopState !== 'error';

  useEffect(() => {
    if (!isRunning) return;
    if (runStartRef.current === null) {
      runStartRef.current = Date.now();
    }
    const tick = (): void => {
      if (runStartRef.current !== null) {
        setElapsedSec(Math.floor((Date.now() - runStartRef.current) / 1000));
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [isRunning]);

  const activeProject =
    store.projects.find((p) => p.id === store.activeProjectId) ?? null;
  const activeSession =
    store.sessions.find((s) => s.id === store.activeSessionId) ?? null;

  const resetTransientRunUi = (): void => {
    setLoopState('idle');
    setProgressText('');
    setStepProgress({ step: 0, max: prefs.maxSteps });
    setErrorBanner(null);
    setBlockerBanner(null);
    setProtocolFailureState(null);
    setSelectedDiffCard(null);
    setSessionTodos([]);
    setTodosCollapsed(false);
  };

  useEffect(() => {
    const el = messagesScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [activeSession?.messages.length, pendingApproval, errorBanner, protocolFailureState]);

  useEffect(() => {
    const el = messagesScrollRef.current;
    if (!el || !progressText) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 180) {
      el.scrollTop = el.scrollHeight;
    }
  }, [progressText]);

  const updateStore = (updater: (prev: ProjectsStoreData) => ProjectsStoreData): Promise<void> => {
    const next = updater(storeRef.current);
    storeRef.current = next;
    setStore(next);
    persistQueueRef.current = persistQueueRef.current.then(() => saveProjectsStore(next));
    return persistQueueRef.current;
  };

  const persistStore = (next: ProjectsStoreData): Promise<void> => updateStore(() => next);

  const refreshTree = async (targetFs: ProjectFS | null): Promise<void> => {
    if (!targetFs) {
      setTreeEntries([]);
      return;
    }
    try {
      const { entries } = await targetFs.tree(400);
      setTreeEntries(entries);
    } catch {
      setTreeEntries([]);
    }
  };

  const activateHandleForProject = async (projectId: string): Promise<void> => {
    try {
      const handle = await loadProjectHandle(projectId);
      if (!handle) {
        setActiveHandle(null);
        setFs(null);
        setHandleState('none');
        setTreeEntries([]);
        return;
      }
      setActiveHandle(handle);
      const perm: HandlePermissionState = await queryHandlePermission(handle);
      if (perm === 'granted') {
        const nextFs = new DirectoryHandleProjectFS(handle);
        setFs(nextFs);
        setHandleState('granted');
        await refreshTree(nextFs);
      } else {
        setFs(null);
        setHandleState('prompt');
        setTreeEntries([]);
      }
    } catch {
      setActiveHandle(null);
      setFs(null);
      setHandleState('none');
    }
  };

  useEffect(() => {
    void (async () => {
      const loaded = await loadProjectsStore();
      storeRef.current = loaded;
      setStore(loaded);
      if (loaded.activeProjectId) {
        await activateHandleForProject(loaded.activeProjectId);
      }
      if (initialPrefs.bridgeToken.trim()) {
        const health = await checkBridgeHealth(initialPrefs.bridgeUrl, initialPrefs.bridgeToken);
        setBridgeStatus(health);
      }
    })();

    const onResize = (): void => {
      setRightPanelOpen(window.innerWidth > 960);
    };
    const onMessage = (event: MessageEvent): void => {
      if (
        typeof event.data === 'object' &&
        event.data !== null &&
        (event.data as { type?: unknown }).type === PREVIEW_ERROR_MESSAGE_TYPE
      ) {
        const errMsg = String((event.data as { message?: unknown }).message ?? 'Runtime error');
        setPreviewErrors((prev) => (prev.includes(errMsg) ? prev : [...prev.slice(-19), errMsg]));
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('message', onMessage);
    };
  }, []);

  const handlePickNewProject = async (): Promise<void> => {
    if (isRunning) return;
    try {
      const handle = await pickProjectDirectory();
      const projectId = createId('proj');
      const sessionId = createId('sess');
      const now = new Date().toISOString();

      await saveProjectHandle(projectId, handle);
      const newProject: ProjectMeta = {
        id: projectId,
        name: handle.name || 'project',
        createdAt: now,
      };
      const newSession: ProjectSession = {
        id: sessionId,
        projectId,
        title: `${m.newSession} #1`,
        hostId: host.id,
        conversationUrl: adapter.currentConversationUrl(),
        messages: [],
        undoStack: [],
        createdAt: now,
        updatedAt: now,
      };

      const next: ProjectsStoreData = {
        version: 1,
        projects: [...storeRef.current.projects, newProject],
        sessions: [...storeRef.current.sessions, newSession],
        activeProjectId: projectId,
        activeSessionId: sessionId,
      };
      await persistStore(next);
      resetTransientRunUi();
      setActiveHandle(handle);
      const nextFs = new DirectoryHandleProjectFS(handle);
      setFs(nextFs);
      setHandleState('granted');
      setChangedPaths(new Set());
      setSelectedFilePath(null);
      setSelectedFileContent('');
      await refreshTree(nextFs);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleBindExistingProject = async (): Promise<void> => {
    if (!activeProject) return;
    try {
      const handle = await pickProjectDirectory();
      await saveProjectHandle(activeProject.id, handle);
      setActiveHandle(handle);
      const nextFs = new DirectoryHandleProjectFS(handle);
      setFs(nextFs);
      setHandleState('granted');
      await refreshTree(nextFs);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRenewPermission = async (): Promise<void> => {
    if (!activeHandle) return;
    const perm = await requestHandlePermission(activeHandle);
    if (perm === 'granted') {
      const nextFs = new DirectoryHandleProjectFS(activeHandle);
      setFs(nextFs);
      setHandleState('granted');
      await refreshTree(nextFs);
    }
  };

  const handleSelectProject = async (projectId: string): Promise<void> => {
    if (isRunning) return;
    const projectSessions = storeRef.current.sessions.filter((s) => s.projectId === projectId);
    const nextSessionId = projectSessions[0]?.id ?? null;
    await persistStore({
      ...storeRef.current,
      activeProjectId: projectId,
      activeSessionId: nextSessionId,
    });
    resetTransientRunUi();
    setSelectedFilePath(null);
    setSelectedFileContent('');
    setChangedPaths(new Set());
    await activateHandleForProject(projectId);
  };

  const handleCreateSession = async (projectId: string): Promise<void> => {
    if (isRunning) return;
    const now = new Date().toISOString();
    const sessionId = createId('sess');
    resetTransientRunUi();
    await updateStore((prev) => {
      const count = prev.sessions.filter((s) => s.projectId === projectId).length + 1;
      const session: ProjectSession = {
        id: sessionId,
        projectId,
        title: `${m.newSession} #${count}`,
        hostId: host.id,
        conversationUrl: null,
        messages: [],
        undoStack: [],
        createdAt: now,
        updatedAt: now,
      };
      return {
        ...prev,
        activeProjectId: projectId,
        activeSessionId: session.id,
        sessions: [...prev.sessions, session],
      };
    });
    void adapter.newChat().then(() => {
      const freshUrl = adapter.currentConversationUrl();
      if (!freshUrl) return;
      void updateStore((cur) => ({
        ...cur,
        sessions: cur.sessions.map((s) =>
          s.id === sessionId && !s.conversationUrl ? { ...s, conversationUrl: freshUrl } : s,
        ),
      }));
    });
  };

  const handleSelectSession = async (session: ProjectSession): Promise<void> => {
    if (isRunning) return;
    resetTransientRunUi();
    await updateStore((prev) => ({
      ...prev,
      activeProjectId: session.projectId,
      activeSessionId: session.id,
    }));
    if (session.projectId !== activeProject?.id) {
      await activateHandleForProject(session.projectId);
    }
    if (session.hostId === host.id && session.conversationUrl) {
      await adapter.openConversation(session.conversationUrl);
    }
  };

  const appendMessageToSession = (
    sessionId: string,
    msg: ChatMessage,
    newHistoryBatch?: ProjectSession['undoStack'][number] | null,
  ): Promise<void> =>
    updateStore((cur) => ({
      ...cur,
      sessions: cur.sessions.map((s) => {
        if (s.id !== sessionId) return s;
        return {
          ...s,
          conversationUrl: adapter.currentConversationUrl() ?? s.conversationUrl,
          messages: [...s.messages, msg],
          undoStack: newHistoryBatch ? [...s.undoStack, newHistoryBatch] : s.undoStack,
          updatedAt: new Date().toISOString(),
        };
      }),
    }));

  const executeRun = async (
    text: string,
    opts?: {
      isProtocolCorrection?: boolean;
      initialProtocolFailures?: number;
      isFirstTurnNewChatRetry?: boolean;
    },
  ): Promise<void> => {
    if (!fs || !activeSession || (isRunning && !opts?.isFirstTurnNewChatRetry)) return;

    setBlockerBanner(null);
    setErrorBanner(null);
    setProtocolFailureState(null);
    setProgressText('');

    // Send the full harness prompt on turn 1 OR when truly switching to another host/empty/different chat.
    const hasPriorHistory = activeSession.messages.some((msg) => msg.role === 'assistant');
    const savedUrl = normalizeConversationUrl(activeSession.conversationUrl);
    const currentUrl = normalizeConversationUrl(adapter.currentConversationUrl());
    const domHasAssistantMessages = adapter.getLastAssistantMessage() !== null;
    const switchedSpecificUrls =
      !isRootConversationUrl(savedUrl) &&
      !isRootConversationUrl(currentUrl) &&
      savedUrl !== currentUrl;
    const urlChanged =
      hasPriorHistory &&
      (activeSession.hostId !== adapter.id || !domHasAssistantMessages || switchedSpecificUrls);
    const isFirstTurn = !hasPriorHistory || urlChanged;
    const conversationHistory = urlChanged
      ? formatConversationHistory(activeSession.messages)
      : undefined;

    if (!opts?.isProtocolCorrection && !opts?.isFirstTurnNewChatRetry) {
      await appendMessageToSession(activeSession.id, {
        id: createId('msg'),
        role: 'user',
        text,
        timestamp: new Date().toISOString(),
      });
    }

    const controller = new AbortController();
    abortRef.current = controller;
    runStartRef.current = Date.now();
    setElapsedSec(0);
    let turnAssistantMsgId: string | null = null;
    let bridgeReady = Boolean(bridgeStatus?.ok && prefs.bridgeToken.trim());
    if (!bridgeReady && prefs.bridgeToken.trim()) {
      const health = await checkBridgeHealth(prefs.bridgeUrl, prefs.bridgeToken);
      setBridgeStatus(health);
      bridgeReady = health.ok;
    }

    const syncSessionConversationUrl = (): void => {
      const latestUrl = adapter.currentConversationUrl();
      if (!latestUrl) return;
      void updateStore((cur) => ({
        ...cur,
        sessions: cur.sessions.map((s) =>
          s.id === activeSession.id
            ? { ...s, hostId: adapter.id, conversationUrl: latestUrl }
            : s,
        ),
      }));
    };

    const result = await runAgentLoop({
      adapter,
      fs,
      userRequest: text,
      isFirstTurn,
      conversationHistory,
      approvalMode,
      maxSteps: prefs.maxSteps,
      timeoutMs: prefs.timeoutMs,
      signal: controller.signal,
      isProtocolCorrection: opts?.isProtocolCorrection,
      autoRecoverProtocol: !__SADDLE_TEST__,
      initialProtocolFailures: opts?.initialProtocolFailures,
      bridgeConnected: bridgeReady,
      runCommand: bridgeReady
        ? (cmd) => execBridgeCommand(prefs.bridgeUrl, prefs.bridgeToken, cmd)
        : undefined,
      callbacks: {
        onStateChange: (state, step, max) => {
          setLoopState(state);
          setStepProgress({ step, max });
          if (state !== 'waiting') {
            setProgressText('');
          }
        },
        onProgress: (detail) => {
          setProgressText(detail);
        },
        onTodoUpdate: (items) => {
          setSessionTodos(items);
          const allDone = items.length > 0 && items.every((t) => t.status === 'completed');
          setTodosCollapsed(allDone);
        },
        onStepOutput: (report) => {
          const hasVisibleContent =
            Boolean(report.sayText) || (report.cards && report.cards.length > 0);
          if (hasVisibleContent || report.historyBatch) {
            if (!turnAssistantMsgId) {
              const msgId = createId('msg');
              turnAssistantMsgId = msgId;
              const msg: ChatMessage = {
                id: msgId,
                role: 'assistant',
                text: report.sayText || '',
                timestamp: new Date().toISOString(),
                actions: report.cards,
              };
              void appendMessageToSession(activeSession.id, msg, report.historyBatch);
            } else {
              const targetId = turnAssistantMsgId;
              void updateStore((cur) => ({
                ...cur,
                sessions: cur.sessions.map((s) => {
                  if (s.id !== activeSession.id) return s;
                  return {
                    ...s,
                    hostId: adapter.id,
                    conversationUrl: adapter.currentConversationUrl() ?? s.conversationUrl,
                    messages: s.messages.map((mItem) => {
                      if (mItem.id !== targetId) return mItem;
                      const nextText = [mItem.text, report.sayText || '']
                        .filter((part) => part.trim().length > 0)
                        .join('\n\n');
                      const nextActions = [
                        ...(mItem.actions ?? []),
                        ...(report.cards ?? []),
                      ];
                      return {
                        ...mItem,
                        text: nextText,
                        actions: nextActions.length > 0 ? nextActions : undefined,
                      };
                    }),
                    undoStack: report.historyBatch
                      ? [...s.undoStack, report.historyBatch]
                      : s.undoStack,
                    updatedAt: new Date().toISOString(),
                  };
                }),
              }));
            }
          }
          if (report.filesChanged) {
            void refreshTree(fs);
          }
          if (report.cards && report.cards.length > 0) {
            const diffCard = report.cards.find((c) => c.diff && c.diff.length > 0);
            if (diffCard) setSelectedDiffCard(diffCard);
          }
        },
        requestApproval: (previews) => {
          const approvalItems = previews.filter((p) => isApprovalRequiredAction(p.action));
          const allAlreadyAllowed =
            approvalItems.length > 0 &&
            approvalItems.every(
              (p) =>
                p.action.type === 'run' &&
                sessionAllowedCommandsRef.current.has(p.action.cmd),
            );
          if (allAlreadyAllowed) {
            return Promise.resolve(new Set(approvalItems.map((p) => p.index)));
          }
          return new Promise<Set<number> | null>((resolve) => {
            const initialSelected = new Set<number>(
              approvalItems.filter((p) => !p.error).map((p) => p.index),
            );
            const initialAllowCmds = new Set<string>(
              approvalItems
                .filter(
                  (p): p is ActionPreview & { action: Extract<ActionPreview['action'], { type: 'run' }> } =>
                    p.action.type === 'run' &&
                    sessionAllowedCommandsRef.current.has(p.action.cmd),
                )
                .map((p) => p.action.cmd),
            );
            setPendingApproval({
              previews,
              selected: initialSelected,
              allowCmds: initialAllowCmds,
              resolve: (decision) => {
                setPendingApproval(null);
                resolve(decision);
              },
            });
          });
        },
      },
    });

    abortRef.current = null;
    const finishedDurationSec =
      runStartRef.current !== null
        ? Math.max(1, Math.round((Date.now() - runStartRef.current) / 1000))
        : 1;
    runStartRef.current = null;
    setProgressText('');
    if (result.changedPaths.length > 0) {
      setChangedPaths((prev) => new Set([...prev, ...result.changedPaths]));
      if (rightTabRef.current === 'preview') {
        void refreshPreview();
      }
    }
    await refreshTree(fs);
    syncSessionConversationUrl();
    window.setTimeout(syncSessionConversationUrl, 900);

    if (result.status === 'done') {
      const latestUrl = adapter.currentConversationUrl();
      await updateStore((cur) => ({
        ...cur,
        sessions: cur.sessions.map((s) =>
          s.id === activeSession.id
            ? {
                ...s,
                hostId: adapter.id,
                conversationUrl: latestUrl ?? s.conversationUrl,
                messages: turnAssistantMsgId
                  ? s.messages.map((msg) =>
                      msg.id === turnAssistantMsgId
                        ? { ...msg, durationSec: finishedDurationSec }
                        : msg,
                    )
                  : s.messages,
              }
            : s,
        ),
      }));
      setLoopState('done');
    } else if (result.status === 'aborted') {
      setLoopState('idle');
    } else if (result.status === 'protocol_failure') {
      if (isFirstTurn && !opts?.isProtocolCorrection && !opts?.isFirstTurnNewChatRetry) {
        try {
          await adapter.newChat();
          await executeRun(text, {
            isFirstTurnNewChatRetry: true,
            initialProtocolFailures: 0,
          });
          return;
        } catch {
          // If starting a new chat fails, fall through to the normal protocol failure banner.
        }
      }
      setLoopState('error');
      const failures = (opts?.initialProtocolFailures ?? 0) + 1;
      setProtocolFailureState({ canRetry: Boolean(result.canRetryProtocol), failures });
    } else if (result.status === 'blocker' && result.blocker) {
      setLoopState('error');
      setBlockerBanner(result.blocker);
    } else {
      setLoopState('error');
      setErrorBanner(result.error ?? 'Unknown error');
    }
  };

  const commitPendingApproval = (decision: Set<number> | null): void => {
    if (!pendingApproval) return;
    if (decision) {
      for (const prev of pendingApproval.previews) {
        if (prev.action.type === 'run' && decision.has(prev.index)) {
          if (pendingApproval.allowCmds.has(prev.action.cmd)) {
            sessionAllowedCommandsRef.current.add(prev.action.cmd);
          } else {
            sessionAllowedCommandsRef.current.delete(prev.action.cmd);
          }
        }
      }
    }
    pendingApproval.resolve(decision);
  };

  const handleSend = (): void => {
    const trimmed = composerText.trim();
    if (!trimmed || !fs || !activeSession || isRunning) return;
    setComposerText('');
    void executeRun(trimmed);
  };

  const handleStop = (): void => {
    abortRef.current?.abort();
    pendingApproval?.resolve(null);
    void adapter.stop();
  };

  const handleUndoBatch = async (batchIndex: number): Promise<void> => {
    if (!fs || !activeSession || isRunning) return;
    const batch = activeSession.undoStack[batchIndex];
    if (!batch) return;
    await undoHistoryBatch(fs, batch);
    await updateStore((cur) => ({
      ...cur,
      sessions: cur.sessions.map((s) =>
        s.id === activeSession.id
          ? { ...s, undoStack: s.undoStack.filter((_, i) => i !== batchIndex) }
          : s,
      ),
    }));
    await refreshTree(fs);
    if (selectedFilePath) {
      try {
        setSelectedFileContent(await fs.readText(selectedFilePath));
      } catch {
        setSelectedFilePath(null);
        setSelectedFileContent('');
      }
    }
  };

  const handleUndo = async (): Promise<void> => {
    if (!activeSession || activeSession.undoStack.length === 0) return;
    await handleUndoBatch(activeSession.undoStack.length - 1);
  };

  const refreshPreview = async (): Promise<void> => {
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setPreviewErrors([]);
    setPreviewWarnings([]);
    if (!fs) return;
    try {
      if (await fs.exists('index.html')) {
        const bundled = await buildPreviewBundleHtml(fs, 'index.html');
        setPreviewWarnings(bundled.warnings);
        const blob = new Blob([bundled.html], { type: 'text/html' });
        setPreviewUrl(URL.createObjectURL(blob));
      }
    } catch {
      // Ignore missing index.html.
    }
  };

  const handleTestBridge = async (url = prefs.bridgeUrl, token = prefs.bridgeToken): Promise<void> => {
    setBridgeTesting(true);
    try {
      const health = await checkBridgeHealth(url, token);
      setBridgeStatus(health);
    } finally {
      setBridgeTesting(false);
    }
  };

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleInspectFile = async (filePath: string): Promise<void> => {
    if (!fs) return;
    try {
      const content = await fs.readText(filePath);
      setSelectedFilePath(filePath);
      setSelectedFileContent(content);
      setRightTab('viewer');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const updatePrefs = async (patch: Partial<SaddlePrefs>): Promise<void> => {
    const next: SaddlePrefs = { ...prefs, ...patch };
    setPrefs(next);
    if ('bridgeUrl' in patch || 'bridgeToken' in patch) {
      setBridgeStatus(null);
    }
    await savePrefs(next);
  };

  const updateHostToast = async (mode: HostToastMode): Promise<void> => {
    const next: SaddlePrefs = {
      ...prefs,
      hostToastMode: { ...prefs.hostToastMode, [host.hostKey]: mode },
    };
    setPrefs(next);
    await savePrefs(next);
  };

  const handleResetAllData = async (): Promise<void> => {
    if (!window.confirm(m.resetDataConfirm)) return;
    await resetAllProjectData();
    await clearAllProjectHandles();
    setStore(EMPTY_PROJECTS_STORE);
    storeRef.current = EMPTY_PROJECTS_STORE;
    setFs(null);
    setActiveHandle(null);
    setHandleState('none');
    setTreeEntries([]);
    setSelectedFilePath(null);
    setSelectedFileContent('');
  };

  const refreshDiagnostics = (): SelectorReport => {
    const report = adapter.selfCheck();
    setDiagReport(report);
    return report;
  };

  const handleCopyDiag = async (): Promise<void> => {
    const report = diagReport ?? refreshDiagnostics();
    const text = formatSelectorReportText(report, pingReport);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedDiag(true);
      setTimeout(() => setCopiedDiag(false), 2000);
    } catch {
      // Ignore restricted clipboard environments.
    }
  };

  const handleSendPing = async (): Promise<void> => {
    setPingRunning(true);
    try {
      const result = await runDiagnosticPing(adapter, Math.min(prefs.timeoutMs, 20_000));
      setPingReport(result);
      refreshDiagnostics();
    } finally {
      setPingRunning(false);
    }
  };

  const handleClose = (): void => {
    if (isRunning && !window.confirm(m.closeConfirmRunning)) {
      return;
    }
    abortRef.current?.abort();
    onClose();
  };

  const statusKind =
    loopState === 'error'
      ? 'error'
      : isRunning
        ? 'generating'
        : 'ready';
  const statusLabel = loopStateLabel(loopState, m);

  const viewerLines = selectedFileContent.split('\n');
  const filterLower = fileFilter.trim().toLowerCase();
  const filteredTreeEntries = filterLower
    ? treeEntries.filter(
        (entry) =>
          entry.kind === 'file' && entry.path.toLowerCase().includes(filterLower),
      )
    : treeEntries;

  const handleSendRuntimeErrors = (): void => {
    if (previewErrors.length === 0 || !fs || !activeSession || isRunning) return;
    const prefix =
      prefs.language === 'en'
        ? 'Browser preview reported these runtime errors. Please inspect the relevant files and fix them:'
        : 'Tarayıcı önizlemesinde şu çalışma zamanı hataları oluştu. Lütfen ilgili dosyaları inceleyip düzelt:';
    const prompt = `${prefix}\n\n${previewErrors.map((err) => `- ${err}`).join('\n')}`;
    setPreviewErrors([]);
    void executeRun(prompt);
  };

  const sessionFileDiffs = new Map<string, { added: number; removed: number }>();
  for (const msg of activeSession?.messages ?? []) {
    for (const card of msg.actions ?? []) {
      if (!card.ok) continue;
      if (
        card.path &&
        (card.verb === 'write' ||
          card.verb === 'edit' ||
          card.verb === 'delete' ||
          card.verb === 'move')
      ) {
        const prev = sessionFileDiffs.get(card.path) ?? { added: 0, removed: 0 };
        sessionFileDiffs.set(card.path, {
          added: prev.added + (card.diffStats?.added ?? 0),
          removed: prev.removed + (card.diffStats?.removed ?? 0),
        });
      }
    }
  }
  let totalSessionAdded = 0;
  let totalSessionRemoved = 0;
  for (const s of sessionFileDiffs.values()) {
    totalSessionAdded += s.added;
    totalSessionRemoved += s.removed;
  }

  return (
    <>
      <style>{styles}</style>
      <div
        class="saddle-root"
        data-theme={prefs.theme}
        data-panel-open={rightPanelOpen ? 'true' : 'false'}
        role="dialog"
        aria-label={m.appName}
      >
        {/* Left Sidebar */}
        <aside class="sidebar" aria-label={m.projects}>
          <div class="sidebar-header">
            <div class="brand">
              <img class="brand-emblem" src={saddleEmblemUrl} alt="" />
              <span>{m.appName}</span>
            </div>
          </div>

          <div class="sidebar-actions">
            <button
              type="button"
              class="btn sidebar-new-chat"
              disabled={!activeProject || isRunning}
              title={m.newSession}
              onClick={() => activeProject && void handleCreateSession(activeProject.id)}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M12 5v14M5 12h14" />
              </svg>
              <span>{m.newSession}</span>
            </button>
            <button
              type="button"
              class="btn btn-ghost sidebar-nav-item"
              disabled={!activeSession}
              onClick={() => setHistoryOpen(true)}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span>{m.historyLabel}</span>
            </button>
            <button
              type="button"
              class="btn btn-ghost sidebar-nav-item"
              disabled={isRunning}
              onClick={() => void handlePickNewProject()}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <path d="M12 11v4M10 13h4" />
              </svg>
              <span>{m.newProject}</span>
            </button>
          </div>

          <div class="sidebar-list">
            <div class="section-row">
              <span class="section-label">{m.projects}</span>
            </div>
            {store.projects.length === 0 ? (
              <p class="step-badge" style={{ padding: '6px 8px' }}>
                {m.noProjectsYet}
              </p>
            ) : (
              store.projects.map((proj) => {
                const projSessions = store.sessions.filter((s) => s.projectId === proj.id);
                const isProjActive = proj.id === activeProject?.id;
                return (
                  <div key={proj.id} class="project-item">
                    <button
                      type="button"
                      class="project-btn"
                      disabled={isRunning}
                      aria-current={isProjActive ? 'true' : 'false'}
                      onClick={() => void handleSelectProject(proj.id)}
                    >
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                      </svg>
                      <span class="session-title-text">{proj.name}</span>
                    </button>
                    <div class="session-list">
                      {projSessions.map((sess) => {
                        const isSessActive = sess.id === activeSession?.id;
                        return (
                          <button
                            key={sess.id}
                            type="button"
                            class="session-btn"
                            disabled={isRunning}
                            aria-current={isSessActive ? 'true' : 'false'}
                            onClick={() => void handleSelectSession(sess)}
                          >
                            <span class="session-title-text">{sess.title}</span>
                            {isSessActive && (
                              <span class="active-session-dot" aria-hidden="true" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div class="sidebar-footer">
            <button
              type="button"
              class="btn btn-ghost sidebar-nav-item"
              title={m.settings}
              onClick={() => setSettingsOpen(true)}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
              <span>{m.settings}</span>
            </button>
          </div>
        </aside>

        {/* Center Pane */}
        <main class="center-pane">
          <header class="topbar">
            <div class="topbar-left">
              <span class="project-title">{activeProject?.name ?? m.appName}</span>
              {activeSession && (
                <>
                  <span class="breadcrumb-sep" aria-hidden="true">
                    /
                  </span>
                  <span class="session-crumb">{activeSession.title}</span>
                </>
              )}
              {prefs.bridgeToken.trim() && (
                <button
                  type="button"
                  class={bridgeStatus?.ok ? 'pill pill-ok' : 'pill pill-err'}
                  style={{ cursor: 'pointer', border: 'none' }}
                  title={bridgeStatus?.cwd ?? bridgeStatus?.error ?? m.bridgeTitle}
                  onClick={() => setSettingsOpen(true)}
                >
                  {m.bridgeShortLabel}: {bridgeStatus?.ok ? m.bridgeConnected : m.bridgeDisconnected}
                </button>
              )}
            </div>

            <div class="topbar-right">
              <span class="host-badge">
                {isRunning ? (
                  <span class="saddle-spinner" aria-hidden="true" />
                ) : (
                  <span class="status-dot" data-status={statusKind} aria-hidden="true" />
                )}
                <span>
                  {m.connectedTo} {host.displayName} · {statusLabel}
                </span>
              </span>
              <button
                type="button"
                class="btn btn-ghost"
                disabled={!fs || !activeSession || activeSession.undoStack.length === 0 || isRunning}
                onClick={() => void handleUndo()}
              >
                {m.undo}
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-icon"
                aria-label={m.toggleRightPanel}
                title={m.toggleRightPanel}
                onClick={() => setRightPanelOpen((v) => !v)}
              >
                ◫
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-icon"
                aria-label={m.close}
                title={m.close}
                onClick={handleClose}
              >
                ✕
              </button>
            </div>
          </header>

          <div class="messages-scroll" ref={messagesScrollRef}>
            <div class="messages-inner">
              {activeProject && handleState === 'none' && (
                <div class="banner banner-warn">
                  <span>{m.bindNeededHint}</span>
                  <button
                    type="button"
                    class="btn btn-primary"
                    onClick={() => void handleBindExistingProject()}
                  >
                    {m.bindFolderOnHost}
                  </button>
                </div>
              )}

              {activeProject && handleState === 'prompt' && (
                <div class="banner banner-warn">
                  <span>{m.permissionNeededHint}</span>
                  <button
                    type="button"
                    class="btn btn-primary"
                    onClick={() => void handleRenewPermission()}
                  >
                    {m.renewPermission}
                  </button>
                </div>
              )}

              {!activeProject ? (
                <div class="empty-state">
                  <div class="empty-brand">
                    <img class="brand-emblem brand-emblem-lg" src={saddleEmblemUrl} alt="" />
                    <h2>{m.emptyTitle}</h2>
                  </div>
                  <ul class="empty-steps">
                    <li>{m.emptyStep1}</li>
                    <li>{m.emptyStep2}</li>
                    <li>{m.emptyStep3}</li>
                  </ul>
                  <div>
                    <button
                      type="button"
                      class="btn btn-primary"
                      onClick={() => void handlePickNewProject()}
                    >
                      {m.pickFolder}
                    </button>
                  </div>
                </div>
              ) : activeSession && activeSession.messages.length === 0 ? (
                <div class="session-welcome">
                  <img class="brand-emblem brand-emblem-lg" src={saddleEmblemUrl} alt="" />
                  <p class="step-badge" style={{ margin: 0 }}>
                    {m.sampleWelcome}
                  </p>
                </div>
              ) : (
                activeSession?.messages.map((msg) => (
                  <div key={msg.id} class="msg-card" data-role={msg.role}>
                    {msg.role === 'user' ? (
                      <div>{msg.text}</div>
                    ) : (
                      <>
                        {msg.text && <SafeMarkdown text={msg.text} />}
                        {msg.actions && msg.actions.length > 0 && (
                          <div class="action-cards">
                            {msg.actions.map((card, i) => (
                              <ActionCardView
                                key={i}
                                card={card}
                                onSelectDiff={(c) => {
                                  setSelectedDiffCard(c);
                                  setRightTab('diff');
                                }}
                              />
                            ))}
                          </div>
                        )}
                        {typeof msg.durationSec === 'number' && (
                          <div class="worked-line">Worked for {msg.durationSec}s</div>
                        )}
                      </>
                    )}
                  </div>
                ))
              )}

              {isRunning && (() => {
                const live = extractLiveStreamPreview(progressText);
                return (
                  <>
                    {live.sayText && (
                      <div class="msg-card" data-role="assistant" aria-live="polite">
                        <SafeMarkdown text={live.sayText} />
                      </div>
                    )}
                    {live.actions.length > 0 && (
                      <div class="live-action-list" aria-live="polite">
                        {live.actions.map((act, idx) => (
                          <div
                            key={`${act.verb}-${act.target ?? idx}-${idx}`}
                            class="live-action-chip"
                            data-active={act.active ? 'true' : 'false'}
                          >
                            {act.active ? (
                              <span class="saddle-spinner" aria-hidden="true" />
                            ) : (
                              <span class="status-chip-ok" aria-hidden="true">
                                ✓
                              </span>
                            )}
                            <span class="verb-badge">{act.verb}</span>
                            {act.target && <span class="action-path">{act.target}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                    <div class="live-working-card" aria-live="polite">
                      <div class="live-stream-head">
                        <span class="live-stream-left">
                          <span class="saddle-spinner" aria-hidden="true" />
                          <span>
                            Working{elapsedSec > 0 ? ` ${elapsedSec}s` : ''}
                          </span>
                        </span>
                        {live.charCount > 0 && (
                          <span class="live-char-count">
                            {live.charCount} {m.charCountUnit}
                          </span>
                        )}
                      </div>
                    </div>
                  </>
                );
              })()}

              {pendingApproval && (
                <div class="approval-box" role="region" aria-label={m.approvalTitle}>
                  <strong>{m.approvalTitle}</strong>
                  {pendingApproval.previews.map((prev) => {
                    if (!isApprovalRequiredAction(prev.action)) return null;
                    const checked = pendingApproval.selected.has(prev.index);
                    const stats = prev.diff.length > 0 ? diffStats(prev.diff) : null;
                    const runCmd = prev.action.type === 'run' ? prev.action.cmd : null;
                    return (
                      <div key={prev.index} class="action-card">
                        <div class="action-card-head" style={{ cursor: 'default' }}>
                          <label class="action-card-left" style={{ cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const next = new Set(pendingApproval.selected);
                                if ((e.target as HTMLInputElement).checked) {
                                  next.add(prev.index);
                                } else {
                                  next.delete(prev.index);
                                }
                                setPendingApproval({ ...pendingApproval, selected: next });
                              }}
                            />
                            <span class="verb-badge">{prev.action.type}</span>
                            <span class="action-path">{prev.path}</span>
                            {stats && (
                              <span class="diff-stats">
                                {stats.added > 0 && <span class="stat-add">+{stats.added}</span>}
                                {stats.removed > 0 && <span class="stat-del">-{stats.removed}</span>}
                              </span>
                            )}
                          </label>
                          {prev.error && <span class="pill pill-err">{prev.error}</span>}
                        </div>
                        {runCmd !== null && (
                          <label class="allow-session-toggle">
                            <input
                              type="checkbox"
                              checked={pendingApproval.allowCmds.has(runCmd)}
                              onChange={(e) => {
                                const nextAllow = new Set(pendingApproval.allowCmds);
                                if ((e.target as HTMLInputElement).checked) {
                                  nextAllow.add(runCmd);
                                } else {
                                  nextAllow.delete(runCmd);
                                }
                                setPendingApproval({ ...pendingApproval, allowCmds: nextAllow });
                              }}
                            />
                            <span>{m.allowCmdSession}</span>
                          </label>
                        )}
                        {prev.diff.length > 0 && <DiffBlock diff={prev.diff} />}
                      </div>
                    );
                  })}
                  <div class="approval-actions">
                    <button
                      type="button"
                      class="btn btn-primary"
                      onClick={() => {
                        const all = new Set(
                          pendingApproval.previews
                            .filter((p) => isApprovalRequiredAction(p.action))
                            .map((p) => p.index),
                        );
                        commitPendingApproval(all);
                      }}
                    >
                      {m.applyAll}
                    </button>
                    <button
                      type="button"
                      class="btn"
                      onClick={() => commitPendingApproval(pendingApproval.selected)}
                    >
                      {m.applySelected}
                    </button>
                    <button
                      type="button"
                      class="btn btn-danger"
                      onClick={() => commitPendingApproval(null)}
                    >
                      {m.reject}
                    </button>
                  </div>
                </div>
              )}

              {protocolFailureState && (
                <div class="banner banner-err" role="alert">
                  <div class="banner-text">
                    <strong>{m.protocolErrorTitle}</strong>
                    {!protocolFailureState.canRetry && (
                      <div class="step-badge">{m.protocolExhaustedHint}</div>
                    )}
                  </div>
                  <div class="banner-actions">
                    {protocolFailureState.canRetry && (
                      <button
                        type="button"
                        class="btn"
                        onClick={() =>
                          void executeRun('', {
                            isProtocolCorrection: true,
                            initialProtocolFailures: protocolFailureState.failures,
                          })
                        }
                      >
                        {m.protocolRetryBtn}
                      </button>
                    )}
                    <button
                      type="button"
                      class="btn btn-icon"
                      aria-label="Close"
                      onClick={() => {
                        setProtocolFailureState(null);
                        setLoopState('idle');
                      }}
                    >
                      ✕
                    </button>
                  </div>
                </div>
              )}

              {blockerBanner && (
                <div class="banner banner-err" role="alert">
                  <span class="banner-text">{blockerText(blockerBanner, m)}</span>
                  <button
                    type="button"
                    class="btn"
                    onClick={() => {
                      setBlockerBanner(null);
                      setLoopState('idle');
                    }}
                  >
                    {m.retryBtn}
                  </button>
                </div>
              )}

              {errorBanner && (
                <div class="banner banner-err" role="alert">
                  <span class="banner-text">{errorBanner}</span>
                  <button
                    type="button"
                    class="btn btn-icon"
                    aria-label="Close"
                    onClick={() => {
                      setErrorBanner(null);
                      setLoopState('idle');
                    }}
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>
          </div>

          <div class="composer-wrap">
            {sessionTodos.length > 0 && (
              <div class="todo-panel" data-testid="todo-panel">
                <div class="todo-panel-head">
                  <button
                    type="button"
                    class="todo-panel-toggle"
                    onClick={() => setTodosCollapsed((prev) => !prev)}
                  >
                    <span class="todo-chevron" data-collapsed={todosCollapsed ? 'true' : 'false'}>
                      ›
                    </span>
                    <span>
                      Plan · {sessionTodos.filter((t) => t.status === 'completed').length}/
                      {sessionTodos.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    class="todo-panel-dismiss"
                    aria-label="Dismiss plan"
                    onClick={() => setSessionTodos([])}
                  >
                    ✕
                  </button>
                </div>
                {!todosCollapsed && (
                  <div class="todo-panel-list">
                    {sessionTodos.map((item, idx) => (
                      <div key={idx} class={`todo-item status-${item.status}`}>
                        <span class="todo-icon">
                          {item.status === 'completed' ? (
                            '✓'
                          ) : item.status === 'in_progress' ? (
                            <span class="saddle-spinner" aria-hidden="true" />
                          ) : (
                            '○'
                          )}
                        </span>
                        <span class="todo-text">{item.content}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {sessionFileDiffs.size > 0 && !pendingApproval && (
              <div class="files-summary-bar">
                <span class="files-summary-left">
                  <span>
                    {sessionFileDiffs.size} {m.filesChangedLabel}
                  </span>
                  <span class="diff-stats">
                    {totalSessionAdded > 0 && (
                      <span class="stat-add">+{totalSessionAdded}</span>
                    )}
                    {totalSessionRemoved > 0 && (
                      <span class="stat-del">-{totalSessionRemoved}</span>
                    )}
                  </span>
                </span>
                <button
                  type="button"
                  class="btn"
                  onClick={() => {
                    setRightPanelOpen(true);
                    setRightTab(selectedDiffCard ? 'diff' : 'files');
                  }}
                >
                  {m.reviewLabel}
                </button>
              </div>
            )}

            <div class="composer-box">
              <textarea
                class="composer-textarea"
                aria-label={m.composerPlaceholder}
                placeholder={m.composerPlaceholder}
                disabled={!fs || !activeSession || isRunning}
                value={composerText}
                onInput={(e) => setComposerText((e.target as HTMLTextAreaElement).value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
              />
              <div class="composer-bar">
                <div class="composer-bar-left">
                  <div class="segmented" role="group" aria-label={m.defaultApprovalLabel}>
                    <button
                      type="button"
                      aria-pressed={approvalMode === 'ask'}
                      onClick={() => setApprovalMode('ask')}
                    >
                      {m.modeAsk}
                    </button>
                    <button
                      type="button"
                      aria-pressed={approvalMode === 'auto'}
                      onClick={() => setApprovalMode('auto')}
                    >
                      {m.modeAuto}
                    </button>
                  </div>
                  <span class="step-badge">
                    {formatMessage(m.stepCounter, {
                      step: stepProgress.step,
                      max: prefs.maxSteps,
                    })}
                  </span>
                </div>
                {isRunning ? (
                  <button
                    type="button"
                    class="btn-circle btn-stop-circle"
                    aria-label={m.stop}
                    title={m.stop}
                    onClick={handleStop}
                  >
                    <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                      <rect x="2" y="2" width="8" height="8" rx="1.5" />
                    </svg>
                  </button>
                ) : (
                  <button
                    type="button"
                    class="btn-circle btn-send-circle"
                    aria-label={m.send}
                    title={m.send}
                    disabled={!fs || !activeSession || !composerText.trim()}
                    onClick={handleSend}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12h14" />
                      <path d="m12 5 7 7-7 7" />
                    </svg>
                  </button>
                )}
              </div>
            </div>
          </div>
        </main>

        {/* Right Panel */}
        {rightPanelOpen && (
          <aside class="right-pane" aria-label={m.filesTab}>
            <div class="tabs" role="tablist">
              <button
                type="button"
                role="tab"
                class="tab-btn"
                aria-selected={rightTab === 'files'}
                onClick={() => setRightTab('files')}
              >
                {m.filesTab}
              </button>
              <button
                type="button"
                role="tab"
                class="tab-btn"
                aria-selected={rightTab === 'viewer'}
                onClick={() => setRightTab('viewer')}
              >
                {m.viewerTab}
              </button>
              <button
                type="button"
                role="tab"
                class="tab-btn"
                aria-selected={rightTab === 'diff'}
                onClick={() => setRightTab('diff')}
              >
                {m.diffTab}
              </button>
              <button
                type="button"
                role="tab"
                class="tab-btn"
                aria-selected={rightTab === 'preview'}
                onClick={() => {
                  setRightTab('preview');
                  void refreshPreview();
                }}
              >
                {m.previewTab}
              </button>
            </div>

            <div class="right-body">
              {rightTab === 'files' && (
                <div>
                  <div class="files-toolbar">
                    <input
                      type="search"
                      class="files-filter-input"
                      aria-label={m.filesFilterPlaceholder}
                      placeholder={m.filesFilterPlaceholder}
                      value={fileFilter}
                      onInput={(e) => setFileFilter((e.target as HTMLInputElement).value)}
                    />
                    <button
                      type="button"
                      class="btn"
                      title={m.refreshFiles}
                      disabled={!fs}
                      onClick={() => void refreshTree(fs)}
                    >
                      {m.refreshFiles}
                    </button>
                  </div>
                  {filteredTreeEntries.length === 0 ? (
                    <p class="step-badge">{m.emptyProjectTree}</p>
                  ) : (
                    filteredTreeEntries.map((entry) =>
                      entry.kind === 'directory' ? (
                        <div key={entry.path} class="tree-row tree-row-dir">
                          <span class="tree-name" title={`${entry.path}/`}>
                            {entry.path}/
                          </span>
                        </div>
                      ) : (
                        <button
                          key={entry.path}
                          type="button"
                          class="tree-row"
                          title={entry.path}
                          aria-current={selectedFilePath === entry.path ? 'true' : 'false'}
                          onClick={() => void handleInspectFile(entry.path)}
                        >
                          <span class="tree-name">
                            {entry.path}{' '}
                            {changedPaths.has(entry.path) && (
                              <span class="changed-dot">[{m.changedBadge}]</span>
                            )}
                          </span>
                          <span class="step-badge tree-size">{formatBytes(entry.size)}</span>
                        </button>
                      ),
                    )
                  )}
                </div>
              )}

              {rightTab === 'viewer' &&
                (selectedFilePath ? (
                  <div class="inspector-card">
                    <div class="inspector-card-head">{selectedFilePath}</div>
                    <div class="code-view">
                      {viewerLines.map((line, idx) => (
                        <div key={idx} class="code-line">
                          <span class="line-num">{idx + 1}</span>
                          <span>{line || ' '}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p class="step-badge">{m.noFilesSelected}</p>
                ))}

              {rightTab === 'diff' &&
                (selectedDiffCard?.diff ? (
                  <div class="inspector-card">
                    {selectedDiffCard.path && (
                      <div class="inspector-card-head">{selectedDiffCard.path}</div>
                    )}
                    <DiffBlock diff={selectedDiffCard.diff} />
                  </div>
                ) : (
                  <p class="step-badge">{m.noDiffSelected}</p>
                ))}

              {rightTab === 'preview' &&
                (previewUrl ? (
                  <div class="preview-pane">
                    <div class="preview-toolbar">
                      <span class="step-badge">
                        {previewWarnings.length > 0 ? previewWarnings[0] : 'index.html'}
                      </span>
                      <button
                        type="button"
                        class="btn"
                        disabled={!fs}
                        onClick={() => void refreshPreview()}
                      >
                        {m.refreshFiles}
                      </button>
                    </div>
                    {previewErrors.length > 0 && (
                      <div class="preview-errors-box" role="alert">
                        <div class="preview-errors-head">
                          <strong>
                            {m.previewErrorsTitle} ({previewErrors.length})
                          </strong>
                          <div class="preview-errors-actions">
                            <button
                              type="button"
                              class="btn btn-primary"
                              disabled={!fs || !activeSession || isRunning}
                              onClick={handleSendRuntimeErrors}
                            >
                              {m.sendErrorsToAgent}
                            </button>
                            <button
                              type="button"
                              class="btn"
                              onClick={() => setPreviewErrors([])}
                            >
                              {m.clearErrors}
                            </button>
                          </div>
                        </div>
                        <ul class="preview-errors-list">
                          {previewErrors.map((err, i) => (
                            <li key={i}>{err}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <iframe
                      class="preview-frame"
                      sandbox="allow-scripts"
                      src={previewUrl}
                      title={m.previewTab}
                    />
                  </div>
                ) : (
                  <p class="step-badge">{m.noIndexHtml}</p>
                ))}
            </div>
          </aside>
        )}

        {/* History Modal */}
        {historyOpen && activeSession && (
          <div class="modal-backdrop" role="presentation" onClick={() => setHistoryOpen(false)}>
            <div
              class="modal"
              role="dialog"
              aria-label={m.historyLabel}
              onClick={(e) => e.stopPropagation()}
            >
              <div class="modal-header">
                <span>{m.historyLabel}</span>
                <button
                  type="button"
                  class="btn btn-icon"
                  aria-label={m.close}
                  onClick={() => setHistoryOpen(false)}
                >
                  ✕
                </button>
              </div>
              <div class="modal-body">
                {activeSession.undoStack.length === 0 ? (
                  <p class="step-badge">{m.noHistoryYet}</p>
                ) : (
                  <div class="history-list">
                    {activeSession.undoStack
                      .map((batch, idx) => ({ batch, idx }))
                      .reverse()
                      .map(({ batch, idx }) => (
                        <div key={batch.id} class="history-item">
                          <div>
                            <div>
                              <strong>#{batch.turn}</strong>{' '}
                              <span class="step-badge">{batch.timestamp}</span>
                            </div>
                            <div class="step-badge">
                              {batch.entries.map((e) => `${e.kind}: ${e.path}`).join(', ')}
                            </div>
                          </div>
                          <button
                            type="button"
                            class="btn"
                            disabled={isRunning}
                            onClick={() => {
                              void handleUndoBatch(idx);
                              setHistoryOpen(false);
                            }}
                          >
                            {m.historyRestore}
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Settings Modal */}
        {settingsOpen && (
          <div class="modal-backdrop" role="presentation" onClick={() => setSettingsOpen(false)}>
            <div
              class="modal"
              role="dialog"
              aria-label={m.settingsTitle}
              onClick={(e) => e.stopPropagation()}
            >
              <div class="modal-header">
                <span>{m.settingsTitle}</span>
                <button
                  type="button"
                  class="btn btn-icon"
                  aria-label={m.close}
                  onClick={() => setSettingsOpen(false)}
                >
                  ✕
                </button>
              </div>
              <div class="tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  class="tab-btn"
                  aria-selected={settingsTab === 'general'}
                  onClick={() => setSettingsTab('general')}
                >
                  {m.settingsGeneral}
                </button>
                <button
                  type="button"
                  role="tab"
                  class="tab-btn"
                  aria-selected={settingsTab === 'diagnostics'}
                  onClick={() => {
                    setSettingsTab('diagnostics');
                    refreshDiagnostics();
                  }}
                >
                  {m.settingsDiagnostics}
                </button>
              </div>
              <div class="modal-body">
                {settingsTab === 'general' ? (
                  <>
                    <div class="field-row">
                      <label for="saddle-lang">{m.languageLabel}</label>
                      <select
                        id="saddle-lang"
                        value={prefs.language}
                        onChange={(e) =>
                          void updatePrefs({
                            language: (e.target as HTMLSelectElement).value as Language,
                          })
                        }
                      >
                        <option value="tr">Türkçe</option>
                        <option value="en">English</option>
                      </select>
                    </div>
                    <div class="field-row">
                      <label for="saddle-theme">{m.themeLabel}</label>
                      <select
                        id="saddle-theme"
                        value={prefs.theme}
                        onChange={(e) =>
                          void updatePrefs({
                            theme: (e.target as HTMLSelectElement).value as ThemeMode,
                          })
                        }
                      >
                        <option value="dark">{m.themeDark}</option>
                        <option value="light">{m.themeLight}</option>
                        <option value="system">{m.themeSystem}</option>
                      </select>
                    </div>
                    <div class="field-row">
                      <label for="saddle-approval">{m.defaultApprovalLabel}</label>
                      <select
                        id="saddle-approval"
                        value={prefs.defaultApprovalMode}
                        onChange={(e) => {
                          const mode = (e.target as HTMLSelectElement).value as ApprovalMode;
                          setApprovalMode(mode);
                          void updatePrefs({ defaultApprovalMode: mode });
                        }}
                      >
                        <option value="ask">{m.modeAsk}</option>
                        <option value="auto">{m.modeAuto}</option>
                      </select>
                    </div>
                    <div class="field-row">
                      <label for="saddle-toast-pref">{m.toastPrefLabel}</label>
                      <select
                        id="saddle-toast-pref"
                        value={getHostToastMode(prefs, host.hostKey)}
                        onChange={(e) =>
                          void updateHostToast(
                            (e.target as HTMLSelectElement).value as HostToastMode,
                          )
                        }
                      >
                        <option value="ask">{m.toastPrefAsk}</option>
                        <option value="always">{m.toastPrefAlways}</option>
                        <option value="never">{m.toastPrefNever}</option>
                      </select>
                    </div>
                    <div class="field-row">
                      <label for="saddle-max-steps">{m.maxStepsLabel}</label>
                      <input
                        id="saddle-max-steps"
                        type="number"
                        min={1}
                        max={50}
                        value={prefs.maxSteps}
                        onChange={(e) =>
                          void updatePrefs({
                            maxSteps: Number((e.target as HTMLInputElement).value) || 12,
                          })
                        }
                      />
                    </div>
                    <div class="field-row">
                      <label for="saddle-timeout">{m.timeoutSecondsLabel}</label>
                      <input
                        id="saddle-timeout"
                        type="number"
                        min={10}
                        max={3600}
                        value={Math.round(prefs.timeoutMs / 1000)}
                        onChange={(e) =>
                          void updatePrefs({
                            timeoutMs:
                              (Number((e.target as HTMLInputElement).value) || 600) * 1000,
                          })
                        }
                      />
                    </div>
                    <div class="section-label">{m.bridgeTitle}</div>
                    <p class="step-badge" style={{ margin: 0 }}>
                      {m.bridgeHintText}
                    </p>
                    <div class="field-row">
                      <label for="saddle-bridge-url">{m.bridgeUrlLabel}</label>
                      <input
                        id="saddle-bridge-url"
                        type="text"
                        placeholder="http://127.0.0.1:4319"
                        value={prefs.bridgeUrl}
                        onInput={(e) =>
                          void updatePrefs({
                            bridgeUrl: (e.target as HTMLInputElement).value,
                          })
                        }
                      />
                    </div>
                    <div class="field-row">
                      <label for="saddle-bridge-token">{m.bridgeTokenLabel}</label>
                      <input
                        id="saddle-bridge-token"
                        type="password"
                        value={prefs.bridgeToken}
                        onInput={(e) =>
                          void updatePrefs({
                            bridgeToken: (e.target as HTMLInputElement).value,
                          })
                        }
                      />
                    </div>
                    <div class="field-row">
                      <span class={bridgeStatus?.ok ? 'pill pill-ok' : 'pill pill-err'}>
                        {bridgeStatus?.ok
                          ? `${m.bridgeConnected}${bridgeStatus.cwd ? ` (${bridgeStatus.cwd})` : ''}`
                          : `${m.bridgeDisconnected}${bridgeStatus?.error ? `: ${bridgeStatus.error}` : ''}`}
                      </span>
                      <button
                        type="button"
                        class="btn"
                        disabled={bridgeTesting}
                        onClick={() => void handleTestBridge()}
                      >
                        {m.bridgeTestBtn}
                      </button>
                    </div>
                    <div class="field-row">
                      <span>{m.resetData}</span>
                      <button
                        type="button"
                        class="btn btn-danger"
                        onClick={() => void handleResetAllData()}
                      >
                        {m.resetData}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div class="diag-actions">
                      <button
                        type="button"
                        class="btn btn-primary"
                        disabled={pingRunning}
                        onClick={() => void handleSendPing()}
                      >
                        {m.sendTestPing}
                      </button>
                      <button
                        type="button"
                        class="btn"
                        onClick={() => void handleCopyDiag()}
                      >
                        {copiedDiag ? m.copiedReport : m.copyReport}
                      </button>
                    </div>
                    {diagReport && (
                      <table class="diag-table">
                        <thead>
                          <tr>
                            <th>{m.diagSelector}</th>
                            <th>{m.diagStatus}</th>
                            <th>{m.diagCount}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {diagReport.entries.map((entry) => (
                            <tr key={entry.key}>
                              <td>
                                <code>{entry.key}</code>
                              </td>
                              <td>
                                <span class={entry.found ? 'pill pill-ok' : 'pill pill-err'}>
                                  {entry.found ? m.diagFound : m.diagMissing}
                                </span>
                              </td>
                              <td>{entry.count}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    {pingReport && (
                      <pre class="ping-report">
                        {formatSelectorReportText(diagReport ?? adapter.selfCheck(), pingReport)}
                      </pre>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
