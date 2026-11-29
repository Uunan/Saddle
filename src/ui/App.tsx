import { useState } from 'preact/hooks';
import { formatSelectorReportText, runDiagnosticPing } from '../adapters/base';
import type { HostDescriptor } from '../adapters/host-detect';
import type { DiagnosticPingReport, HostAdapter, SelectorReport } from '../adapters/types';
import {
  getHostToastMode,
  savePrefs,
  type ApprovalMode,
  type HostToastMode,
  type SaddlePrefs,
  type ThemeMode,
} from '../store/prefs';
import { formatMessage, getMessages, type Language } from './i18n';
import styles from './styles.css?inline';

export interface AppProps {
  host: HostDescriptor;
  adapter: HostAdapter;
  initialPrefs: SaddlePrefs;
  onClose: () => void;
}

interface StaticFile {
  path: string;
  content: string;
}

const SAMPLE_FILES: StaticFile[] = [
  {
    path: 'README.md',
    content: '# Sample Project\n\nSelect a local folder to start working with Saddle.\n',
  },
  {
    path: 'src/index.ts',
    content: "export function greet(name: string): string {\n  return `Hello, ${name}!`;\n}\n",
  },
];

export function App({ host, adapter, initialPrefs, onClose }: AppProps) {
  const [prefs, setPrefs] = useState<SaddlePrefs>(initialPrefs);
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(initialPrefs.defaultApprovalMode);
  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(true);
  const [rightTab, setRightTab] = useState<'files' | 'viewer' | 'diff'>('files');
  const [selectedFile, setSelectedFile] = useState<StaticFile>(SAMPLE_FILES[0]!);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [settingsTab, setSettingsTab] = useState<'general' | 'diagnostics'>('general');
  const [diagReport, setDiagReport] = useState<SelectorReport | null>(null);
  const [pingReport, setPingReport] = useState<DiagnosticPingReport | null>(null);
  const [pingRunning, setPingRunning] = useState<boolean>(false);
  const [copiedDiag, setCopiedDiag] = useState<boolean>(false);
  const [composerText, setComposerText] = useState<string>('');
  const [messages, setMessages] = useState<Array<{ id: string; role: 'user' | 'assistant'; text: string }>>([]);

  const isRunning = false;
  const m = getMessages(prefs.language);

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
      // Fallback: copy failed in restricted headless clipboard; keep report visible.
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

  const handleClose = (): void => {
    if (isRunning && !window.confirm(m.closeConfirmRunning)) {
      return;
    }
    onClose();
  };

  const handleComposerSend = (): void => {
    const trimmed = composerText.trim();
    if (!trimmed) return;
    setMessages((prev) => [
      ...prev,
      { id: String(Date.now()), role: 'user', text: trimmed },
    ]);
    setComposerText('');
  };

  const lines = selectedFile.content.split('\n');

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
            <button type="button" class="btn btn-primary" style={{ flex: 1 }}>
              + {m.newProject}
            </button>
            <button type="button" class="btn" title={m.newSession}>
              + {m.newSession}
            </button>
          </div>

          <div class="sidebar-list">
            <div class="section-label">{m.projects}</div>
            <div class="project-item">
              <button type="button" class="project-btn" aria-current="true">
                <span>demo-workspace</span>
              </button>
              <div class="session-list">
                <button type="button" class="session-btn" aria-current="true">
                  {m.newSession} #1
                </button>
              </div>
            </div>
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
              <span class="project-title">demo-workspace</span>
              <span class="host-badge">
                <span class="status-dot" data-status="ready" aria-hidden="true" />
                <span>
                  {m.connectedTo} {host.displayName} · {m.statusReady}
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
              <button type="button" class="btn" disabled>
                {m.undo}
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
            {messages.length === 0 ? (
              <div class="empty-state">
                <h2>{m.emptyTitle}</h2>
                <ul class="empty-steps">
                  <li>{m.emptyStep1}</li>
                  <li>{m.emptyStep2}</li>
                  <li>{m.emptyStep3}</li>
                </ul>
                <div>
                  <button type="button" class="btn btn-primary">
                    {m.pickFolder}
                  </button>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} class="msg-card" data-role={msg.role}>
                  {msg.text}
                </div>
              ))
            )}
          </div>

          <div class="composer-wrap">
            <textarea
              class="composer-textarea"
              aria-label={m.composerPlaceholder}
              placeholder={m.composerPlaceholder}
              value={composerText}
              onInput={(e) => setComposerText((e.target as HTMLTextAreaElement).value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleComposerSend();
                }
              }}
            />
            <div class="composer-bar">
              <span class="step-badge">
                {formatMessage(m.stepCounter, { step: 0, max: prefs.maxSteps })}
              </span>
              <button
                type="button"
                class="btn btn-primary"
                disabled={!composerText.trim()}
                onClick={handleComposerSend}
              >
                {m.send}
              </button>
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
            </div>

            <div class="right-body">
              {rightTab === 'files' && (
                <div>
                  {SAMPLE_FILES.map((file) => (
                    <button
                      key={file.path}
                      type="button"
                      class="tree-row"
                      aria-current={selectedFile.path === file.path ? 'true' : 'false'}
                      onClick={() => {
                        setSelectedFile(file);
                        setRightTab('viewer');
                      }}
                    >
                      <span>{file.path}</span>
                      <span class="step-badge">{file.content.length} B</span>
                    </button>
                  ))}
                </div>
              )}

              {rightTab === 'viewer' && (
                <div class="code-view">
                  {lines.map((line, idx) => (
                    <div key={idx} class="code-line">
                      <span class="line-num">{idx + 1}</span>
                      <span>{line || ' '}</span>
                    </div>
                  ))}
                </div>
              )}

              {rightTab === 'diff' && <p class="step-badge">{m.noDiffSelected}</p>}
            </div>
          </aside>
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
