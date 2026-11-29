import { useEffect, useRef, useState } from 'preact/hooks';
import { formatSelectorReportText, runDiagnosticPing } from '../adapters/base';
import type { HostDescriptor } from '../adapters/host-detect';
import type {
  BlockerType,
  DiagnosticPingReport,
  HostAdapter,
  SelectorReport,
} from '../adapters/types';
import type { ActionPreview } from '../core/actions';
import { undoHistoryBatch } from '../core/actions';
import { runAgentLoop, type AgentLoopState } from '../core/agent-loop';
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

export function App({ host, adapter, initialPrefs, onClose }: AppProps) {
  const [prefs, setPrefs] = useState<SaddlePrefs>(initialPrefs);
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(initialPrefs.defaultApprovalMode);
  const [store, setStore] = useState<ProjectsStoreData>(EMPTY_PROJECTS_STORE);
  const [fs, setFs] = useState<ProjectFS | null>(null);
  const [handleState, setHandleState] = useState<'none' | 'prompt' | 'granted'>('none');
  const [activeHandle, setActiveHandle] = useState<FileSystemDirectoryHandle | null>(null);

  const [treeEntries, setTreeEntries] = useState<FsEntry[]>([]);
  const [changedPaths, setChangedPaths] = useState<Set<string>>(new Set());
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedFileContent, setSelectedFileContent] = useState<string>('');
  const [selectedDiffCard, setSelectedDiffCard] = useState<SessionActionCard | null>(null);

  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(
    typeof window !== 'undefined' ? window.innerWidth > 960 : true,
  );
  const [rightTab, setRightTab] = useState<'files' | 'viewer' | 'diff' | 'preview'>('files');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [settingsTab, setSettingsTab] = useState<'general' | 'diagnostics'>('general');

  const [diagReport, setDiagReport] = useState<SelectorReport | null>(null);
  const [pingReport, setPingReport] = useState<DiagnosticPingReport | null>(null);
  const [pingRunning, setPingRunning] = useState<boolean>(false);
  const [copiedDiag, setCopiedDiag] = useState<boolean>(false);

  const [composerText, setComposerText] = useState<string>('');
  const [loopState, setLoopState] = useState<AgentLoopState>('idle');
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

  const abortRef = useRef<AbortController | null>(null);
  const storeRef = useRef<ProjectsStoreData>(store);
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());

  const m = getMessages(prefs.language);
  const isRunning =
    loopState !== 'idle' && loopState !== 'done' && loopState !== 'error';

  const activeProject =
    store.projects.find((p) => p.id === store.activeProjectId) ?? null;
  const activeSession =
    store.sessions.find((s) => s.id === store.activeSessionId) ?? null;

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
    })();

    const onResize = (): void => {
      setRightPanelOpen(window.innerWidth > 960);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handlePickNewProject = async (): Promise<void> => {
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
      setActiveHandle(handle);
      const nextFs = new DirectoryHandleProjectFS(handle);
      setFs(nextFs);
      setHandleState('granted');
      setChangedPaths(new Set());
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
    const projectSessions = storeRef.current.sessions.filter((s) => s.projectId === projectId);
    const nextSessionId = projectSessions[0]?.id ?? null;
    await persistStore({
      ...storeRef.current,
      activeProjectId: projectId,
      activeSessionId: nextSessionId,
    });
    await activateHandleForProject(projectId);
  };

  const handleCreateSession = async (projectId: string): Promise<void> => {
    const now = new Date().toISOString();
    const sessionId = createId('sess');
    await updateStore((prev) => {
      const count = prev.sessions.filter((s) => s.projectId === projectId).length + 1;
      const session: ProjectSession = {
        id: sessionId,
        projectId,
        title: `${m.newSession} #${count}`,
        hostId: host.id,
        conversationUrl: adapter.currentConversationUrl(),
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
    void adapter.newChat();
  };

  const handleSelectSession = async (session: ProjectSession): Promise<void> => {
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
    opts?: { isProtocolCorrection?: boolean; initialProtocolFailures?: number },
  ): Promise<void> => {
    if (!fs || !activeSession || isRunning) return;

    setBlockerBanner(null);
    setErrorBanner(null);
    setProtocolFailureState(null);

    const isFirstTurn =
      activeSession.messages.filter((msg) => msg.role === 'user').length === 0;

    if (!opts?.isProtocolCorrection) {
      await appendMessageToSession(activeSession.id, {
        id: createId('msg'),
        role: 'user',
        text,
        timestamp: new Date().toISOString(),
      });
    }

    const controller = new AbortController();
    abortRef.current = controller;

    const result = await runAgentLoop({
      adapter,
      fs,
      userRequest: text,
      isFirstTurn,
      approvalMode,
      maxSteps: prefs.maxSteps,
      timeoutMs: prefs.timeoutMs,
      signal: controller.signal,
      isProtocolCorrection: opts?.isProtocolCorrection,
      initialProtocolFailures: opts?.initialProtocolFailures,
      callbacks: {
        onStateChange: (state, step, max) => {
          setLoopState(state);
          setStepProgress({ step, max });
        },
        onStepOutput: (report) => {
          const msg: ChatMessage = {
            id: createId('msg'),
            role: 'assistant',
            text: report.sayText || '',
            timestamp: new Date().toISOString(),
            actions: report.cards,
          };
          void appendMessageToSession(activeSession.id, msg, report.historyBatch);
          if (report.filesChanged) {
            void refreshTree(fs);
          }
          if (report.cards && report.cards.length > 0) {
            const diffCard = report.cards.find((c) => c.diff && c.diff.length > 0);
            if (diffCard) setSelectedDiffCard(diffCard);
          }
        },
        requestApproval: (previews) =>
          new Promise<Set<number> | null>((resolve) => {
            const initialSelected = new Set<number>(
              previews
                .filter(
                  (p) =>
                    !p.error &&
                    (p.action.type === 'write' ||
                      p.action.type === 'edit' ||
                      p.action.type === 'delete'),
                )
                .map((p) => p.index),
            );
            setPendingApproval({
              previews,
              selected: initialSelected,
              resolve: (decision) => {
                setPendingApproval(null);
                resolve(decision);
              },
            });
          }),
      },
    });

    abortRef.current = null;
    if (result.changedPaths.length > 0) {
      setChangedPaths((prev) => new Set([...prev, ...result.changedPaths]));
    }
    await refreshTree(fs);

    if (result.status === 'done') {
      setLoopState('done');
    } else if (result.status === 'aborted') {
      setLoopState('idle');
    } else if (result.status === 'protocol_failure') {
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
    if (!fs) return;
    try {
      if (await fs.exists('index.html')) {
        const html = await fs.readText('index.html');
        const blob = new Blob([html], { type: 'text/html' });
        setPreviewUrl(URL.createObjectURL(blob));
      }
    } catch {
      // Ignore missing index.html.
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
  const statusLabel =
    statusKind === 'error'
      ? m.statusError
      : statusKind === 'generating'
        ? m.statusGenerating
        : m.statusReady;

  const viewerLines = selectedFileContent.split('\n');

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
              <span class="brand-mark" aria-hidden="true">
                S
              </span>
              <span>{m.appName}</span>
            </div>
            <button
              type="button"
              class="btn btn-icon"
              aria-label={m.settings}
              title={m.settings}
              onClick={() => setSettingsOpen(true)}
            >
              ⚙
            </button>
          </div>

          <div class="sidebar-actions">
            <button
              type="button"
              class="btn btn-primary"
              style={{ flex: 1 }}
              onClick={() => void handlePickNewProject()}
            >
              + {m.newProject}
            </button>
            <button
              type="button"
              class="btn"
              disabled={!activeProject}
              title={m.newSession}
              onClick={() => activeProject && void handleCreateSession(activeProject.id)}
            >
              + {m.newSession}
            </button>
          </div>

          <div class="sidebar-list">
            <div class="section-label">{m.projects}</div>
            {store.projects.length === 0 ? (
              <p class="step-badge" style={{ padding: '6px' }}>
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
                      aria-current={isProjActive ? 'true' : 'false'}
                      onClick={() => void handleSelectProject(proj.id)}
                    >
                      <span>{proj.name}</span>
                    </button>
                    <div class="session-list">
                      {projSessions.map((sess) => (
                        <button
                          key={sess.id}
                          type="button"
                          class="session-btn"
                          aria-current={sess.id === activeSession?.id ? 'true' : 'false'}
                          onClick={() => void handleSelectSession(sess)}
                        >
                          {sess.title}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div class="sidebar-footer">
            <span class="step-badge">v0.1.0</span>
            <button type="button" class="btn" onClick={() => setSettingsOpen(true)}>
              {m.settings}
            </button>
          </div>
        </aside>

        {/* Center Pane */}
        <main class="center-pane">
          <header class="topbar">
            <div class="topbar-left">
              <span class="project-title">{activeProject?.name ?? m.appName}</span>
              <span class="host-badge">
                <span class="status-dot" data-status={statusKind} aria-hidden="true" />
                <span>
                  {m.connectedTo} {host.displayName} · {statusLabel}
                </span>
              </span>
            </div>

            <div class="topbar-right">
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
              <button
                type="button"
                class="btn"
                disabled={!fs || !activeSession || activeSession.undoStack.length === 0 || isRunning}
                onClick={() => void handleUndo()}
              >
                {m.undo}
              </button>
              <button
                type="button"
                class="btn"
                disabled={!activeSession}
                onClick={() => setHistoryOpen(true)}
              >
                {m.historyLabel}
              </button>
              <button
                type="button"
                class="btn btn-icon"
                aria-label={m.toggleRightPanel}
                title={m.toggleRightPanel}
                onClick={() => setRightPanelOpen((v) => !v)}
              >
                ◫
              </button>
              <button
                type="button"
                class="btn btn-icon"
                aria-label={m.close}
                title={m.close}
                onClick={handleClose}
              >
                ✕
              </button>
            </div>
          </header>

          <div class="messages-scroll">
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
                <h2>{m.emptyTitle}</h2>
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
              <p class="step-badge" style={{ margin: 'auto' }}>
                {m.sampleWelcome}
              </p>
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
                    </>
                  )}
                </div>
              ))
            )}

            {pendingApproval && (
              <div class="approval-box" role="region" aria-label={m.approvalTitle}>
                <strong>{m.approvalTitle}</strong>
                {pendingApproval.previews.map((prev) => {
                  const isMutating =
                    prev.action.type === 'write' ||
                    prev.action.type === 'edit' ||
                    prev.action.type === 'delete';
                  if (!isMutating) return null;
                  const checked = pendingApproval.selected.has(prev.index);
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
                        </label>
                        {prev.error && <span class="pill pill-err">{prev.error}</span>}
                      </div>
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
                          .filter(
                            (p) =>
                              p.action.type === 'write' ||
                              p.action.type === 'edit' ||
                              p.action.type === 'delete',
                          )
                          .map((p) => p.index),
                      );
                      pendingApproval.resolve(all);
                    }}
                  >
                    {m.applyAll}
                  </button>
                  <button
                    type="button"
                    class="btn"
                    onClick={() => pendingApproval.resolve(pendingApproval.selected)}
                  >
                    {m.applySelected}
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger"
                    onClick={() => pendingApproval.resolve(null)}
                  >
                    {m.reject}
                  </button>
                </div>
              </div>
            )}

            {protocolFailureState && (
              <div class="banner banner-err" role="alert">
                <div>
                  <strong>{m.protocolErrorTitle}</strong>
                  {!protocolFailureState.canRetry && (
                    <div class="step-badge">{m.protocolExhaustedHint}</div>
                  )}
                </div>
                {protocolFailureState.canRetry && (
                  <button
                    type="button"
                    class="btn btn-primary"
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
              </div>
            )}

            {blockerBanner && (
              <div class="banner banner-err" role="alert">
                <span>{blockerText(blockerBanner, m)}</span>
                <button
                  type="button"
                  class="btn"
                  onClick={() => setBlockerBanner(null)}
                >
                  {m.retryBtn}
                </button>
              </div>
            )}

            {errorBanner && (
              <div class="banner banner-err" role="alert">
                <span>{errorBanner}</span>
                <button type="button" class="btn" onClick={() => setErrorBanner(null)}>
                  ✕
                </button>
              </div>
            )}
          </div>

          <div class="composer-wrap">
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
              <span class="step-badge">
                {formatMessage(m.stepCounter, {
                  step: stepProgress.step,
                  max: prefs.maxSteps,
                })}
              </span>
              {isRunning ? (
                <button type="button" class="btn btn-danger" onClick={handleStop}>
                  {m.stop}
                </button>
              ) : (
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={!fs || !activeSession || !composerText.trim()}
                  onClick={handleSend}
                >
                  {m.send}
                </button>
              )}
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
                  {treeEntries.length === 0 ? (
                    <p class="step-badge">{m.emptyProjectTree}</p>
                  ) : (
                    treeEntries.map((entry) =>
                      entry.kind === 'directory' ? (
                        <div key={entry.path} class="tree-row" style={{ cursor: 'default' }}>
                          <span>{entry.path}/</span>
                        </div>
                      ) : (
                        <button
                          key={entry.path}
                          type="button"
                          class="tree-row"
                          aria-current={selectedFilePath === entry.path ? 'true' : 'false'}
                          onClick={() => void handleInspectFile(entry.path)}
                        >
                          <span>
                            {entry.path}{' '}
                            {changedPaths.has(entry.path) && (
                              <span class="changed-dot">[{m.changedBadge}]</span>
                            )}
                          </span>
                          <span class="step-badge">{formatBytes(entry.size)}</span>
                        </button>
                      ),
                    )
                  )}
                </div>
              )}

              {rightTab === 'viewer' &&
                (selectedFilePath ? (
                  <div class="code-view">
                    {viewerLines.map((line, idx) => (
                      <div key={idx} class="code-line">
                        <span class="line-num">{idx + 1}</span>
                        <span>{line || ' '}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p class="step-badge">{m.noFilesSelected}</p>
                ))}

              {rightTab === 'diff' &&
                (selectedDiffCard?.diff ? (
                  <DiffBlock diff={selectedDiffCard.diff} />
                ) : (
                  <p class="step-badge">{m.noDiffSelected}</p>
                ))}

              {rightTab === 'preview' &&
                (previewUrl ? (
                  <iframe
                    class="preview-frame"
                    sandbox="allow-scripts"
                    src={previewUrl}
                    title={m.previewTab}
                  />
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
